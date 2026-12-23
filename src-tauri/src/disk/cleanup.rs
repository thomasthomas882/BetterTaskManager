use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, RwLock};
use std::time::UNIX_EPOCH;

use chrono::Utc;
use uuid::Uuid;

use crate::error::AppError;
use crate::models::{
    CleanupDryRunResult, CleanupExecutionResult, CleanupFailureItem, CleanupMatchItem, CleanupRule,
};

use super::{clean_path_string, is_protected_system_path, normalize_lookup_key};

const MAX_DRY_RUN_PREVIEW_ITEMS: usize = 500;
const MAX_STORED_DRY_RUN_SNAPSHOTS: usize = 16;

struct DryRunSnapshot {
    rule_id: String,
    rule_name: String,
    use_trash: bool,
    skip_locked: bool,
    matches: Vec<CleanupMatchItem>,
}

/// Executes mandatory dry-run previews and Trash-first safe cleanup rules.
pub struct CleanupManager {
    snapshots: RwLock<HashMap<String, DryRunSnapshot>>,
    snapshot_order: Mutex<VecDeque<String>>,
}

impl CleanupManager {
    pub fn new() -> Self {
        Self {
            snapshots: RwLock::new(HashMap::new()),
            snapshot_order: Mutex::new(VecDeque::new()),
        }
    }

    pub fn validate_target_dir(raw_path: &str) -> Result<PathBuf, AppError> {
        let trimmed = raw_path.trim();
        if trimmed.is_empty() {
            return Err(AppError::InvalidInput {
                message: "Cleanup rule target folder cannot be empty.".to_string(),
            });
        }
        let path = PathBuf::from(trimmed);
        if !path.exists() {
            return Err(AppError::InvalidInput {
                message: format!("Target folder does not exist: {trimmed}"),
            });
        }
        if !path.is_dir() {
            return Err(AppError::InvalidInput {
                message: format!("Target path is not a directory: {trimmed}"),
            });
        }
        if is_protected_system_path(&path) {
            return Err(AppError::PermissionDenied {
                message: format!(
                    "Cleanup rules cannot target filesystem roots or protected OS directories: {trimmed}"
                ),
                hint: "Choose a specific user folder, cache directory, temp directory, or build output folder."
                    .to_string(),
            });
        }
        Ok(path)
    }

    pub fn dry_run(&self, rule: &CleanupRule) -> Result<CleanupDryRunResult, AppError> {
        let target_dir = Self::validate_target_dir(&rule.target_path)?;
        let normalized_exts: HashSet<String> = rule
            .extensions
            .iter()
            .map(|e| e.trim().trim_start_matches('.').to_ascii_lowercase())
            .filter(|e| !e.is_empty())
            .collect();

        let now_secs = Utc::now().timestamp();
        let min_age_secs = rule.min_age_days.map(|d| (d as i64) * 86_400);

        let mut scanned_files: u64 = 0;
        let mut skipped_entries: u64 = 0;
        let mut matches: Vec<CleanupMatchItem> = Vec::new();
        let mut total_reclaimable_bytes: u64 = 0;

        let mut dir_stack = vec![target_dir];
        while let Some(dir) = dir_stack.pop() {
            let entries = match fs::read_dir(&dir) {
                Ok(e) => e,
                Err(_) => {
                    skipped_entries += 1;
                    continue;
                }
            };

            for entry_res in entries {
                let entry = match entry_res {
                    Ok(e) => e,
                    Err(_) => {
                        skipped_entries += 1;
                        continue;
                    }
                };

                let ft = match entry.file_type() {
                    Ok(t) => t,
                    Err(_) => {
                        skipped_entries += 1;
                        continue;
                    }
                };

                if ft.is_symlink() {
                    continue;
                }

                let entry_path = entry.path();
                if ft.is_dir() {
                    if rule.recursive {
                        dir_stack.push(entry_path);
                    }
                    continue;
                }

                if !ft.is_file() {
                    continue;
                }

                scanned_files += 1;

                let meta = match entry.metadata() {
                    Ok(m) => m,
                    Err(_) => {
                        skipped_entries += 1;
                        continue;
                    }
                };

                let size_bytes = meta.len();
                if let Some(min_size) = rule.min_size_bytes {
                    if size_bytes < min_size {
                        continue;
                    }
                }

                let ext = entry_path
                    .extension()
                    .map(|e| e.to_string_lossy().to_ascii_lowercase());

                if !normalized_exts.is_empty() {
                    let matches_ext = ext
                        .as_ref()
                        .map(|e| normalized_exts.contains(e))
                        .unwrap_or(false);
                    if !matches_ext {
                        continue;
                    }
                }

                let modified_epoch_secs = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_secs() as i64)
                    .unwrap_or(now_secs);

                if let Some(min_age) = min_age_secs {
                    if now_secs.saturating_sub(modified_epoch_secs) < min_age {
                        continue;
                    }
                }

                total_reclaimable_bytes = total_reclaimable_bytes.saturating_add(size_bytes);
                matches.push(CleanupMatchItem {
                    path: clean_path_string(&entry_path),
                    size_bytes,
                    modified_epoch_secs,
                    extension: ext,
                });
            }
        }

        matches.sort_by(|a, b| {
            b.size_bytes
                .cmp(&a.size_bytes)
                .then_with(|| a.path.cmp(&b.path))
        });

        let matched_files = matches.len() as u64;
        let truncated = matches.len() > MAX_DRY_RUN_PREVIEW_ITEMS;
        let preview_matches = if truncated {
            matches[..MAX_DRY_RUN_PREVIEW_ITEMS].to_vec()
        } else {
            matches.clone()
        };

        let dry_run_token = Uuid::new_v4().to_string();
        self.store_snapshot(
            dry_run_token.clone(),
            DryRunSnapshot {
                rule_id: rule.id.clone(),
                rule_name: rule.name.clone(),
                use_trash: rule.use_trash,
                skip_locked: rule.skip_locked,
                matches,
            },
        )?;

        Ok(CleanupDryRunResult {
            rule_id: rule.id.clone(),
            rule_name: rule.name.clone(),
            dry_run_token,
            scanned_files,
            matched_files,
            total_reclaimable_bytes,
            skipped_entries,
            truncated,
            matches: preview_matches,
        })
    }

    pub fn execute(
        &self,
        rule_id: &str,
        dry_run_token: &str,
        selected_paths: Option<Vec<String>>,
    ) -> Result<CleanupExecutionResult, AppError> {
        let snapshot = {
            let mut guard = self.snapshots.write().map_err(|_| AppError::OsError {
                message: "Cleanup preview cache lock poisoned.".to_string(),
                code: None,
            })?;
            let snap = guard
                .remove(dry_run_token)
                .ok_or_else(|| AppError::InvalidInput {
                    message: "Dry-run preview expired or was already executed. Run a fresh preview first."
                        .to_string(),
                })?;
            if snap.rule_id != rule_id {
                guard.insert(dry_run_token.to_string(), snap);
                return Err(AppError::InvalidInput {
                    message: "Dry-run token does not match the requested cleanup rule.".to_string(),
                });
            }
            snap
        };

        let filter_set: Option<HashSet<String>> = selected_paths
            .map(|list| list.into_iter().map(|p| normalize_lookup_key(&p)).collect());

        let mut deleted_count: u64 = 0;
        let mut reclaimed_bytes: u64 = 0;
        let mut skipped_locked_count: u64 = 0;
        let mut failed_items: Vec<CleanupFailureItem> = Vec::new();

        for item in &snapshot.matches {
            if let Some(set) = &filter_set {
                if !set.contains(&normalize_lookup_key(&item.path)) {
                    continue;
                }
            }

            let target = Path::new(&item.path);
            if !target.exists() {
                continue;
            }
            if is_protected_system_path(target) {
                skipped_locked_count += 1;
                failed_items.push(CleanupFailureItem {
                    path: item.path.clone(),
                    reason: "Protected system path skipped.".to_string(),
                });
                continue;
            }

            let outcome = if snapshot.use_trash {
                trash::delete(target).map_err(|e| e.to_string())
            } else {
                fs::remove_file(target).map_err(|e| e.to_string())
            };

            match outcome {
                Ok(()) => {
                    deleted_count += 1;
                    reclaimed_bytes = reclaimed_bytes.saturating_add(item.size_bytes);
                }
                Err(reason) => {
                    skipped_locked_count += 1;
                    failed_items.push(CleanupFailureItem {
                        path: item.path.clone(),
                        reason,
                    });
                    if !snapshot.skip_locked {
                        break;
                    }
                }
            }
        }

        Ok(CleanupExecutionResult {
            rule_id: snapshot.rule_id,
            rule_name: snapshot.rule_name,
            deleted_count,
            reclaimed_bytes,
            used_trash: snapshot.use_trash,
            skipped_locked_count,
            failed_items,
        })
    }

    fn store_snapshot(&self, token: String, snapshot: DryRunSnapshot) -> Result<(), AppError> {
        let mut guard = self.snapshots.write().map_err(|_| AppError::OsError {
            message: "Cleanup preview cache lock poisoned.".to_string(),
            code: None,
        })?;
        guard.insert(token.clone(), snapshot);

        if let Ok(mut order) = self.snapshot_order.lock() {
            order.push_back(token);
            while order.len() > MAX_STORED_DRY_RUN_SNAPSHOTS {
                if let Some(old) = order.pop_front() {
                    guard.remove(&old);
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_protected_root_directories() {
        #[cfg(target_os = "windows")]
        let protected = "C:\\Windows";
        #[cfg(not(target_os = "windows"))]
        let protected = "/usr";

        let res = CleanupManager::validate_target_dir(protected);
        assert!(res.is_err());
    }

    #[test]
    fn enforces_dry_run_preview_filters_and_execution() {
        let dir = std::env::temp_dir().join(format!("btm_cleanup_test_{}", Uuid::new_v4()));
        fs::create_dir_all(dir.join("sub")).expect("mkdir");

        let match_a = dir.join("old.tmp");
        let match_b = dir.join("sub").join("nested.tmp");
        let keep_small = dir.join("tiny.tmp");
        let keep_ext = dir.join("notes.txt");

        fs::write(&match_a, vec![0u8; 2048]).expect("write a");
        fs::write(&match_b, vec![0u8; 4096]).expect("write b");
        fs::write(&keep_small, vec![0u8; 128]).expect("write small");
        fs::write(&keep_ext, vec![0u8; 4096]).expect("write txt");

        let rule = CleanupRule {
            id: "rule-1".to_string(),
            name: "Temp >= 1KB".to_string(),
            enabled: true,
            target_path: dir.to_string_lossy().into_owned(),
            recursive: true,
            extensions: vec!["tmp".to_string()],
            min_age_days: None,
            min_size_bytes: Some(1024),
            use_trash: false,
            skip_locked: true,
            created_at: 0,
            updated_at: 0,
        };

        let mgr = CleanupManager::new();
        let preview = mgr.dry_run(&rule).expect("dry run");
        assert_eq!(preview.scanned_files, 4);
        assert_eq!(preview.matched_files, 2);
        assert_eq!(preview.total_reclaimable_bytes, 6144);

        // Executing without valid token must fail
        assert!(mgr.execute("rule-1", "invalid-token", None).is_err());

        // Execute only the nested match
        let exec = mgr
            .execute("rule-1", &preview.dry_run_token, Some(vec![clean_path_string(&match_b)]))
            .expect("execute");
        assert_eq!(exec.deleted_count, 1);
        assert_eq!(exec.reclaimed_bytes, 4096);
        assert!(!match_b.exists());
        assert!(match_a.exists());
        assert!(keep_ext.exists());

        // Token is single-use
        assert!(mgr.execute("rule-1", &preview.dry_run_token, None).is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn scans_dev_artifacts_without_descending_into_matches() {
        let dir = std::env::temp_dir().join(format!("btm_dev_art_{}", Uuid::new_v4()));
        let app_nm = dir.join("my-web-app").join("node_modules");
        let nested_nm = app_nm.join("pkg").join("node_modules");
        let rust_target = dir.join("my-rust-app").join("target");
        let fake_target = dir.join("notes").join("target");
        let web_dist = dir.join("my-web-app").join("dist");

        fs::create_dir_all(&nested_nm).unwrap();
        fs::create_dir_all(&rust_target).unwrap();
        fs::create_dir_all(&fake_target).unwrap();
        fs::create_dir_all(&web_dist).unwrap();

        fs::write(dir.join("my-web-app").join("package.json"), "{}").unwrap();
        fs::write(dir.join("my-rust-app").join("Cargo.toml"), "[package]").unwrap();
        fs::write(app_nm.join("index.js"), vec![1u8; 2048]).unwrap();
        fs::write(nested_nm.join("inner.js"), vec![2u8; 1024]).unwrap();
        fs::write(rust_target.join("app.bin"), vec![3u8; 4096]).unwrap();
        fs::write(web_dist.join("bundle.js"), vec![4u8; 512]).unwrap();
        fs::write(fake_target.join("not_rust.txt"), vec![5u8; 8192]).unwrap();

        let res = scan_dev_artifacts(&dir.to_string_lossy()).expect("scan");
        assert_eq!(res.entries.len(), 3);
        assert_eq!(res.entries[0].kind, "target");
        assert_eq!(res.entries[0].size_bytes, 4096);
        assert_eq!(res.entries[1].kind, "node_modules");
        assert_eq!(res.entries[1].size_bytes, 3072);
        assert_eq!(res.entries[2].kind, "dist");
        assert_eq!(res.entries[2].size_bytes, 512);
        assert_eq!(res.total_bytes, 7680);

        let _ = fs::remove_dir_all(&dir);
    }
}

pub fn get_cleanup_presets() -> Vec<crate::models::CleanupPreset> {
    use crate::models::CleanupPreset;
    let mut presets = Vec::new();

    #[cfg(target_os = "windows")]
    {
        let local_app = std::env::var("LOCALAPPDATA").unwrap_or_default();
        let temp_dir = std::env::temp_dir().to_string_lossy().into_owned();
        let defs: Vec<(&str, &str, &str, &str, String, Vec<&str>, Option<u32>)> = vec![
            (
                "win_user_temp",
                "User Temp Files",
                "Temporary files and installers inside your Windows user TEMP directory older than 3 days.",
                "System",
                temp_dir,
                vec!["tmp", "log", "bak", "old"],
                Some(3),
            ),
            (
                "win_crash_dumps",
                "Windows Crash Dumps",
                "Application crash dump (.dmp) files saved under LocalAppData.",
                "System",
                format!(r"{local_app}\CrashDumps"),
                vec!["dmp", "hdmp", "mdmp"],
                Some(0),
            ),
            (
                "nvidia_dxcache",
                "NVIDIA DX Shader Cache",
                "Rebuilt automatically by the NVIDIA driver when games launch.",
                "GPU Cache",
                format!(r"{local_app}\NVIDIA\DXCache"),
                vec![],
                Some(7),
            ),
            (
                "nvidia_glcache",
                "NVIDIA GL Shader Cache",
                "OpenGL/Vulkan shader cache rebuilt automatically on demand.",
                "GPU Cache",
                format!(r"{local_app}\NVIDIA\GLCache"),
                vec![],
                Some(7),
            ),
            (
                "directx_cache",
                "DirectX Shader Cache",
                "Cached Direct3D shaders (D3DSCache) safe to clear when bloated.",
                "GPU Cache",
                format!(r"{local_app}\D3DSCache"),
                vec![],
                Some(7),
            ),
            (
                "chrome_cache",
                "Google Chrome Cache",
                "Default profile HTTP cache (does not remove bookmarks, history, or logins).",
                "Browser",
                format!(r"{local_app}\Google\Chrome\User Data\Default\Cache\Cache_Data"),
                vec![],
                Some(7),
            ),
            (
                "edge_cache",
                "Microsoft Edge Cache",
                "Default profile HTTP cache (does not remove bookmarks, history, or logins).",
                "Browser",
                format!(r"{local_app}\Microsoft\Edge\User Data\Default\Cache\Cache_Data"),
                vec![],
                Some(7),
            ),
            (
                "brave_cache",
                "Brave Browser Cache",
                "Default profile HTTP cache (does not remove bookmarks, history, or logins).",
                "Browser",
                format!(r"{local_app}\BraveSoftware\Brave-Browser\User Data\Default\Cache\Cache_Data"),
                vec![],
                Some(7),
            ),
        ];

        for (id, name, desc, cat, path, exts, age) in defs {
            let exists = !path.trim().is_empty() && Path::new(&path).is_dir();
            presets.push(CleanupPreset {
                id: id.to_string(),
                name: name.to_string(),
                description: desc.to_string(),
                category: cat.to_string(),
                target_path: path,
                exists,
                recursive: true,
                extensions: exts.into_iter().map(String::from).collect(),
                min_age_days: age,
                min_size_bytes: None,
                skip_locked: true,
            });
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        let home = std::env::var("HOME").unwrap_or_default();
        let defs = vec![
            (
                "unix_tmp",
                "System /tmp Files",
                "Old temporary files inside /tmp older than 3 days.",
                "System",
                "/tmp".to_string(),
                vec!["tmp", "log"],
                Some(3),
            ),
            (
                "unix_cache",
                "User ~/.cache",
                "Cached application files older than 14 days inside ~/.cache.",
                "Cache",
                format!("{home}/.cache"),
                vec![],
                Some(14),
            ),
        ];
        for (id, name, desc, cat, path, exts, age) in defs {
            let exists = !path.trim().is_empty() && Path::new(&path).is_dir();
            presets.push(CleanupPreset {
                id: id.to_string(),
                name: name.to_string(),
                description: desc.to_string(),
                category: cat.to_string(),
                target_path: path,
                exists,
                recursive: true,
                extensions: exts.into_iter().map(String::from).collect(),
                min_age_days: age,
                min_size_bytes: None,
                skip_locked: true,
            });
        }
    }

    presets
}

pub fn scan_dev_artifacts(root_path: &str) -> Result<crate::models::DevArtifactsScanResult, AppError> {
    use crate::models::{DevArtifactEntry, DevArtifactsScanResult};
    use rayon::prelude::*;

    let root = CleanupManager::validate_target_dir(root_path)?;
    let mut scanned_dirs: u64 = 0;
    let mut found: Vec<(PathBuf, String, String)> = Vec::new();
    let mut stack: Vec<(PathBuf, usize)> = vec![(root.clone(), 0)];
    const MAX_DEPTH: usize = 7;

    while let Some((dir, depth)) = stack.pop() {
        scanned_dirs += 1;
        if depth > MAX_DEPTH {
            continue;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry_res in entries.flatten() {
            let Ok(ft) = entry_res.file_type() else {
                continue;
            };
            if ft.is_symlink() || !ft.is_dir() {
                continue;
            }
            let name = entry_res.file_name().to_string_lossy().into_owned();
            let path = entry_res.path();

            let matched_kind = match name.as_str() {
                "node_modules" => Some("node_modules"),
                ".next" => Some(".next"),
                "__pycache__" => Some("__pycache__"),
                ".pytest_cache" => Some(".pytest_cache"),
                "target" if dir.join("Cargo.toml").is_file() => Some("target"),
                "dist" if dir.join("package.json").is_file() => Some("dist"),
                _ => None,
            };

            if let Some(kind) = matched_kind {
                let project_name = dir
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| dir.to_string_lossy().into_owned());
                found.push((path, kind.to_string(), project_name));
                // Do not descend inside matched build artifact directories.
                continue;
            }

            if name == ".git" || name == ".hg" || name == ".svn" || name.starts_with('$') {
                continue;
            }
            stack.push((path, depth + 1));
        }
    }

    let mut entries: Vec<DevArtifactEntry> = found
        .into_par_iter()
        .map(|(path, kind, project_name)| {
            let (size_bytes, file_count) = compute_dir_size(&path);
            let modified_epoch_secs = fs::metadata(&path)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64)
                .unwrap_or(0);
            DevArtifactEntry {
                path: clean_path_string(&path),
                kind,
                project_name,
                size_bytes,
                file_count,
                modified_epoch_secs,
            }
        })
        .collect();

    entries.sort_by(|a, b| b.size_bytes.cmp(&a.size_bytes));
    if entries.len() > 200 {
        entries.truncate(200);
    }
    let total_bytes: u64 = entries.iter().map(|e| e.size_bytes).fold(0u64, u64::saturating_add);

    Ok(DevArtifactsScanResult {
        root_path: clean_path_string(&root),
        scanned_dirs,
        total_bytes,
        entries,
    })
}

fn compute_dir_size(root: &Path) -> (u64, u64) {
    let mut size: u64 = 0;
    let mut files: u64 = 0;
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        let Ok(rd) = fs::read_dir(&dir) else {
            continue;
        };
        for item in rd.flatten() {
            let Ok(ft) = item.file_type() else {
                continue;
            };
            if ft.is_symlink() {
                continue;
            }
            if ft.is_dir() {
                stack.push(item.path());
            } else if ft.is_file() {
                files += 1;
                if let Ok(m) = item.metadata() {
                    size = size.saturating_add(m.len());
                }
            }
        }
    }
    (size, files)
}

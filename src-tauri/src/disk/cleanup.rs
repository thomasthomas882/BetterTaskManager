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
}

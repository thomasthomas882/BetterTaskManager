use std::collections::{HashMap, VecDeque};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::{Instant, UNIX_EPOCH};

use rayon::prelude::*;
use uuid::Uuid;

use crate::error::AppError;
use crate::models::{
    DiskBreadcrumb, DiskScanProgress, DiskScanState, DiskSubtreeResponse, DiskTreeNode,
};

use super::{clean_path_string, is_protected_system_path, normalize_lookup_key};

const MAX_RETAINED_FINISHED_SCANS: usize = 2;

#[derive(Clone)]
struct InternalNode {
    name: String,
    path: String,
    lookup_key: String,
    size_bytes: u64,
    is_dir: bool,
    file_count: u64,
    dir_count: u64,
    modified_epoch_secs: Option<i64>,
    extension: Option<String>,
    children: Vec<InternalNode>,
}

struct ScanSession {
    scan_id: String,
    root_path: String,
    started_at: Instant,
    state: RwLock<DiskScanState>,
    elapsed_ms_final: AtomicU64,
    cancel_flag: Arc<AtomicBool>,
    scanned_files: AtomicU64,
    scanned_dirs: AtomicU64,
    scanned_bytes: AtomicU64,
    error_count: AtomicU64,
    current_path: Mutex<String>,
    error_message: RwLock<Option<String>>,
    tree: RwLock<Option<InternalNode>>,
}

impl ScanSession {
    fn progress(&self) -> DiskScanProgress {
        let state = *self.state.read().expect("scan state lock");
        let elapsed_ms = if matches!(state, DiskScanState::Running) {
            self.started_at.elapsed().as_millis() as u64
        } else {
            self.elapsed_ms_final.load(Ordering::Relaxed)
        };
        let current_path = self
            .current_path
            .try_lock()
            .map(|g| g.clone())
            .unwrap_or_default();
        let error_message = self.error_message.read().expect("error message lock").clone();

        DiskScanProgress {
            scan_id: self.scan_id.clone(),
            root_path: self.root_path.clone(),
            state,
            scanned_files: self.scanned_files.load(Ordering::Relaxed),
            scanned_dirs: self.scanned_dirs.load(Ordering::Relaxed),
            scanned_bytes: self.scanned_bytes.load(Ordering::Relaxed),
            error_count: self.error_count.load(Ordering::Relaxed),
            current_path,
            elapsed_ms,
            error_message,
        }
    }
}

/// Manages asynchronous `rayon`-parallelized disk scans and bounded in-memory tree inspection.
pub struct DiskScanManager {
    sessions: RwLock<HashMap<String, Arc<ScanSession>>>,
    finished_order: Mutex<VecDeque<String>>,
}

impl DiskScanManager {
    pub fn new() -> Self {
        Self {
            sessions: RwLock::new(HashMap::new()),
            finished_order: Mutex::new(VecDeque::new()),
        }
    }

    pub fn start_scan(self: &Arc<Self>, raw_root: String) -> Result<DiskScanProgress, AppError> {
        let trimmed = raw_root.trim();
        if trimmed.is_empty() {
            return Err(AppError::InvalidInput {
                message: "Scan directory path cannot be empty.".to_string(),
            });
        }

        let input_path = PathBuf::from(trimmed);
        if !input_path.exists() {
            return Err(AppError::InvalidInput {
                message: format!("Path does not exist: {trimmed}"),
            });
        }
        if !input_path.is_dir() {
            return Err(AppError::InvalidInput {
                message: format!("Path is not a directory: {trimmed}"),
            });
        }

        let normalized_root = fs::canonicalize(&input_path)
            .map(|p| clean_path_string(&p))
            .unwrap_or_else(|_| clean_path_string(&input_path));

        let scan_id = Uuid::new_v4().to_string();
        let session = Arc::new(ScanSession {
            scan_id: scan_id.clone(),
            root_path: normalized_root.clone(),
            started_at: Instant::now(),
            state: RwLock::new(DiskScanState::Running),
            elapsed_ms_final: AtomicU64::new(0),
            cancel_flag: Arc::new(AtomicBool::new(false)),
            scanned_files: AtomicU64::new(0),
            scanned_dirs: AtomicU64::new(0),
            scanned_bytes: AtomicU64::new(0),
            error_count: AtomicU64::new(0),
            current_path: Mutex::new(normalized_root.clone()),
            error_message: RwLock::new(None),
            tree: RwLock::new(None),
        });

        {
            let mut guard = self.sessions.write().map_err(|_| AppError::OsError {
                message: "Disk scan session map lock poisoned.".to_string(),
                code: None,
            })?;
            guard.insert(scan_id.clone(), Arc::clone(&session));
        }

        let initial_progress = session.progress();
        let manager = Arc::clone(self);
        let root_for_thread = PathBuf::from(&normalized_root);

        std::thread::Builder::new()
            .name(format!("btm-scan-{}", &scan_id[..8]))
            .spawn(move || {
                let maybe_tree = scan_directory_recursive(&root_for_thread, &session);

                session.elapsed_ms_final.store(
                    session.started_at.elapsed().as_millis() as u64,
                    Ordering::Relaxed,
                );

                if session.cancel_flag.load(Ordering::Relaxed) {
                    *session.state.write().expect("state lock") = DiskScanState::Cancelled;
                } else if let Some(tree) = maybe_tree {
                    *session.tree.write().expect("tree lock") = Some(tree);
                    *session.state.write().expect("state lock") = DiskScanState::Completed;
                } else {
                    *session.error_message.write().expect("err lock") =
                        Some("Unable to read target directory.".to_string());
                    *session.state.write().expect("state lock") = DiskScanState::Failed;
                }

                manager.record_finished(&session.scan_id);
            })
            .map_err(|err| AppError::OsError {
                message: format!("Failed to spawn disk scan worker: {err}"),
                code: None,
            })?;

        Ok(initial_progress)
    }

    fn record_finished(&self, scan_id: &str) {
        let mut to_evict = Vec::new();
        if let Ok(mut order) = self.finished_order.lock() {
            order.push_back(scan_id.to_string());
            while order.len() > MAX_RETAINED_FINISHED_SCANS {
                if let Some(old_id) = order.pop_front() {
                    to_evict.push(old_id);
                }
            }
        }
        if !to_evict.is_empty() {
            if let Ok(mut guard) = self.sessions.write() {
                for old_id in to_evict {
                    if let Some(s) = guard.get(&old_id) {
                        if !matches!(*s.state.read().unwrap(), DiskScanState::Running) {
                            guard.remove(&old_id);
                        }
                    }
                }
            }
        }
    }

    pub fn get_progress(&self, scan_id: &str) -> Result<DiskScanProgress, AppError> {
        let session = self.get_session(scan_id)?;
        Ok(session.progress())
    }

    pub fn cancel_scan(&self, scan_id: &str) -> Result<DiskScanProgress, AppError> {
        let session = self.get_session(scan_id)?;
        session.cancel_flag.store(true, Ordering::Relaxed);
        Ok(session.progress())
    }

    pub fn get_subtree(
        &self,
        scan_id: &str,
        target_path: Option<&str>,
        max_depth: usize,
        max_children: usize,
    ) -> Result<DiskSubtreeResponse, AppError> {
        let session = self.get_session(scan_id)?;
        let tree_guard = session.tree.read().map_err(|_| AppError::OsError {
            message: "Scan tree lock poisoned.".to_string(),
            code: None,
        })?;
        let root = tree_guard.as_ref().ok_or_else(|| AppError::InvalidInput {
            message: "Scan results are not available yet.".to_string(),
        })?;

        let clamped_depth = max_depth.clamp(1, 3);
        let clamped_children = max_children.clamp(10, 200);

        let mut breadcrumbs = Vec::new();
        let target_node = if let Some(target_raw) = target_path {
            let target_key = normalize_lookup_key(target_raw);
            if target_key == root.lookup_key || target_key.is_empty() {
                breadcrumbs.push(DiskBreadcrumb {
                    name: root.name.clone(),
                    path: root.path.clone(),
                });
                root
            } else {
                find_node_with_breadcrumbs(root, &target_key, &mut breadcrumbs).ok_or_else(|| {
                    AppError::InvalidInput {
                        message: format!("Path '{target_raw}' was not found inside this scan."),
                    }
                })?
            }
        } else {
            breadcrumbs.push(DiskBreadcrumb {
                name: root.name.clone(),
                path: root.path.clone(),
            });
            root
        };

        let projected = project_node(target_node, 0, clamped_depth, clamped_children);
        Ok(DiskSubtreeResponse {
            scan_id: scan_id.to_string(),
            root_path: root.path.clone(),
            current_path: target_node.path.clone(),
            breadcrumbs,
            node: projected,
            total_direct_children: target_node.children.len(),
        })
    }

    pub fn trash_item_and_prune(
        &self,
        scan_id: Option<&str>,
        raw_path: String,
    ) -> Result<u64, AppError> {
        let target = Path::new(raw_path.trim());
        if !target.exists() {
            return Err(AppError::InvalidInput {
                message: format!("Path does not exist: {raw_path}"),
            });
        }
        if is_protected_system_path(target) {
            return Err(AppError::PermissionDenied {
                message: format!("Refused to trash protected system path: {raw_path}"),
                hint: "Root volumes and critical operating system directories are blocked from deletion."
                    .to_string(),
            });
        }

        let item_size = estimate_size_if_small(target);

        trash::delete(target).map_err(|err| AppError::OsError {
            message: format!("Failed to move '{raw_path}' to Trash / Recycle Bin: {err}"),
            code: None,
        })?;

        if let Some(id) = scan_id {
            if let Ok(session) = self.get_session(id) {
                if let Ok(mut guard) = session.tree.write() {
                    if let Some(root) = guard.as_mut() {
                        let key = normalize_lookup_key(&raw_path);
                        if let Some((d_size, d_files, d_dirs)) = prune_node_recursive(root, &key) {
                            saturating_sub_atomic(&session.scanned_bytes, d_size);
                            saturating_sub_atomic(&session.scanned_files, d_files);
                            saturating_sub_atomic(&session.scanned_dirs, d_dirs);
                        }
                    }
                }
            }
        }

        Ok(item_size)
    }

    pub fn reveal_in_file_manager(raw_path: String) -> Result<(), AppError> {
        let path = Path::new(raw_path.trim());
        if !path.exists() {
            return Err(AppError::InvalidInput {
                message: format!("Path does not exist: {raw_path}"),
            });
        }

        #[cfg(any(target_os = "windows", target_os = "macos"))]
        let clean = clean_path_string(path);

        #[cfg(target_os = "windows")]
        {
            let is_drive_root = clean.len() <= 3 && clean.as_bytes().get(1) == Some(&b':');
            let mut cmd = Command::new("explorer.exe");
            if is_drive_root {
                cmd.arg(&clean);
            } else {
                cmd.arg(format!("/select,{clean}"));
            }
            cmd.spawn().map_err(|err| AppError::OsError {
                message: format!("Failed to open File Explorer: {err}"),
                code: None,
            })?;
            return Ok(());
        }

        #[cfg(target_os = "macos")]
        {
            Command::new("open")
                .args(["-R", &clean])
                .spawn()
                .map_err(|err| AppError::OsError {
                    message: format!("Failed to open Finder: {err}"),
                    code: None,
                })?;
            return Ok(());
        }

        #[cfg(all(unix, not(target_os = "macos")))]
        {
            let target_dir = if path.is_dir() {
                path.to_path_buf()
            } else {
                path.parent().unwrap_or(path).to_path_buf()
            };
            Command::new("xdg-open")
                .arg(target_dir)
                .spawn()
                .map_err(|err| AppError::OsError {
                    message: format!("Failed to open file manager: {err}"),
                    code: None,
                })?;
            return Ok(());
        }
    }

    fn get_session(&self, scan_id: &str) -> Result<Arc<ScanSession>, AppError> {
        let guard = self.sessions.read().map_err(|_| AppError::OsError {
            message: "Disk scan session map lock poisoned.".to_string(),
            code: None,
        })?;
        guard
            .get(scan_id)
            .cloned()
            .ok_or_else(|| AppError::InvalidInput {
                message: format!("Disk scan '{scan_id}' was not found or expired."),
            })
    }
}

fn scan_directory_recursive(path: &Path, session: &ScanSession) -> Option<InternalNode> {
    if session.cancel_flag.load(Ordering::Relaxed) {
        return None;
    }

    let dirs_seen = session.scanned_dirs.fetch_add(1, Ordering::Relaxed) + 1;
    if dirs_seen % 24 == 1 {
        if let Ok(mut cur) = session.current_path.try_lock() {
            *cur = clean_path_string(path);
        }
    }

    let read_dir = match fs::read_dir(path) {
        Ok(rd) => rd,
        Err(_) => {
            session.error_count.fetch_add(1, Ordering::Relaxed);
            return None;
        }
    };

    let mut children: Vec<InternalNode> = Vec::new();
    let mut subdirs: Vec<PathBuf> = Vec::new();

    for entry_res in read_dir {
        if session.cancel_flag.load(Ordering::Relaxed) {
            return None;
        }

        let entry = match entry_res {
            Ok(e) => e,
            Err(_) => {
                session.error_count.fetch_add(1, Ordering::Relaxed);
                continue;
            }
        };

        let ft = match entry.file_type() {
            Ok(t) => t,
            Err(_) => {
                session.error_count.fetch_add(1, Ordering::Relaxed);
                continue;
            }
        };

        // Never follow symlinks or NTFS junctions to prevent infinite loops & double counting.
        if ft.is_symlink() {
            continue;
        }

        let entry_path = entry.path();
        if ft.is_dir() {
            subdirs.push(entry_path);
        } else if ft.is_file() {
            let meta = match entry.metadata() {
                Ok(m) => m,
                Err(_) => {
                    session.error_count.fetch_add(1, Ordering::Relaxed);
                    continue;
                }
            };
            let len = meta.len();
            let modified_epoch_secs = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs() as i64);

            session.scanned_files.fetch_add(1, Ordering::Relaxed);
            session.scanned_bytes.fetch_add(len, Ordering::Relaxed);

            let cleaned = clean_path_string(&entry_path);
            let name = entry.file_name().to_string_lossy().into_owned();
            let extension = entry_path
                .extension()
                .map(|e| e.to_string_lossy().to_ascii_lowercase());

            children.push(InternalNode {
                lookup_key: normalize_lookup_key(&cleaned),
                name,
                path: cleaned,
                size_bytes: len,
                is_dir: false,
                file_count: 1,
                dir_count: 0,
                modified_epoch_secs,
                extension,
                children: Vec::new(),
            });
        }
    }

    if session.cancel_flag.load(Ordering::Relaxed) {
        return None;
    }

    if !subdirs.is_empty() {
        let mut sub_nodes: Vec<InternalNode> = subdirs
            .into_par_iter()
            .filter_map(|sub| scan_directory_recursive(&sub, session))
            .collect();
        children.append(&mut sub_nodes);
    }

    if session.cancel_flag.load(Ordering::Relaxed) {
        return None;
    }

    let mut total_size: u64 = 0;
    let mut total_files: u64 = 0;
    let mut total_dirs: u64 = 0;

    for child in &children {
        total_size = total_size.saturating_add(child.size_bytes);
        total_files = total_files.saturating_add(child.file_count);
        total_dirs = total_dirs.saturating_add(child.dir_count + u64::from(child.is_dir));
    }

    children.sort_by(|a, b| {
        b.size_bytes
            .cmp(&a.size_bytes)
            .then_with(|| a.name.cmp(&b.name))
    });

    let cleaned = clean_path_string(path);
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| cleaned.clone());

    let modified_epoch_secs = fs::metadata(path)
        .ok()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64);

    Some(InternalNode {
        lookup_key: normalize_lookup_key(&cleaned),
        name,
        path: cleaned,
        size_bytes: total_size,
        is_dir: true,
        file_count: total_files,
        dir_count: total_dirs,
        modified_epoch_secs,
        extension: None,
        children,
    })
}

fn find_node_with_breadcrumbs<'a>(
    node: &'a InternalNode,
    target_key: &str,
    breadcrumbs: &mut Vec<DiskBreadcrumb>,
) -> Option<&'a InternalNode> {
    breadcrumbs.push(DiskBreadcrumb {
        name: node.name.clone(),
        path: node.path.clone(),
    });

    if node.lookup_key == target_key {
        return Some(node);
    }

    for child in &node.children {
        if child.is_dir && target_is_same_or_descendant(target_key, &child.lookup_key) {
            if let Some(found) = find_node_with_breadcrumbs(child, target_key, breadcrumbs) {
                return Some(found);
            }
        }
    }

    breadcrumbs.pop();
    None
}

fn target_is_same_or_descendant(target_key: &str, candidate_key: &str) -> bool {
    if target_key == candidate_key {
        return true;
    }
    if !target_key.starts_with(candidate_key) {
        return false;
    }
    let rest = &target_key[candidate_key.len()..];
    rest.starts_with('/') || rest.starts_with('\\')
}

fn project_node(
    node: &InternalNode,
    depth: usize,
    max_depth: usize,
    max_children: usize,
) -> DiskTreeNode {
    let mut children = Vec::new();
    if node.is_dir && depth < max_depth && !node.children.is_empty() {
        let limit = if depth == 0 {
            max_children
        } else {
            max_children.min(10)
        };
        let child_max = max_children;

        let take = node.children.len().min(limit);
        for child in &node.children[..take] {
            children.push(project_node(child, depth + 1, max_depth, child_max));
        }

        if node.children.len() > take {
            let remainder = &node.children[take..];
            let agg_size: u64 = remainder.iter().map(|c| c.size_bytes).sum();
            let agg_files: u64 = remainder.iter().map(|c| c.file_count).sum();
            let agg_dirs: u64 = remainder
                .iter()
                .map(|c| c.dir_count + u64::from(c.is_dir))
                .sum();
            if agg_size > 0 || agg_files > 0 {
                children.push(DiskTreeNode {
                    name: format!("Other ({} smaller items)", remainder.len()),
                    path: format!("{}#other", node.path),
                    size_bytes: agg_size,
                    is_dir: false,
                    file_count: agg_files,
                    dir_count: agg_dirs,
                    modified_epoch_secs: None,
                    extension: None,
                    is_aggregated: true,
                    children: Vec::new(),
                });
            }
        }
    }

    DiskTreeNode {
        name: node.name.clone(),
        path: node.path.clone(),
        size_bytes: node.size_bytes,
        is_dir: node.is_dir,
        file_count: node.file_count,
        dir_count: node.dir_count,
        modified_epoch_secs: node.modified_epoch_secs,
        extension: node.extension.clone(),
        is_aggregated: false,
        children,
    }
}

/// Removes a deleted path from the cached tree and returns `(bytes_removed, files_removed, dirs_removed)`.
fn prune_node_recursive(node: &mut InternalNode, target_key: &str) -> Option<(u64, u64, u64)> {
    if let Some(idx) = node
        .children
        .iter()
        .position(|c| c.lookup_key == target_key)
    {
        let removed = node.children.remove(idx);
        let delta_size = removed.size_bytes;
        let delta_files = removed.file_count;
        let delta_dirs = removed.dir_count + u64::from(removed.is_dir);
        node.size_bytes = node.size_bytes.saturating_sub(delta_size);
        node.file_count = node.file_count.saturating_sub(delta_files);
        node.dir_count = node.dir_count.saturating_sub(delta_dirs);
        return Some((delta_size, delta_files, delta_dirs));
    }

    for child in &mut node.children {
        if child.is_dir && target_is_same_or_descendant(target_key, &child.lookup_key) {
            if let Some((d_size, d_files, d_dirs)) = prune_node_recursive(child, target_key) {
                node.size_bytes = node.size_bytes.saturating_sub(d_size);
                node.file_count = node.file_count.saturating_sub(d_files);
                node.dir_count = node.dir_count.saturating_sub(d_dirs);
                node.children.sort_by(|a, b| {
                    b.size_bytes
                        .cmp(&a.size_bytes)
                        .then_with(|| a.name.cmp(&b.name))
                });
                return Some((d_size, d_files, d_dirs));
            }
        }
    }

    None
}

fn saturating_sub_atomic(counter: &AtomicU64, delta: u64) {
    let mut cur = counter.load(Ordering::Relaxed);
    while let Err(next) = counter.compare_exchange_weak(
        cur,
        cur.saturating_sub(delta),
        Ordering::Relaxed,
        Ordering::Relaxed,
    ) {
        cur = next;
    }
}

fn estimate_size_if_small(path: &Path) -> u64 {
    if let Ok(meta) = fs::symlink_metadata(path) {
        if meta.is_file() {
            return meta.len();
        }
    }
    0
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn scans_nested_directory_computes_exact_sizes_and_drills_down() {
        let root = std::env::temp_dir().join(format!("btm_disk_scan_{}", Uuid::new_v4()));
        let sub_a = root.join("alpha");
        let sub_b = root.join("beta");
        fs::create_dir_all(&sub_a).expect("mkdir alpha");
        fs::create_dir_all(&sub_b).expect("mkdir beta");

        fs::write(root.join("root.bin"), vec![1u8; 200]).expect("write root.bin");
        fs::write(sub_a.join("big.dat"), vec![2u8; 1500]).expect("write big.dat");
        fs::write(sub_b.join("small.txt"), vec![3u8; 300]).expect("write small.txt");

        let manager = Arc::new(DiskScanManager::new());
        let start = manager
            .start_scan(root.to_string_lossy().into_owned())
            .expect("start scan");

        let mut progress = start.clone();
        for _ in 0..50 {
            progress = manager.get_progress(&start.scan_id).expect("progress");
            if progress.state == DiskScanState::Completed {
                break;
            }
            std::thread::sleep(Duration::from_millis(20));
        }

        assert_eq!(progress.state, DiskScanState::Completed);
        assert_eq!(progress.scanned_files, 3);
        assert_eq!(progress.scanned_bytes, 2000);

        let top = manager
            .get_subtree(&start.scan_id, None, 2, 50)
            .expect("top subtree");
        assert_eq!(top.node.size_bytes, 2000);
        assert_eq!(top.node.children[0].name, "alpha");
        assert_eq!(top.node.children[0].size_bytes, 1500);

        let alpha_path = top.node.children[0].path.clone();
        let drilled = manager
            .get_subtree(&start.scan_id, Some(&alpha_path), 2, 50)
            .expect("drilled subtree");
        assert_eq!(drilled.breadcrumbs.len(), 2);
        assert_eq!(drilled.node.name, "alpha");
        assert_eq!(drilled.node.children[0].name, "big.dat");

        // Verify pruning updates both tree totals and session atomic summary counters.
        let session = manager.get_session(&start.scan_id).expect("session");
        {
            let mut guard = session.tree.write().expect("tree write");
            let root_node = guard.as_mut().expect("root node");
            let alpha_key = normalize_lookup_key(&alpha_path);
            let (d_size, d_files, d_dirs) =
                prune_node_recursive(root_node, &alpha_key).expect("prune alpha");
            assert_eq!((d_size, d_files, d_dirs), (1500, 1, 1));
            saturating_sub_atomic(&session.scanned_bytes, d_size);
            saturating_sub_atomic(&session.scanned_files, d_files);
            saturating_sub_atomic(&session.scanned_dirs, d_dirs);
            assert_eq!(root_node.size_bytes, 500);
        }
        let after = manager.get_progress(&start.scan_id).expect("after progress");
        assert_eq!(after.scanned_bytes, 500);
        assert_eq!(after.scanned_files, 2);
        // scanned_dirs counts root + alpha + beta (3), so pruning alpha leaves root + beta (2).
        assert_eq!(after.scanned_dirs, 2);

        let _ = fs::remove_dir_all(&root);
    }
}

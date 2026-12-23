use std::sync::Arc;

use tauri::State;

use crate::commands::system::AppState;
use crate::disk::DiskScanManager;
use crate::error::AppError;
use crate::models::{
    CleanupDryRunResult, CleanupExecutionResult, CleanupRule, DiskScanProgress, DiskSubtreeResponse,
};

#[tauri::command]
pub async fn start_disk_scan(
    state: State<'_, AppState>,
    root_path: String,
) -> Result<DiskScanProgress, AppError> {
    state.disk_scanner.start_scan(root_path)
}

#[tauri::command]
pub async fn get_disk_scan_progress(
    state: State<'_, AppState>,
    scan_id: String,
) -> Result<DiskScanProgress, AppError> {
    state.disk_scanner.get_progress(&scan_id)
}

#[tauri::command]
pub async fn cancel_disk_scan(
    state: State<'_, AppState>,
    scan_id: String,
) -> Result<DiskScanProgress, AppError> {
    state.disk_scanner.cancel_scan(&scan_id)
}

#[tauri::command]
pub async fn get_disk_subtree(
    state: State<'_, AppState>,
    scan_id: String,
    target_path: Option<String>,
    max_depth: Option<usize>,
    max_children: Option<usize>,
) -> Result<DiskSubtreeResponse, AppError> {
    let scanner = Arc::clone(&state.disk_scanner);
    tokio::task::spawn_blocking(move || {
        scanner.get_subtree(
            &scan_id,
            target_path.as_deref(),
            max_depth.unwrap_or(2),
            max_children.unwrap_or(60),
        )
    })
    .await
    .map_err(|err| AppError::OsError {
        message: format!("Disk subtree query failed: {err}"),
        code: None,
    })?
}

#[tauri::command]
pub async fn reveal_in_file_manager(path: String) -> Result<(), AppError> {
    tokio::task::spawn_blocking(move || DiskScanManager::reveal_in_file_manager(path))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Failed to open file manager: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn trash_disk_item(
    state: State<'_, AppState>,
    scan_id: Option<String>,
    path: String,
) -> Result<u64, AppError> {
    let scanner = Arc::clone(&state.disk_scanner);
    tokio::task::spawn_blocking(move || {
        scanner.trash_item_and_prune(scan_id.as_deref(), path)
    })
    .await
    .map_err(|err| AppError::OsError {
        message: format!("Trash operation failed: {err}"),
        code: None,
    })?
}

#[tauri::command]
pub async fn save_cleanup_rule(
    state: State<'_, AppState>,
    rule: CleanupRule,
) -> Result<CleanupRule, AppError> {
    state.config.upsert_cleanup_rule(rule)
}

#[tauri::command]
pub async fn delete_cleanup_rule(
    state: State<'_, AppState>,
    id: String,
) -> Result<bool, AppError> {
    state.config.delete_cleanup_rule(&id)
}

#[tauri::command]
pub async fn toggle_cleanup_rule(
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> Result<CleanupRule, AppError> {
    state.config.toggle_cleanup_rule(&id, enabled)
}

#[tauri::command]
pub async fn preview_cleanup_rule(
    state: State<'_, AppState>,
    rule_id: String,
) -> Result<CleanupDryRunResult, AppError> {
    let rule = state.config.get_cleanup_rule(&rule_id)?;
    let cleanup = Arc::clone(&state.cleanup);
    tokio::task::spawn_blocking(move || cleanup.dry_run(&rule))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Dry-run cleanup scan failed: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn execute_cleanup_rule(
    state: State<'_, AppState>,
    rule_id: String,
    dry_run_token: String,
    selected_paths: Option<Vec<String>>,
) -> Result<CleanupExecutionResult, AppError> {
    let cleanup = Arc::clone(&state.cleanup);
    tokio::task::spawn_blocking(move || cleanup.execute(&rule_id, &dry_run_token, selected_paths))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Cleanup execution failed: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn find_file_locks(
    path: String,
) -> Result<crate::models::FileLockLookupResult, AppError> {
    tokio::task::spawn_blocking(move || crate::platform::find_file_locks(&path))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("File lock lookup failed: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn get_cleanup_presets() -> Result<Vec<crate::models::CleanupPreset>, AppError> {
    Ok(crate::disk::get_cleanup_presets())
}

#[tauri::command]
pub async fn scan_dev_artifacts(
    root_path: String,
) -> Result<crate::models::DevArtifactsScanResult, AppError> {
    tokio::task::spawn_blocking(move || crate::disk::scan_dev_artifacts(&root_path))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Dev artifact scan failed: {err}"),
            code: None,
        })?
}

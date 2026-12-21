use std::sync::Arc;

use tauri::State;

use crate::disk::{CleanupManager, DiskScanManager};
use crate::error::AppError;
use crate::models::{HostInfo, TelemetrySnapshot};
use crate::monitor::MonitorHandle;
use crate::profiles::ProfileEngine;
use crate::storage::ConfigStore;

pub struct AppState {
    pub monitor: MonitorHandle,
    pub config: Arc<ConfigStore>,
    pub disk_scanner: Arc<DiskScanManager>,
    pub cleanup: Arc<CleanupManager>,
    pub profiles: Arc<ProfileEngine>,
}

#[tauri::command]
pub async fn get_host_info(state: State<'_, AppState>) -> Result<HostInfo, AppError> {
    let config_path = state.config.path().to_string_lossy().into_owned();
    state.monitor.host_info(config_path).await
}

#[tauri::command]
pub async fn get_telemetry_snapshot(
    state: State<'_, AppState>,
) -> Result<TelemetrySnapshot, AppError> {
    state.monitor.sample().await
}

#[tauri::command]
pub async fn copy_to_clipboard(text: String) -> Result<(), AppError> {
    tokio::task::spawn_blocking(move || crate::platform::copy_to_clipboard(&text))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Clipboard write task failed: {err}"),
            code: None,
        })?
}

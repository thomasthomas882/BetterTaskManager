use tauri::State;

use crate::commands::system::AppState;
use crate::error::AppError;
use crate::models::{PortsSnapshot, ProcessActionResult, ProcessDetails, ProcessPriority};
use crate::platform;

#[tauri::command]
pub async fn get_open_ports(state: State<'_, AppState>) -> Result<PortsSnapshot, AppError> {
    state.monitor.list_ports().await
}

#[tauri::command]
pub async fn get_process_details(
    state: State<'_, AppState>,
    pid: u32,
) -> Result<ProcessDetails, AppError> {
    state.monitor.process_details(pid).await
}

#[tauri::command]
pub async fn terminate_process(pid: u32, force: bool) -> Result<ProcessActionResult, AppError> {
    tokio::task::spawn_blocking(move || platform::terminate_process(pid, force))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Process termination task failed for PID {pid}: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn set_process_priority(
    pid: u32,
    priority: ProcessPriority,
) -> Result<ProcessActionResult, AppError> {
    tokio::task::spawn_blocking(move || platform::set_process_priority(pid, priority))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Priority change task failed for PID {pid}: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn set_process_affinity(
    pid: u32,
    affinity_mask: u64,
) -> Result<ProcessActionResult, AppError> {
    tokio::task::spawn_blocking(move || platform::set_process_affinity(pid, affinity_mask))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Affinity change task failed for PID {pid}: {err}"),
            code: None,
        })?
}

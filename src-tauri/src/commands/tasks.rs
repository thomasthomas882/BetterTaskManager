use crate::error::AppError;
use crate::models::{ScheduledTaskActionResult, ScheduledTasksSnapshot};
use crate::platform;

#[tauri::command]
pub async fn get_scheduled_tasks() -> Result<ScheduledTasksSnapshot, AppError> {
    tokio::task::spawn_blocking(platform::list_scheduled_tasks)
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Scheduled tasks scan failed: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn set_scheduled_task_enabled(
    path: String,
    name: String,
    enabled: bool,
) -> Result<ScheduledTaskActionResult, AppError> {
    tokio::task::spawn_blocking(move || platform::set_scheduled_task_enabled(&path, &name, enabled))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Scheduled task update failed: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn run_scheduled_task_now(
    path: String,
    name: String,
) -> Result<ScheduledTaskActionResult, AppError> {
    tokio::task::spawn_blocking(move || platform::run_scheduled_task_now(&path, &name))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Scheduled task launch failed: {err}"),
            code: None,
        })?
}

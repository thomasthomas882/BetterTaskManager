use crate::error::AppError;
use crate::models::{StartupEntry, StartupSnapshot};

#[tauri::command]
pub async fn get_startup_entries() -> Result<StartupSnapshot, AppError> {
    tokio::task::spawn_blocking(crate::platform::list_startup_entries)
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Startup entries task failed: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn set_startup_entry_enabled(id: String, enabled: bool) -> Result<StartupEntry, AppError> {
    tokio::task::spawn_blocking(move || crate::platform::set_startup_entry_enabled(&id, enabled))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Startup toggle task failed: {err}"),
            code: None,
        })?
}

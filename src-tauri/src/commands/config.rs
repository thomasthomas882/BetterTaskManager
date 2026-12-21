use tauri::{AppHandle, Emitter, State};

use crate::commands::system::AppState;
use crate::error::AppError;
use crate::models::{AppConfig, AppSettings};

#[tauri::command]
pub async fn get_config(state: State<'_, AppState>) -> Result<AppConfig, AppError> {
    state.config.get_config()
}

#[tauri::command]
pub async fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppConfig, AppError> {
    let updated = state.config.update_settings(settings)?;
    let _ = app.emit("settings-updated", &updated);
    Ok(updated)
}

#[tauri::command]
pub async fn reset_config(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppConfig, AppError> {
    let updated = state.config.reset_to_defaults()?;
    let _ = app.emit("settings-updated", &updated);
    Ok(updated)
}

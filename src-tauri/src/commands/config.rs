use tauri::State;

use crate::commands::system::AppState;
use crate::error::AppError;
use crate::models::{AppConfig, AppSettings};

#[tauri::command]
pub async fn get_config(state: State<'_, AppState>) -> Result<AppConfig, AppError> {
    state.config.get_config()
}

#[tauri::command]
pub async fn update_settings(
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppConfig, AppError> {
    state.config.update_settings(settings)
}

#[tauri::command]
pub async fn reset_config(state: State<'_, AppState>) -> Result<AppConfig, AppError> {
    state.config.reset_to_defaults()
}

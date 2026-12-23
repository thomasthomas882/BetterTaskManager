use tauri::State;

use crate::commands::system::AppState;
use crate::error::AppError;
use crate::models::{FocusModeConfig, FocusModeStatus, HotkeyStatus, PowerPlansSnapshot};
use crate::platform;

#[tauri::command]
pub async fn get_power_status(state: State<'_, AppState>) -> Result<PowerPlansSnapshot, AppError> {
    state.power_focus.status()
}

#[tauri::command]
pub async fn set_power_plan(guid: String) -> Result<String, AppError> {
    tokio::task::spawn_blocking(move || platform::set_active_power_plan(&guid))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Power plan switch task failed: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn save_focus_mode_config(
    state: State<'_, AppState>,
    focus: FocusModeConfig,
) -> Result<FocusModeConfig, AppError> {
    state.config.update_focus_mode_config(focus)
}

#[tauri::command]
pub async fn set_focus_mode_manual(
    state: State<'_, AppState>,
    active: bool,
) -> Result<FocusModeStatus, AppError> {
    state.power_focus.set_manual_active(active)
}

#[tauri::command]
pub async fn get_hotkey_status(state: State<'_, AppState>) -> Result<HotkeyStatus, AppError> {
    Ok(state.hotkeys.status())
}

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
    let prev = state.config.get_config()?.settings;
    let updated = state.config.update_settings(settings)?;

    if prev.launch_at_login != updated.settings.launch_at_login
        || (updated.settings.launch_at_login
            && prev.start_minimized_to_tray != updated.settings.start_minimized_to_tray)
    {
        let _ = crate::platform::sync_launch_at_login(
            updated.settings.launch_at_login,
            updated.settings.start_minimized_to_tray,
        );
    }

    state.hotkeys.apply_settings(
        updated.settings.global_hotkeys_enabled,
        &updated.settings.hotkey_show_main,
        &updated.settings.hotkey_toggle_hud,
    );

    let _ = app.emit("settings-updated", &updated);
    Ok(updated)
}

#[tauri::command]
pub async fn reset_config(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<AppConfig, AppError> {
    let prev = state.config.get_config()?.settings;
    let updated = state.config.reset_to_defaults()?;
    if prev.launch_at_login {
        let _ = crate::platform::sync_launch_at_login(false, false);
    }
    state.hotkeys.apply_settings(
        updated.settings.global_hotkeys_enabled,
        &updated.settings.hotkey_show_main,
        &updated.settings.hotkey_toggle_hud,
    );
    let _ = app.emit("settings-updated", &updated);
    Ok(updated)
}

use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder};

use crate::commands::system::AppState;
use crate::error::AppError;

pub async fn toggle_mini_hud_inner(app: &AppHandle) -> Result<bool, AppError> {
    let always_on_top = app
        .try_state::<AppState>()
        .and_then(|s| s.config.get_config().ok())
        .map(|c| c.settings.hud_always_on_top)
        .unwrap_or(true);

    if let Some(win) = app.get_webview_window("hud") {
        if win.is_visible().unwrap_or(false) {
            win.hide().map_err(|err| AppError::OsError {
                message: format!("Failed to hide Mini HUD window: {err}"),
                code: None,
            })?;
            let _ = app.emit("hud-visibility-changed", false);
            return Ok(false);
        }
        let _ = win.set_always_on_top(always_on_top);
        win.show().map_err(|err| AppError::OsError {
            message: format!("Failed to show Mini HUD window: {err}"),
            code: None,
        })?;
        let _ = win.set_focus();
        let _ = app.emit("hud-visibility-changed", true);
        return Ok(true);
    }

    WebviewWindowBuilder::new(
        app,
        "hud",
        WebviewUrl::App("index.html?mode=hud".into()),
    )
    .title("Better Task Manager — Mini HUD")
    .inner_size(430.0, 108.0)
    .min_inner_size(320.0, 84.0)
    .resizable(true)
    .decorations(false)
    .always_on_top(always_on_top)
    .skip_taskbar(true)
    .visible(true)
    .build()
    .map_err(|err| AppError::OsError {
        message: format!("Failed to create Mini HUD window: {err}"),
        code: None,
    })?;

    let _ = app.emit("hud-visibility-changed", true);
    Ok(true)
}

#[tauri::command]
pub async fn toggle_mini_hud(app: AppHandle) -> Result<bool, AppError> {
    toggle_mini_hud_inner(&app).await
}

#[tauri::command]
pub async fn get_mini_hud_visible(app: AppHandle) -> Result<bool, AppError> {
    Ok(app
        .get_webview_window("hud")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false))
}

#[tauri::command]
pub async fn show_main_window(app: AppHandle) -> Result<(), AppError> {
    crate::tray::focus_main_window(&app);
    Ok(())
}

#[tauri::command]
pub async fn set_hud_always_on_top(
    app: AppHandle,
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<(), AppError> {
    let mut cfg = state.config.get_config()?.settings;
    cfg.hud_always_on_top = enabled;
    let updated = state.config.update_settings(cfg)?;
    let _ = app.emit("settings-updated", &updated);
    if let Some(win) = app.get_webview_window("hud") {
        let _ = win.set_always_on_top(enabled);
    }
    Ok(())
}

#[tauri::command]
pub async fn restart_as_admin(app: AppHandle, state: State<'_, AppState>) -> Result<(), AppError> {
    if crate::platform::is_elevated() {
        return Ok(());
    }
    crate::platform::launch_elevated_self()?;
    state
        .allow_exit
        .store(true, std::sync::atomic::Ordering::Relaxed);
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub async fn open_external_url(url: String) -> Result<(), AppError> {
    crate::platform::open_external_url(&url)
}

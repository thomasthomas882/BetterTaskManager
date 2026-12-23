use std::collections::HashMap;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};

use crate::alerts::AlertEngine;
use crate::disk::{CleanupManager, DiskScanManager};
use crate::error::AppError;
use crate::hotkeys::HotkeyManager;
use crate::icons::IconCache;
use crate::models::{AlertSeverity, HostInfo, TelemetrySnapshot};
use crate::monitor::MonitorHandle;
use crate::power::PowerFocusManager;
use crate::profiles::ProfileEngine;
use crate::storage::ConfigStore;

pub struct AppState {
    pub monitor: MonitorHandle,
    pub config: Arc<ConfigStore>,
    pub disk_scanner: Arc<DiskScanManager>,
    pub cleanup: Arc<CleanupManager>,
    pub profiles: Arc<ProfileEngine>,
    pub alerts: Arc<AlertEngine>,
    pub hotkeys: Arc<HotkeyManager>,
    pub power_focus: Arc<PowerFocusManager>,
    pub icons: Arc<IconCache>,
    pub allow_exit: Arc<AtomicBool>,
}

#[tauri::command]
pub async fn get_host_info(state: State<'_, AppState>) -> Result<HostInfo, AppError> {
    let config_path = state.config.path().to_string_lossy().into_owned();
    state.monitor.host_info(config_path).await
}

#[tauri::command]
pub async fn get_telemetry_snapshot(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<TelemetrySnapshot, AppError> {
    let snapshot = state.monitor.sample().await?;

    let _focus = state.power_focus.evaluate_processes(&snapshot.processes);
    let suppress_non_critical = state.power_focus.should_suppress_alert_notifications();

    let fired = state.alerts.evaluate_snapshot(&snapshot);
    for (event, send_notify) in fired {
        let _ = app.emit("alert-triggered", &event);
        let allow_toast = send_notify
            && (!suppress_non_critical || matches!(event.severity, AlertSeverity::Critical));
        if allow_toast {
            let title = format!("Better Task Manager — {}", event.rule_name);
            let body = event.message.clone();
            let _ = tokio::task::spawn_blocking(move || {
                crate::platform::send_desktop_notification(&title, &body);
            });
        }
    }

    let show_tooltip = state
        .config
        .get_config()
        .map(|c| c.settings.show_tray_tooltip_metrics)
        .unwrap_or(true);
    crate::tray::update_tray_tooltip(&app, &snapshot, show_tooltip);

    Ok(snapshot)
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

#[tauri::command]
pub async fn get_app_icons(
    state: State<'_, AppState>,
    paths: Vec<String>,
) -> Result<HashMap<String, Option<String>>, AppError> {
    let icons = Arc::clone(&state.icons);
    tokio::task::spawn_blocking(move || icons.get_batch(paths))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Icon extraction task failed: {err}"),
            code: None,
        })
}

use std::sync::Arc;

use tauri::{AppHandle, Emitter, State};

use crate::commands::system::AppState;
use crate::error::AppError;
use crate::models::{AlertEngineStatus, AlertEvent, AlertRule};

#[tauri::command]
pub async fn get_alert_status(state: State<'_, AppState>) -> Result<AlertEngineStatus, AppError> {
    Ok(state.alerts.status())
}

#[tauri::command]
pub async fn save_alert_rule(
    state: State<'_, AppState>,
    rule: AlertRule,
) -> Result<AlertRule, AppError> {
    state.config.upsert_alert_rule(rule)
}

#[tauri::command]
pub async fn delete_alert_rule(state: State<'_, AppState>, id: String) -> Result<bool, AppError> {
    state.config.delete_alert_rule(&id)
}

#[tauri::command]
pub async fn toggle_alert_rule(
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> Result<AlertRule, AppError> {
    state.config.toggle_alert_rule(&id, enabled)
}

#[tauri::command]
pub async fn set_alerts_enabled(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<AlertEngineStatus, AppError> {
    state.alerts.set_enabled(enabled);
    Ok(state.alerts.status())
}

#[tauri::command]
pub async fn acknowledge_all_alerts(
    state: State<'_, AppState>,
) -> Result<AlertEngineStatus, AppError> {
    state.alerts.acknowledge_all();
    Ok(state.alerts.status())
}

#[tauri::command]
pub async fn clear_alert_events(state: State<'_, AppState>) -> Result<AlertEngineStatus, AppError> {
    state.alerts.clear_events();
    Ok(state.alerts.status())
}

#[tauri::command]
pub async fn test_alert_rule(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
) -> Result<AlertEvent, AppError> {
    let alerts: Arc<_> = Arc::clone(&state.alerts);
    let (event, send_notify) = alerts.fire_test_event(&id)?;
    let _ = app.emit("alert-triggered", &event);
    if send_notify {
        let title = format!("Better Task Manager — {}", event.rule_name);
        let body = event.message.clone();
        let _ = tokio::task::spawn_blocking(move || {
            crate::platform::send_desktop_notification(&title, &body);
        });
    }
    Ok(event)
}

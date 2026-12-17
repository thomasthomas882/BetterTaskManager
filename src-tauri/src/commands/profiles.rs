use std::sync::Arc;

use tauri::State;

use crate::commands::system::AppState;
use crate::error::AppError;
use crate::models::{PerformanceProfile, ProfileRunSummary, ProfileWatcherStatus};

#[tauri::command]
pub async fn save_performance_profile(
    state: State<'_, AppState>,
    profile: PerformanceProfile,
) -> Result<PerformanceProfile, AppError> {
    state.config.upsert_performance_profile(profile)
}

#[tauri::command]
pub async fn delete_performance_profile(
    state: State<'_, AppState>,
    id: String,
) -> Result<bool, AppError> {
    state.config.delete_performance_profile(&id)
}

#[tauri::command]
pub async fn toggle_performance_profile(
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> Result<PerformanceProfile, AppError> {
    state.config.toggle_performance_profile(&id, enabled)
}

#[tauri::command]
pub async fn run_performance_profiles_now(
    state: State<'_, AppState>,
) -> Result<ProfileRunSummary, AppError> {
    let profiles = Arc::clone(&state.profiles);
    tokio::task::spawn_blocking(move || profiles.run_once(true))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Profile enforcement task failed: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn get_profile_watcher_status(
    state: State<'_, AppState>,
) -> Result<ProfileWatcherStatus, AppError> {
    state.profiles.status()
}

#[tauri::command]
pub async fn set_profile_watcher_enabled(
    state: State<'_, AppState>,
    enabled: bool,
) -> Result<ProfileWatcherStatus, AppError> {
    state.profiles.set_enabled(enabled);
    state.profiles.status()
}

#[tauri::command]
pub async fn clear_profile_enforcement_log(
    state: State<'_, AppState>,
) -> Result<ProfileWatcherStatus, AppError> {
    state.profiles.clear_logs();
    state.profiles.status()
}

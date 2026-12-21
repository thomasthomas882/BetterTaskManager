use crate::error::AppError;
use crate::models::{ServiceAction, ServiceActionResult, ServiceStartupType, ServicesSnapshot};

#[tauri::command]
pub async fn get_services() -> Result<ServicesSnapshot, AppError> {
    tokio::task::spawn_blocking(crate::platform::list_services)
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Services listing task failed: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn control_service(
    service_name: String,
    action: ServiceAction,
) -> Result<ServiceActionResult, AppError> {
    tokio::task::spawn_blocking(move || crate::platform::control_service(&service_name, action))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Service control task failed: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn set_service_startup_type(
    service_name: String,
    startup_type: ServiceStartupType,
) -> Result<ServiceActionResult, AppError> {
    tokio::task::spawn_blocking(move || {
        crate::platform::set_service_startup_type(&service_name, startup_type)
    })
    .await
    .map_err(|err| AppError::OsError {
        message: format!("Service startup type task failed: {err}"),
        code: None,
    })?
}

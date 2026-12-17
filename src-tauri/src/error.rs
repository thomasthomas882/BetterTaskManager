use serde::ser::SerializeStruct;
use serde::Serialize;
use thiserror::Error;

/// Structured backend error returned across Tauri IPC commands.
#[derive(Debug, Error)]
pub enum AppError {
    #[error("{message}")]
    PermissionDenied { message: String, hint: String },

    #[error("Process {pid} was not found or has already exited.")]
    ProcessNotFound { pid: u32 },

    #[error("Process {pid} is protected: {reason}")]
    ProtectedProcess { pid: u32, reason: String },

    #[error("{message}")]
    UnsupportedOperation { message: String, hint: String },

    #[error("{message}")]
    InvalidInput { message: String },

    #[error("Configuration storage error: {message}")]
    StorageError { message: String },

    #[error("{message}")]
    OsError { message: String, code: Option<i32> },
}

impl AppError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::PermissionDenied { .. } => "PERMISSION_DENIED",
            Self::ProcessNotFound { .. } => "PROCESS_NOT_FOUND",
            Self::ProtectedProcess { .. } => "PROTECTED_PROCESS",
            Self::UnsupportedOperation { .. } => "UNSUPPORTED_OPERATION",
            Self::InvalidInput { .. } => "INVALID_INPUT",
            Self::StorageError { .. } => "STORAGE_ERROR",
            Self::OsError { .. } => "OS_ERROR",
        }
    }

    pub fn hint(&self) -> Option<&str> {
        match self {
            Self::PermissionDenied { hint, .. } => Some(hint.as_str()),
            Self::ProtectedProcess { .. } => Some(
                "Core operating system and security-protected processes cannot be terminated or altered.",
            ),
            Self::UnsupportedOperation { hint, .. } => Some(hint.as_str()),
            Self::OsError {
                code: Some(_), ..
            } => None,
            _ => None,
        }
    }

    pub fn is_permission_denied(&self) -> bool {
        matches!(
            self,
            Self::PermissionDenied { .. } | Self::ProtectedProcess { .. }
        )
    }
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        let mut state = serializer.serialize_struct("AppError", 4)?;
        state.serialize_field("code", self.code())?;
        state.serialize_field("message", &self.to_string())?;
        state.serialize_field("hint", &self.hint())?;
        state.serialize_field("isPermissionDenied", &self.is_permission_denied())?;
        state.end()
    }
}

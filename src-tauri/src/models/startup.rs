use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StartupSource {
    RegistryHkcu,
    RegistryHklm,
    RegistryHklmWow64,
    StartupFolderUser,
    StartupFolderCommon,
    XdgAutostartUser,
    XdgAutostartSystem,
    LaunchAgent,
}

impl StartupSource {
    pub fn as_key(self) -> &'static str {
        match self {
            Self::RegistryHkcu => "registry_hkcu",
            Self::RegistryHklm => "registry_hklm",
            Self::RegistryHklmWow64 => "registry_hklm_wow64",
            Self::StartupFolderUser => "startup_folder_user",
            Self::StartupFolderCommon => "startup_folder_common",
            Self::XdgAutostartUser => "xdg_autostart_user",
            Self::XdgAutostartSystem => "xdg_autostart_system",
            Self::LaunchAgent => "launch_agent",
        }
    }

    pub fn from_key(key: &str) -> Option<Self> {
        match key {
            "registry_hkcu" => Some(Self::RegistryHkcu),
            "registry_hklm" => Some(Self::RegistryHklm),
            "registry_hklm_wow64" => Some(Self::RegistryHklmWow64),
            "startup_folder_user" => Some(Self::StartupFolderUser),
            "startup_folder_common" => Some(Self::StartupFolderCommon),
            "xdg_autostart_user" => Some(Self::XdgAutostartUser),
            "xdg_autostart_system" => Some(Self::XdgAutostartSystem),
            "launch_agent" => Some(Self::LaunchAgent),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StartupScope {
    CurrentUser,
    AllUsers,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StartupImpact {
    High,
    Medium,
    Low,
    NotMeasured,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupEntry {
    pub id: String,
    pub name: String,
    pub command: String,
    pub executable_path: Option<String>,
    pub publisher: Option<String>,
    pub location: String,
    pub source: StartupSource,
    pub scope: StartupScope,
    pub enabled: bool,
    pub impact: StartupImpact,
    pub exists_on_disk: bool,
    pub requires_elevation: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartupSnapshot {
    pub timestamp_ms: i64,
    pub total_count: usize,
    pub enabled_count: usize,
    pub disabled_count: usize,
    pub entries: Vec<StartupEntry>,
}

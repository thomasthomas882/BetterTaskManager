use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ServiceState {
    Running,
    Stopped,
    StartPending,
    StopPending,
    Paused,
    PausePending,
    ContinuePending,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ServiceStartupType {
    Automatic,
    AutomaticDelayed,
    Manual,
    Disabled,
    System,
    Unknown,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ServiceAction {
    Start,
    Stop,
    Restart,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceEntry {
    pub name: String,
    pub display_name: String,
    pub description: Option<String>,
    pub state: ServiceState,
    pub startup_type: ServiceStartupType,
    pub pid: Option<u32>,
    pub binary_path: Option<String>,
    pub account: Option<String>,
    pub can_stop: bool,
    pub is_protected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServicesSnapshot {
    pub timestamp_ms: i64,
    pub total_count: usize,
    pub running_count: usize,
    pub stopped_count: usize,
    pub entries: Vec<ServiceEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceActionResult {
    pub service_name: String,
    pub action: String,
    pub new_state: ServiceState,
    pub new_startup_type: Option<ServiceStartupType>,
    pub message: String,
}

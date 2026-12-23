use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProcessPriority {
    Idle,
    BelowNormal,
    Normal,
    AboveNormal,
    High,
    Realtime,
}

impl ProcessPriority {
    /// Realtime priority can starve critical OS input/driver threads on Windows,
    /// so we expose it for display but block setting it through the standard UI.
    pub fn is_user_settable(&self) -> bool {
        !matches!(self, Self::Realtime)
    }

    pub fn label(&self) -> &'static str {
        match self {
            Self::Idle => "Idle",
            Self::BelowNormal => "Below Normal",
            Self::Normal => "Normal",
            Self::AboveNormal => "Above Normal",
            Self::High => "High",
            Self::Realtime => "Realtime",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessSummary {
    pub pid: u32,
    pub parent_pid: Option<u32>,
    pub name: String,
    pub exe_path: Option<String>,
    pub status: String,
    pub cpu_percent: f32,
    pub memory_bytes: u64,
    pub memory_percent: f32,
    pub disk_read_bytes_per_sec: u64,
    pub disk_write_bytes_per_sec: u64,
    /// Per-process network throughput requires kernel ETW/eBPF capture and is reported
    /// as `None` unless an elevated network collector is active.
    pub network_bytes_per_sec: Option<u64>,
    pub gpu_percent: Option<f32>,
    pub gpu_memory_bytes: Option<u64>,
    pub user: Option<String>,
    pub priority: Option<ProcessPriority>,
    pub run_time_secs: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessDetails {
    pub summary: ProcessSummary,
    pub cmd: Vec<String>,
    pub cwd: Option<String>,
    pub virtual_memory_bytes: u64,
    pub total_read_bytes: u64,
    pub total_written_bytes: u64,
    pub start_time_epoch_secs: u64,
    pub affinity_mask: Option<u64>,
    pub system_affinity_mask: Option<u64>,
    pub child_pids: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessActionResult {
    pub pid: u32,
    pub action: String,
    pub message: String,
    pub new_priority: Option<ProcessPriority>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessTreeFailure {
    pub pid: u32,
    pub name: String,
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProcessTreeActionResult {
    pub root_pid: u32,
    pub terminated_pids: Vec<u32>,
    pub failed: Vec<ProcessTreeFailure>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileLockHolder {
    pub pid: u32,
    pub name: String,
    pub app_type: String,
    pub service_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileLockLookupResult {
    pub path: String,
    pub supported: bool,
    pub holders: Vec<FileLockHolder>,
    pub note: Option<String>,
}

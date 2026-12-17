use serde::{Deserialize, Serialize};

use super::ProcessPriority;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MatchMode {
    Exact,
    Substring,
    Regex,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PerformanceProfile {
    pub id: String,
    pub name: String,
    pub enabled: bool,
    pub pattern: String,
    pub match_mode: MatchMode,
    pub case_sensitive: bool,
    pub priority: Option<ProcessPriority>,
    pub affinity_mask: Option<u64>,
    pub notes: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileEnforcementEntry {
    pub timestamp_ms: i64,
    pub profile_id: String,
    pub profile_name: String,
    pub pid: u32,
    pub process_name: String,
    pub applied_priority: Option<ProcessPriority>,
    pub applied_affinity_mask: Option<u64>,
    pub success: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileRunSummary {
    pub timestamp_ms: i64,
    pub scanned_processes: usize,
    pub matched_processes: usize,
    pub applied_count: usize,
    pub already_compliant_count: usize,
    pub failed_count: usize,
    pub entries: Vec<ProfileEnforcementEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileWatcherStatus {
    pub enabled: bool,
    pub poll_interval_ms: u64,
    pub last_run_at_ms: Option<i64>,
    pub total_applied: u64,
    pub recent_logs: Vec<ProfileEnforcementEntry>,
}

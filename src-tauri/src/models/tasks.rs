use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScheduledTaskState {
    Ready,
    Running,
    Disabled,
    Queued,
    Unknown,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledTaskEntry {
    pub id: String,
    pub name: String,
    pub path: String,
    pub state: ScheduledTaskState,
    pub enabled: bool,
    pub author: Option<String>,
    pub description: Option<String>,
    pub actions: String,
    pub last_run_time: Option<String>,
    pub next_run_time: Option<String>,
    pub last_task_result: Option<i64>,
    pub is_microsoft: bool,
    pub protected: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledTasksSnapshot {
    pub supported: bool,
    pub is_elevated: bool,
    pub total_count: usize,
    pub ready_count: usize,
    pub running_count: usize,
    pub disabled_count: usize,
    pub entries: Vec<ScheduledTaskEntry>,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduledTaskActionResult {
    pub path: String,
    pub name: String,
    pub action: String,
    pub message: String,
}

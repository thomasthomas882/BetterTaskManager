use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AlertMetric {
    CpuTotal,
    MemoryPercent,
    GpuUsage,
    GpuVramPercent,
    GpuTempC,
    DiskVolumePercent,
    ProcessCpu,
    ProcessMemoryMb,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AlertSeverity {
    Info,
    Warning,
    Critical,
}

impl Default for AlertSeverity {
    fn default() -> Self {
        Self::Warning
    }
}

fn default_true() -> bool {
    true
}

fn default_cooldown_secs() -> u32 {
    60
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AlertRule {
    pub id: String,
    pub name: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    pub metric: AlertMetric,
    pub threshold: f64,
    pub duration_secs: u32,
    #[serde(default = "default_cooldown_secs")]
    pub cooldown_secs: u32,
    pub severity: AlertSeverity,
    pub target_filter: Option<String>,
    #[serde(default = "default_true")]
    pub send_desktop_notification: bool,
    #[serde(default = "default_true")]
    pub highlight_ui: bool,
    pub created_at: i64,
    pub updated_at: i64,
}

impl Default for AlertRule {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            enabled: true,
            metric: AlertMetric::CpuTotal,
            threshold: 90.0,
            duration_secs: 5,
            cooldown_secs: default_cooldown_secs(),
            severity: AlertSeverity::Warning,
            target_filter: None,
            send_desktop_notification: true,
            highlight_ui: true,
            created_at: 0,
            updated_at: 0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertEvent {
    pub id: String,
    pub rule_id: String,
    pub rule_name: String,
    pub metric: AlertMetric,
    pub severity: AlertSeverity,
    pub observed_value: f64,
    pub threshold: f64,
    pub message: String,
    pub target: Option<String>,
    pub timestamp_ms: i64,
    pub acknowledged: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveAlertBreach {
    pub rule_id: String,
    pub rule_name: String,
    pub metric: AlertMetric,
    pub severity: AlertSeverity,
    pub observed_value: f64,
    pub threshold: f64,
    pub message: String,
    pub target: Option<String>,
    pub since_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AlertEngineStatus {
    pub enabled: bool,
    pub active_breaches: Vec<ActiveAlertBreach>,
    pub recent_events: Vec<AlertEvent>,
    pub unacknowledged_count: usize,
}

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerPlanInfo {
    pub guid: String,
    pub name: String,
    pub active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FocusModeStatus {
    pub active: bool,
    pub manual_active: bool,
    pub matched_process: Option<String>,
    pub active_power_plan_guid: Option<String>,
    pub previous_power_plan_guid: Option<String>,
    pub previous_power_plan_name: Option<String>,
    pub suppressing_alert_notifications: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PowerPlansSnapshot {
    pub supported: bool,
    pub active_guid: Option<String>,
    pub plans: Vec<PowerPlanInfo>,
    pub focus_mode: FocusModeStatus,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HotkeyStatus {
    pub supported: bool,
    pub enabled: bool,
    pub show_main: String,
    pub toggle_hud: String,
    pub show_main_active: bool,
    pub toggle_hud_active: bool,
    pub show_main_error: Option<String>,
    pub toggle_hud_error: Option<String>,
}

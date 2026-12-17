use serde::{Deserialize, Serialize};

use super::{CleanupRule, PerformanceProfile};

pub const CURRENT_CONFIG_SCHEMA_VERSION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ThemePreference {
    Dark,
    Light,
    System,
}

impl Default for ThemePreference {
    fn default() -> Self {
        Self::Dark
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProcessViewMode {
    Flat,
    Tree,
}

impl Default for ProcessViewMode {
    fn default() -> Self {
        Self::Flat
    }
}

fn default_refresh_interval_ms() -> u64 {
    1500
}

fn default_confirm_before_kill() -> bool {
    true
}

fn default_profile_poll_interval_ms() -> u64 {
    5000
}

fn default_schema_version() -> u32 {
    CURRENT_CONFIG_SCHEMA_VERSION
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettings {
    #[serde(default = "default_refresh_interval_ms")]
    pub refresh_interval_ms: u64,
    pub theme: ThemePreference,
    pub default_process_view: ProcessViewMode,
    #[serde(default = "default_confirm_before_kill")]
    pub confirm_before_kill: bool,
    #[serde(default = "default_profile_poll_interval_ms")]
    pub profile_poll_interval_ms: u64,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            refresh_interval_ms: default_refresh_interval_ms(),
            theme: ThemePreference::default(),
            default_process_view: ProcessViewMode::default(),
            confirm_before_kill: default_confirm_before_kill(),
            profile_poll_interval_ms: default_profile_poll_interval_ms(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppConfig {
    #[serde(default = "default_schema_version")]
    pub schema_version: u32,
    pub settings: AppSettings,
    pub performance_profiles: Vec<PerformanceProfile>,
    pub cleanup_rules: Vec<CleanupRule>,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            schema_version: CURRENT_CONFIG_SCHEMA_VERSION,
            settings: AppSettings::default(),
            performance_profiles: Vec::new(),
            cleanup_rules: Vec::new(),
        }
    }
}

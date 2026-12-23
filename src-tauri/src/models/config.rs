use serde::{Deserialize, Serialize};

use super::{AlertRule, CleanupRule, PerformanceProfile};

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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UiDensity {
    Compact,
    Comfortable,
    Spacious,
}

impl Default for UiDensity {
    fn default() -> Self {
        Self::Comfortable
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CornerRadiusStyle {
    Sharp,
    Rounded,
    Pill,
}

impl Default for CornerRadiusStyle {
    fn default() -> Self {
        Self::Rounded
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SidebarMode {
    Expanded,
    Compact,
}

impl Default for SidebarMode {
    fn default() -> Self {
        Self::Expanded
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SidebarPosition {
    Left,
    Right,
}

impl Default for SidebarPosition {
    fn default() -> Self {
        Self::Left
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChartStyle {
    Area,
    Line,
    Step,
}

impl Default for ChartStyle {
    fn default() -> Self {
        Self::Area
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum OverviewColumns {
    Auto,
    One,
    Two,
    Three,
}

impl Default for OverviewColumns {
    fn default() -> Self {
        Self::Auto
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UnitSystem {
    Binary,
    Iec,
    Decimal,
}

impl Default for UnitSystem {
    fn default() -> Self {
        Self::Binary
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum StartupTab {
    Overview,
    Processes,
    Ports,
    Startup,
    Services,
    Tasks,
    Alerts,
    Disk,
    Profiles,
}

impl Default for StartupTab {
    fn default() -> Self {
        Self::Overview
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CustomColors {
    pub accent_primary: Option<String>,
    pub bg_app: Option<String>,
    pub bg_sidebar: Option<String>,
    pub bg_surface: Option<String>,
    pub bg_elevated: Option<String>,
    pub accent_cpu: Option<String>,
    pub accent_mem: Option<String>,
    pub accent_disk: Option<String>,
    pub accent_net: Option<String>,
    pub accent_gpu: Option<String>,
    pub accent_danger: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct OverviewWidgets {
    #[serde(default = "default_true")]
    pub show_per_core_bars: bool,
    #[serde(default = "default_true")]
    pub show_disk_card: bool,
    #[serde(default = "default_true")]
    pub show_network_card: bool,
    #[serde(default = "default_true")]
    pub show_gpu_section: bool,
    #[serde(default = "default_true")]
    pub show_top_consumers: bool,
}

impl Default for OverviewWidgets {
    fn default() -> Self {
        Self {
            show_per_core_bars: true,
            show_disk_card: true,
            show_network_card: true,
            show_gpu_section: true,
            show_top_consumers: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ProcessColumnVisibility {
    #[serde(default = "default_true")]
    pub status: bool,
    #[serde(default = "default_true")]
    pub disk: bool,
    #[serde(default = "default_true")]
    pub gpu: bool,
    #[serde(default = "default_true")]
    pub priority: bool,
    #[serde(default)]
    pub user: bool,
}

impl Default for ProcessColumnVisibility {
    fn default() -> Self {
        Self {
            status: true,
            disk: true,
            gpu: true,
            priority: true,
            user: false,
        }
    }
}

fn default_refresh_interval_ms() -> u64 {
    1500
}

fn default_ports_refresh_interval_ms() -> u64 {
    3000
}

fn default_confirm_before_kill() -> bool {
    true
}

fn default_profile_poll_interval_ms() -> u64 {
    5000
}

fn default_theme_preset() -> String {
    "slate".to_string()
}

fn default_font_scale() -> u16 {
    100
}

fn default_chart_history_points() -> u16 {
    60
}

fn default_hud_opacity() -> u8 {
    94
}

fn default_hotkey_show_main() -> String {
    "Ctrl+Alt+M".to_string()
}

fn default_hotkey_toggle_hud() -> String {
    "Ctrl+Alt+H".to_string()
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
    #[serde(default = "default_theme_preset")]
    pub theme_preset: String,
    #[serde(default)]
    pub custom_colors: CustomColors,
    #[serde(default)]
    pub ui_density: UiDensity,
    #[serde(default = "default_font_scale")]
    pub font_scale: u16,
    #[serde(default)]
    pub corner_radius: CornerRadiusStyle,
    #[serde(default)]
    pub sidebar_mode: SidebarMode,
    #[serde(default)]
    pub sidebar_position: SidebarPosition,
    #[serde(default = "default_true")]
    pub show_sidebar_gauges: bool,
    #[serde(default)]
    pub default_tab: StartupTab,
    #[serde(default)]
    pub chart_style: ChartStyle,
    #[serde(default = "default_true")]
    pub show_chart_grid: bool,
    #[serde(default = "default_chart_history_points")]
    pub chart_history_points: u16,
    #[serde(default)]
    pub overview_columns: OverviewColumns,
    #[serde(default)]
    pub overview_widgets: OverviewWidgets,
    #[serde(default)]
    pub process_columns: ProcessColumnVisibility,
    #[serde(default)]
    pub unit_system: UnitSystem,
    #[serde(default = "default_true")]
    pub use_24_hour_time: bool,
    #[serde(default = "default_ports_refresh_interval_ms")]
    pub ports_refresh_interval_ms: u64,
    #[serde(default = "default_true")]
    pub minimize_to_tray: bool,
    #[serde(default = "default_true")]
    pub show_tray_tooltip_metrics: bool,
    #[serde(default = "default_true")]
    pub hud_always_on_top: bool,
    #[serde(default = "default_hud_opacity")]
    pub hud_opacity: u8,
    #[serde(default = "default_true")]
    pub hud_show_gpu: bool,
    #[serde(default = "default_true")]
    pub hud_show_net: bool,
    #[serde(default)]
    pub hud_show_disk: bool,
    #[serde(default)]
    pub launch_at_login: bool,
    #[serde(default)]
    pub start_minimized_to_tray: bool,
    #[serde(default = "default_true")]
    pub global_hotkeys_enabled: bool,
    #[serde(default = "default_hotkey_show_main")]
    pub hotkey_show_main: String,
    #[serde(default = "default_hotkey_toggle_hud")]
    pub hotkey_toggle_hud: String,
    #[serde(default = "default_true")]
    pub check_updates_on_startup: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            refresh_interval_ms: default_refresh_interval_ms(),
            theme: ThemePreference::default(),
            default_process_view: ProcessViewMode::default(),
            confirm_before_kill: default_confirm_before_kill(),
            profile_poll_interval_ms: default_profile_poll_interval_ms(),
            theme_preset: default_theme_preset(),
            custom_colors: CustomColors::default(),
            ui_density: UiDensity::default(),
            font_scale: default_font_scale(),
            corner_radius: CornerRadiusStyle::default(),
            sidebar_mode: SidebarMode::default(),
            sidebar_position: SidebarPosition::default(),
            show_sidebar_gauges: true,
            default_tab: StartupTab::default(),
            chart_style: ChartStyle::default(),
            show_chart_grid: true,
            chart_history_points: default_chart_history_points(),
            overview_columns: OverviewColumns::default(),
            overview_widgets: OverviewWidgets::default(),
            process_columns: ProcessColumnVisibility::default(),
            unit_system: UnitSystem::default(),
            use_24_hour_time: true,
            ports_refresh_interval_ms: default_ports_refresh_interval_ms(),
            minimize_to_tray: true,
            show_tray_tooltip_metrics: true,
            hud_always_on_top: true,
            hud_opacity: default_hud_opacity(),
            hud_show_gpu: true,
            hud_show_net: true,
            hud_show_disk: false,
            launch_at_login: false,
            start_minimized_to_tray: false,
            global_hotkeys_enabled: true,
            hotkey_show_main: default_hotkey_show_main(),
            hotkey_toggle_hud: default_hotkey_toggle_hud(),
            check_updates_on_startup: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FocusModeConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub manual_active: bool,
    pub target_power_plan_guid: Option<String>,
    #[serde(default = "default_true")]
    pub pause_alerts_during_focus: bool,
    #[serde(default)]
    pub trigger_processes: Vec<String>,
}

impl Default for FocusModeConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            manual_active: false,
            target_power_plan_guid: None,
            pause_alerts_during_focus: true,
            trigger_processes: Vec::new(),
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
    #[serde(default)]
    pub alert_rules: Vec<AlertRule>,
    #[serde(default)]
    pub focus_mode: FocusModeConfig,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            schema_version: CURRENT_CONFIG_SCHEMA_VERSION,
            settings: AppSettings::default(),
            performance_profiles: Vec::new(),
            cleanup_rules: Vec::new(),
            alert_rules: Vec::new(),
            focus_mode: FocusModeConfig::default(),
        }
    }
}

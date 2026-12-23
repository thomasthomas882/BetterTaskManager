use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::RwLock;

use chrono::Utc;
use directories::ProjectDirs;
use regex::RegexBuilder;
use uuid::Uuid;

use crate::error::AppError;
use crate::models::{
    AlertMetric, AlertRule, AppConfig, AppSettings, CleanupRule, FocusModeConfig, MatchMode,
    PerformanceProfile,
};

const QUALIFIER: &str = "com";
const ORGANIZATION: &str = "BetterTaskManager";
const APPLICATION: &str = "BetterTaskManager";
const CONFIG_FILENAME: &str = "config.json";

/// Thread-safe JSON configuration store persisted in the OS app data directory.
pub struct ConfigStore {
    path: PathBuf,
    config: RwLock<AppConfig>,
}

impl ConfigStore {
    /// Resolves the OS-appropriate config path and loads or initializes `config.json`.
    pub fn new() -> Result<Self, AppError> {
        let path = resolve_default_config_path();
        Self::with_path(path)
    }

    /// Creates a `ConfigStore` backed by an explicit path (useful for tests).
    pub fn with_path(path: PathBuf) -> Result<Self, AppError> {
        let config = load_or_default(&path)?;
        Ok(Self {
            path,
            config: RwLock::new(config),
        })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    pub fn get_config(&self) -> Result<AppConfig, AppError> {
        let guard = self.config.read().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        Ok(guard.clone())
    }

    pub fn update_settings(&self, mut settings: AppSettings) -> Result<AppConfig, AppError> {
        settings.refresh_interval_ms = settings.refresh_interval_ms.clamp(500, 30_000);
        settings.profile_poll_interval_ms = settings.profile_poll_interval_ms.clamp(1_000, 60_000);
        settings.ports_refresh_interval_ms = settings.ports_refresh_interval_ms.clamp(1_000, 30_000);
        settings.font_scale = settings.font_scale.clamp(85, 125);
        settings.chart_history_points = settings.chart_history_points.clamp(20, 300);
        settings.hud_opacity = settings.hud_opacity.clamp(60, 100);

        if settings.theme_preset.trim().is_empty() {
            settings.theme_preset = "slate".to_string();
        } else {
            settings.theme_preset = settings.theme_preset.trim().to_ascii_lowercase();
        }

        settings.hotkey_show_main = if settings.hotkey_show_main.trim().is_empty() {
            "Ctrl+Alt+M".to_string()
        } else {
            settings.hotkey_show_main.trim().to_string()
        };
        settings.hotkey_toggle_hud = if settings.hotkey_toggle_hud.trim().is_empty() {
            "Ctrl+Alt+H".to_string()
        } else {
            settings.hotkey_toggle_hud.trim().to_string()
        };

        sanitize_hex_color(&mut settings.custom_colors.accent_primary);
        sanitize_hex_color(&mut settings.custom_colors.bg_app);
        sanitize_hex_color(&mut settings.custom_colors.bg_sidebar);
        sanitize_hex_color(&mut settings.custom_colors.bg_surface);
        sanitize_hex_color(&mut settings.custom_colors.bg_elevated);
        sanitize_hex_color(&mut settings.custom_colors.accent_cpu);
        sanitize_hex_color(&mut settings.custom_colors.accent_mem);
        sanitize_hex_color(&mut settings.custom_colors.accent_disk);
        sanitize_hex_color(&mut settings.custom_colors.accent_net);
        sanitize_hex_color(&mut settings.custom_colors.accent_gpu);
        sanitize_hex_color(&mut settings.custom_colors.accent_danger);

        let mut guard = self.config.write().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        guard.settings = settings;
        save_atomic(&self.path, &guard)?;
        Ok(guard.clone())
    }

    pub fn reset_to_defaults(&self) -> Result<AppConfig, AppError> {
        let mut guard = self.config.write().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        *guard = AppConfig::default();
        save_atomic(&self.path, &guard)?;
        Ok(guard.clone())
    }

    // -----------------------------------------------------------------------
    // Cleanup Rule CRUD
    // -----------------------------------------------------------------------

    pub fn get_cleanup_rules(&self) -> Result<Vec<CleanupRule>, AppError> {
        let guard = self.config.read().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        Ok(guard.cleanup_rules.clone())
    }

    pub fn get_cleanup_rule(&self, id: &str) -> Result<CleanupRule, AppError> {
        let guard = self.config.read().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        guard
            .cleanup_rules
            .iter()
            .find(|r| r.id == id)
            .cloned()
            .ok_or_else(|| AppError::InvalidInput {
                message: format!("Cleanup rule '{id}' was not found."),
            })
    }

    pub fn upsert_cleanup_rule(&self, mut rule: CleanupRule) -> Result<CleanupRule, AppError> {
        rule.name = rule.name.trim().to_string();
        if rule.name.is_empty() {
            return Err(AppError::InvalidInput {
                message: "Cleanup rule name cannot be empty.".to_string(),
            });
        }
        rule.target_path = rule.target_path.trim().to_string();
        if rule.target_path.is_empty() {
            return Err(AppError::InvalidInput {
                message: "Target directory path cannot be empty.".to_string(),
            });
        }

        // Normalize extensions (lowercase, trim whitespace and leading dots, deduplicate)
        let mut normalized_exts: Vec<String> = Vec::new();
        for raw in &rule.extensions {
            let clean = raw.trim().trim_start_matches('.').to_ascii_lowercase();
            if !clean.is_empty() && !normalized_exts.contains(&clean) {
                normalized_exts.push(clean);
            }
        }
        rule.extensions = normalized_exts;

        let now = Utc::now().timestamp_millis();
        let mut guard = self.config.write().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;

        if rule.id.trim().is_empty() {
            rule.id = Uuid::new_v4().to_string();
            rule.created_at = now;
            rule.updated_at = now;
            guard.cleanup_rules.push(rule.clone());
        } else if let Some(existing) = guard.cleanup_rules.iter_mut().find(|r| r.id == rule.id) {
            rule.created_at = existing.created_at;
            rule.updated_at = now;
            *existing = rule.clone();
        } else {
            rule.created_at = if rule.created_at > 0 { rule.created_at } else { now };
            rule.updated_at = now;
            guard.cleanup_rules.push(rule.clone());
        }

        save_atomic(&self.path, &guard)?;
        Ok(rule)
    }

    pub fn toggle_cleanup_rule(&self, id: &str, enabled: bool) -> Result<CleanupRule, AppError> {
        let mut guard = self.config.write().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        let now = Utc::now().timestamp_millis();
        let rule = guard
            .cleanup_rules
            .iter_mut()
            .find(|r| r.id == id)
            .ok_or_else(|| AppError::InvalidInput {
                message: format!("Cleanup rule '{id}' was not found."),
            })?;
        rule.enabled = enabled;
        rule.updated_at = now;
        let cloned = rule.clone();
        save_atomic(&self.path, &guard)?;
        Ok(cloned)
    }

    pub fn delete_cleanup_rule(&self, id: &str) -> Result<bool, AppError> {
        let mut guard = self.config.write().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        let prev_len = guard.cleanup_rules.len();
        guard.cleanup_rules.retain(|r| r.id != id);
        let removed = guard.cleanup_rules.len() < prev_len;
        if removed {
            save_atomic(&self.path, &guard)?;
        }
        Ok(removed)
    }

    // -----------------------------------------------------------------------
    // Performance Profile CRUD
    // -----------------------------------------------------------------------

    pub fn get_performance_profiles(&self) -> Result<Vec<PerformanceProfile>, AppError> {
        let guard = self.config.read().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        Ok(guard.performance_profiles.clone())
    }

    pub fn upsert_performance_profile(
        &self,
        mut profile: PerformanceProfile,
    ) -> Result<PerformanceProfile, AppError> {
        profile.name = profile.name.trim().to_string();
        if profile.name.is_empty() {
            return Err(AppError::InvalidInput {
                message: "Performance profile name cannot be empty.".to_string(),
            });
        }
        profile.pattern = profile.pattern.trim().to_string();
        if profile.pattern.is_empty() {
            return Err(AppError::InvalidInput {
                message: "Process match pattern cannot be empty.".to_string(),
            });
        }

        if matches!(profile.match_mode, MatchMode::Regex) {
            RegexBuilder::new(&profile.pattern)
                .case_insensitive(!profile.case_sensitive)
                .build()
                .map_err(|err| AppError::InvalidInput {
                    message: format!("Invalid regular expression '{}': {err}", profile.pattern),
                })?;
        }

        if let Some(prio) = profile.priority {
            if !prio.is_user_settable() {
                return Err(AppError::InvalidInput {
                    message: "Realtime priority is blocked to prevent system input starvation."
                        .to_string(),
                });
            }
        }

        if profile.affinity_mask == Some(0) {
            return Err(AppError::InvalidInput {
                message: "CPU affinity mask must include at least one core.".to_string(),
            });
        }

        if profile.priority.is_none() && profile.affinity_mask.is_none() {
            return Err(AppError::InvalidInput {
                message: "Select a target priority and/or CPU core affinity mask for the profile."
                    .to_string(),
            });
        }

        let now = Utc::now().timestamp_millis();
        let mut guard = self.config.write().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;

        if profile.id.trim().is_empty() {
            profile.id = Uuid::new_v4().to_string();
            profile.created_at = now;
            profile.updated_at = now;
            guard.performance_profiles.push(profile.clone());
        } else if let Some(existing) = guard
            .performance_profiles
            .iter_mut()
            .find(|p| p.id == profile.id)
        {
            profile.created_at = existing.created_at;
            profile.updated_at = now;
            *existing = profile.clone();
        } else {
            profile.created_at = if profile.created_at > 0 {
                profile.created_at
            } else {
                now
            };
            profile.updated_at = now;
            guard.performance_profiles.push(profile.clone());
        }

        save_atomic(&self.path, &guard)?;
        Ok(profile)
    }

    pub fn toggle_performance_profile(
        &self,
        id: &str,
        enabled: bool,
    ) -> Result<PerformanceProfile, AppError> {
        let mut guard = self.config.write().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        let now = Utc::now().timestamp_millis();
        let profile = guard
            .performance_profiles
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or_else(|| AppError::InvalidInput {
                message: format!("Performance profile '{id}' was not found."),
            })?;
        profile.enabled = enabled;
        profile.updated_at = now;
        let cloned = profile.clone();
        save_atomic(&self.path, &guard)?;
        Ok(cloned)
    }

    pub fn delete_performance_profile(&self, id: &str) -> Result<bool, AppError> {
        let mut guard = self.config.write().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        let prev_len = guard.performance_profiles.len();
        guard.performance_profiles.retain(|p| p.id != id);
        let removed = guard.performance_profiles.len() < prev_len;
        if removed {
            save_atomic(&self.path, &guard)?;
        }
        Ok(removed)
    }

    // -----------------------------------------------------------------------
    // Alert Rule CRUD
    // -----------------------------------------------------------------------

    pub fn get_alert_rules(&self) -> Result<Vec<AlertRule>, AppError> {
        let guard = self.config.read().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        Ok(guard.alert_rules.clone())
    }

    pub fn get_alert_rule(&self, id: &str) -> Result<AlertRule, AppError> {
        let guard = self.config.read().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        guard
            .alert_rules
            .iter()
            .find(|r| r.id == id)
            .cloned()
            .ok_or_else(|| AppError::InvalidInput {
                message: format!("Alert rule '{id}' was not found."),
            })
    }

    pub fn upsert_alert_rule(&self, mut rule: AlertRule) -> Result<AlertRule, AppError> {
        rule.name = rule.name.trim().to_string();
        if rule.name.is_empty() {
            return Err(AppError::InvalidInput {
                message: "Alert rule name cannot be empty.".to_string(),
            });
        }
        if !rule.threshold.is_finite() || rule.threshold <= 0.0 {
            return Err(AppError::InvalidInput {
                message: "Alert threshold must be a positive finite number.".to_string(),
            });
        }
        if matches!(rule.metric, AlertMetric::GpuTempC)
            && !(1.0..=120.0).contains(&rule.threshold)
        {
            return Err(AppError::InvalidInput {
                message: "GPU temperature alert threshold must be between 1°C and 120°C."
                    .to_string(),
            });
        }
        rule.duration_secs = rule.duration_secs.clamp(0, 3_600);
        rule.cooldown_secs = rule.cooldown_secs.clamp(5, 86_400);
        rule.target_filter = rule
            .target_filter
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());

        let now = Utc::now().timestamp_millis();
        let mut guard = self.config.write().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;

        if rule.id.trim().is_empty() {
            rule.id = Uuid::new_v4().to_string();
            rule.created_at = now;
            rule.updated_at = now;
            guard.alert_rules.push(rule.clone());
        } else if let Some(existing) = guard.alert_rules.iter_mut().find(|r| r.id == rule.id) {
            rule.created_at = existing.created_at;
            rule.updated_at = now;
            *existing = rule.clone();
        } else {
            rule.created_at = if rule.created_at > 0 {
                rule.created_at
            } else {
                now
            };
            rule.updated_at = now;
            guard.alert_rules.push(rule.clone());
        }

        save_atomic(&self.path, &guard)?;
        Ok(rule)
    }

    pub fn toggle_alert_rule(&self, id: &str, enabled: bool) -> Result<AlertRule, AppError> {
        let mut guard = self.config.write().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        let now = Utc::now().timestamp_millis();
        let rule = guard
            .alert_rules
            .iter_mut()
            .find(|r| r.id == id)
            .ok_or_else(|| AppError::InvalidInput {
                message: format!("Alert rule '{id}' was not found."),
            })?;
        rule.enabled = enabled;
        rule.updated_at = now;
        let cloned = rule.clone();
        save_atomic(&self.path, &guard)?;
        Ok(cloned)
    }

    pub fn delete_alert_rule(&self, id: &str) -> Result<bool, AppError> {
        let mut guard = self.config.write().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        let prev_len = guard.alert_rules.len();
        guard.alert_rules.retain(|r| r.id != id);
        let removed = guard.alert_rules.len() < prev_len;
        if removed {
            save_atomic(&self.path, &guard)?;
        }
        Ok(removed)
    }

    // -----------------------------------------------------------------------
    // Focus Mode Config
    // -----------------------------------------------------------------------

    pub fn get_focus_mode_config(&self) -> Result<FocusModeConfig, AppError> {
        let guard = self.config.read().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        Ok(guard.focus_mode.clone())
    }

    pub fn update_focus_mode_config(
        &self,
        mut focus: FocusModeConfig,
    ) -> Result<FocusModeConfig, AppError> {
        focus.target_power_plan_guid = focus
            .target_power_plan_guid
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string());

        let mut seen = std::collections::HashSet::new();
        let mut cleaned: Vec<String> = Vec::new();
        for raw in &focus.trigger_processes {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            let key = trimmed.to_ascii_lowercase();
            if seen.insert(key) {
                cleaned.push(trimmed.to_string());
            }
        }
        focus.trigger_processes = cleaned;

        let mut guard = self.config.write().map_err(|_| AppError::StorageError {
            message: "Configuration lock was poisoned.".to_string(),
        })?;
        guard.focus_mode = focus.clone();
        save_atomic(&self.path, &guard)?;
        Ok(focus)
    }
}

pub fn resolve_default_config_path() -> PathBuf {
    if let Some(proj_dirs) = ProjectDirs::from(QUALIFIER, ORGANIZATION, APPLICATION) {
        return proj_dirs.data_dir().join(CONFIG_FILENAME);
    }

    std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("better-task-manager-data")
        .join(CONFIG_FILENAME)
}

fn load_or_default(path: &Path) -> Result<AppConfig, AppError> {
    if !path.exists() {
        let default_cfg = AppConfig::default();
        save_atomic(path, &default_cfg)?;
        return Ok(default_cfg);
    }

    let raw = fs::read_to_string(path).map_err(|err| AppError::StorageError {
        message: format!("Failed to read config file {}: {err}", path.display()),
    })?;

    match serde_json::from_str::<AppConfig>(&raw) {
        Ok(cfg) => Ok(cfg),
        Err(_) => {
            // Preserve corrupted config as a timestamped backup before resetting to defaults.
            let timestamp = Utc::now().format("%Y%m%d%H%M%S");
            let backup_name = format!("config.corrupt.{timestamp}.json");
            let backup_path = path
                .parent()
                .map(|p| p.join(&backup_name))
                .unwrap_or_else(|| PathBuf::from(&backup_name));
            let _ = fs::rename(path, &backup_path);

            let default_cfg = AppConfig::default();
            save_atomic(path, &default_cfg)?;
            Ok(default_cfg)
        }
    }
}

fn save_atomic(path: &Path, config: &AppConfig) -> Result<(), AppError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| AppError::StorageError {
            message: format!(
                "Failed to create config directory {}: {err}",
                parent.display()
            ),
        })?;
    }

    let serialized = serde_json::to_string_pretty(config).map_err(|err| AppError::StorageError {
        message: format!("Failed to serialize configuration: {err}"),
    })?;

    let tmp_path = path.with_extension("json.tmp");
    {
        let mut file = fs::File::create(&tmp_path).map_err(|err| AppError::StorageError {
            message: format!(
                "Failed to create temporary config file {}: {err}",
                tmp_path.display()
            ),
        })?;
        file.write_all(serialized.as_bytes())
            .map_err(|err| AppError::StorageError {
                message: format!(
                    "Failed to write temporary config file {}: {err}",
                    tmp_path.display()
                ),
            })?;
        file.sync_all().map_err(|err| AppError::StorageError {
            message: format!(
                "Failed to sync temporary config file {}: {err}",
                tmp_path.display()
            ),
        })?;
    }

    if let Err(rename_err) = fs::rename(&tmp_path, path) {
        // On older Windows volumes or locked targets, remove destination and retry rename.
        if path.exists() {
            let _ = fs::remove_file(path);
            if let Err(retry_err) = fs::rename(&tmp_path, path) {
                let _ = fs::remove_file(&tmp_path);
                return Err(AppError::StorageError {
                    message: format!(
                        "Failed to replace config file {} after retry: {retry_err}",
                        path.display()
                    ),
                });
            }
        } else {
            let _ = fs::remove_file(&tmp_path);
            return Err(AppError::StorageError {
                message: format!(
                    "Failed to rename config file {}: {rename_err}",
                    path.display()
                ),
            });
        }
    }

    Ok(())
}

fn sanitize_hex_color(slot: &mut Option<String>) {
    let valid = slot.as_deref().and_then(|raw| {
        let trimmed = raw.trim();
        let hex = trimmed.strip_prefix('#')?;
        if hex.len() == 6 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
            Some(format!("#{}", hex.to_ascii_lowercase()))
        } else {
            None
        }
    });
    *slot = valid;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{
        ChartStyle, CornerRadiusStyle, OverviewColumns, ProcessPriority, ProcessViewMode,
        SidebarMode, SidebarPosition, StartupTab, ThemePreference, UiDensity, UnitSystem,
    };

    fn temp_config_path(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "btm_storage_test_{}_{}",
            name,
            uuid::Uuid::new_v4()
        ));
        dir.join("config.json")
    }

    #[test]
    fn creates_default_config_and_roundtrips_settings() {
        let path = temp_config_path("roundtrip");
        let store = ConfigStore::with_path(path.clone()).expect("init store");

        assert!(path.exists(), "default config.json should be created");
        let initial = store.get_config().expect("get initial");
        assert_eq!(initial.settings.refresh_interval_ms, 1500);
        assert_eq!(initial.settings.theme, ThemePreference::Dark);
        assert_eq!(initial.settings.theme_preset, "slate");
        assert_eq!(initial.settings.font_scale, 100);

        let mut updated = AppSettings {
            refresh_interval_ms: 1000,
            theme: ThemePreference::Light,
            default_process_view: ProcessViewMode::Tree,
            confirm_before_kill: false,
            profile_poll_interval_ms: 3000,
            theme_preset: "gruvbox".to_string(),
            ui_density: UiDensity::Compact,
            font_scale: 110,
            corner_radius: CornerRadiusStyle::Pill,
            sidebar_mode: SidebarMode::Compact,
            sidebar_position: SidebarPosition::Right,
            show_sidebar_gauges: false,
            default_tab: StartupTab::Ports,
            chart_style: ChartStyle::Step,
            show_chart_grid: false,
            chart_history_points: 120,
            overview_columns: OverviewColumns::Three,
            unit_system: UnitSystem::Iec,
            use_24_hour_time: false,
            ports_refresh_interval_ms: 2000,
            ..AppSettings::default()
        };
        updated.custom_colors.accent_primary = Some("#FABD2F".to_string());
        updated.overview_widgets.show_top_consumers = false;
        updated.process_columns.user = true;

        let saved = store
            .update_settings(updated.clone())
            .expect("update settings");
        assert_eq!(
            saved.settings.custom_colors.accent_primary.as_deref(),
            Some("#fabd2f")
        );

        let reloaded = ConfigStore::with_path(path.clone()).expect("reload store");
        let loaded = reloaded.get_config().expect("get reloaded").settings;
        assert_eq!(loaded.theme_preset, "gruvbox");
        assert_eq!(loaded.ui_density, UiDensity::Compact);
        assert_eq!(loaded.sidebar_position, SidebarPosition::Right);
        assert_eq!(loaded.unit_system, UnitSystem::Iec);
        assert!(!loaded.overview_widgets.show_top_consumers);
        assert!(loaded.process_columns.user);

        let reset = reloaded.reset_to_defaults().expect("reset defaults");
        assert_eq!(reset.settings, AppSettings::default());

        if let Some(parent) = path.parent() {
            let _ = fs::remove_dir_all(parent);
        }
    }

    #[test]
    fn legacy_v01_config_deserializes_with_defaults_and_sanitizes_invalid_values() {
        let path = temp_config_path("legacy_v01");
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("create parent");
        }
        let legacy_json = r#"{
            "schemaVersion": 1,
            "settings": {
                "refreshIntervalMs": 2000,
                "theme": "dark",
                "defaultProcessView": "flat",
                "confirmBeforeKill": true,
                "profilePollIntervalMs": 5000
            },
            "performanceProfiles": [],
            "cleanupRules": []
        }"#;
        fs::write(&path, legacy_json).expect("write legacy config");

        let store = ConfigStore::with_path(path.clone()).expect("load legacy");
        let cfg = store.get_config().expect("get config");
        assert_eq!(cfg.settings.refresh_interval_ms, 2000);
        assert_eq!(cfg.settings.theme_preset, "slate");
        assert_eq!(cfg.settings.font_scale, 100);
        assert_eq!(cfg.settings.chart_history_points, 60);
        assert_eq!(cfg.settings.ports_refresh_interval_ms, 3000);
        assert!(cfg.settings.overview_widgets.show_gpu_section);

        let mut bad = cfg.settings.clone();
        bad.font_scale = 999;
        bad.chart_history_points = 5;
        bad.ports_refresh_interval_ms = 50;
        bad.theme_preset = "   ".to_string();
        bad.custom_colors.accent_primary = Some("not-a-color".to_string());
        bad.custom_colors.bg_app = Some("#112233".to_string());

        let sanitized = store.update_settings(bad).expect("sanitize settings").settings;
        assert_eq!(sanitized.font_scale, 125);
        assert_eq!(sanitized.chart_history_points, 20);
        assert_eq!(sanitized.ports_refresh_interval_ms, 1000);
        assert_eq!(sanitized.theme_preset, "slate");
        assert_eq!(sanitized.custom_colors.accent_primary, None);
        assert_eq!(sanitized.custom_colors.bg_app.as_deref(), Some("#112233"));

        if let Some(parent) = path.parent() {
            let _ = fs::remove_dir_all(parent);
        }
    }

    #[test]
    fn backs_up_corrupted_json_and_recovers_defaults() {
        let path = temp_config_path("corrupt");
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("create parent");
        }
        fs::write(&path, "{ invalid json :::").expect("write broken json");

        let store = ConfigStore::with_path(path.clone()).expect("recover store");
        let cfg = store.get_config().expect("get default");
        assert_eq!(cfg.settings, AppSettings::default());

        let parent = path.parent().expect("parent");
        let backups: Vec<_> = fs::read_dir(parent)
            .expect("read dir")
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().starts_with("config.corrupt."))
            .collect();
        assert_eq!(backups.len(), 1, "corrupted config backup should exist");

        let _ = fs::remove_dir_all(parent);
    }

    #[test]
    fn persists_cleanup_rules_and_validates_performance_profiles() {
        let path = temp_config_path("rules_profiles");
        let store = ConfigStore::with_path(path.clone()).expect("init store");

        let saved_rule = store
            .upsert_cleanup_rule(CleanupRule {
                id: String::new(),
                name: "Temp Logs".to_string(),
                enabled: true,
                target_path: "/tmp/logs".to_string(),
                recursive: true,
                extensions: vec![".LOG".to_string(), "tmp ".to_string(), "log".to_string()],
                min_age_days: Some(7),
                min_size_bytes: Some(1024),
                use_trash: true,
                skip_locked: true,
                created_at: 0,
                updated_at: 0,
            })
            .expect("save rule");
        assert!(!saved_rule.id.is_empty());
        assert_eq!(saved_rule.extensions, vec!["log", "tmp"]);

        let toggled = store
            .toggle_cleanup_rule(&saved_rule.id, false)
            .expect("toggle rule");
        assert!(!toggled.enabled);

        // Invalid regex must be rejected
        let bad_profile = store.upsert_performance_profile(PerformanceProfile {
            id: String::new(),
            name: "Bad Regex".to_string(),
            enabled: true,
            pattern: "[unclosed".to_string(),
            match_mode: MatchMode::Regex,
            case_sensitive: false,
            priority: Some(ProcessPriority::High),
            affinity_mask: None,
            notes: None,
            created_at: 0,
            updated_at: 0,
        });
        assert!(bad_profile.is_err());

        // Realtime priority must be rejected
        let realtime_profile = store.upsert_performance_profile(PerformanceProfile {
            id: String::new(),
            name: "Realtime".to_string(),
            enabled: true,
            pattern: "game.exe".to_string(),
            match_mode: MatchMode::Exact,
            case_sensitive: false,
            priority: Some(ProcessPriority::Realtime),
            affinity_mask: None,
            notes: None,
            created_at: 0,
            updated_at: 0,
        });
        assert!(realtime_profile.is_err());

        let saved_profile = store
            .upsert_performance_profile(PerformanceProfile {
                id: String::new(),
                name: "Rust Analyzer Boost".to_string(),
                enabled: true,
                pattern: "rust-analyzer".to_string(),
                match_mode: MatchMode::Substring,
                case_sensitive: false,
                priority: Some(ProcessPriority::AboveNormal),
                affinity_mask: Some(0x0f),
                notes: Some("Keep responsive".to_string()),
                created_at: 0,
                updated_at: 0,
            })
            .expect("save profile");

        let reloaded = ConfigStore::with_path(path.clone()).expect("reload");
        assert_eq!(reloaded.get_cleanup_rules().unwrap().len(), 1);
        assert_eq!(reloaded.get_performance_profiles().unwrap().len(), 1);
        assert!(reloaded.delete_cleanup_rule(&saved_rule.id).unwrap());
        assert!(reloaded
            .delete_performance_profile(&saved_profile.id)
            .unwrap());

        if let Some(parent) = path.parent() {
            let _ = fs::remove_dir_all(parent);
        }
    }

    #[test]
    fn v03_config_migrates_tray_hud_and_validates_alert_rules() {
        use crate::models::{AlertMetric, AlertSeverity};

        let path = temp_config_path("v03_migration_alerts");
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("create parent");
        }
        let v03_json = r#"{
            "schemaVersion": 1,
            "settings": {
                "refreshIntervalMs": 1500,
                "theme": "dark",
                "themePreset": "nord",
                "defaultProcessView": "flat",
                "confirmBeforeKill": true,
                "profilePollIntervalMs": 5000,
                "fontScale": 100
            },
            "performanceProfiles": [],
            "cleanupRules": []
        }"#;
        fs::write(&path, v03_json).expect("write v03 json");

        let store = ConfigStore::with_path(path.clone()).expect("load v03");
        let cfg = store.get_config().expect("get config");
        assert_eq!(cfg.settings.theme_preset, "nord");
        assert!(cfg.settings.minimize_to_tray);
        assert!(cfg.settings.show_tray_tooltip_metrics);
        assert!(cfg.settings.hud_always_on_top);
        assert_eq!(cfg.settings.hud_opacity, 94);
        assert!(cfg.settings.hud_show_gpu);
        assert!(cfg.settings.hud_show_net);
        assert!(!cfg.settings.hud_show_disk);
        assert!(cfg.alert_rules.is_empty());

        let mut bad_opacity = cfg.settings.clone();
        bad_opacity.hud_opacity = 12;
        let clamped = store
            .update_settings(bad_opacity)
            .expect("clamp opacity")
            .settings;
        assert_eq!(clamped.hud_opacity, 60);

        // Reject invalid alert rules
        assert!(store
            .upsert_alert_rule(AlertRule {
                name: "   ".to_string(),
                ..AlertRule::default()
            })
            .is_err());
        assert!(store
            .upsert_alert_rule(AlertRule {
                name: "Bad Threshold".to_string(),
                threshold: 0.0,
                ..AlertRule::default()
            })
            .is_err());
        assert!(store
            .upsert_alert_rule(AlertRule {
                name: "NaN Threshold".to_string(),
                threshold: f64::NAN,
                ..AlertRule::default()
            })
            .is_err());

        let saved = store
            .upsert_alert_rule(AlertRule {
                name: "High Memory".to_string(),
                enabled: true,
                metric: AlertMetric::MemoryPercent,
                threshold: 88.0,
                duration_secs: 9_999,
                cooldown_secs: 1,
                severity: AlertSeverity::Critical,
                target_filter: Some("   ".to_string()),
                send_desktop_notification: true,
                highlight_ui: true,
                ..AlertRule::default()
            })
            .expect("save alert rule");
        assert!(!saved.id.is_empty());
        assert_eq!(saved.duration_secs, 3_600);
        assert_eq!(saved.cooldown_secs, 5);
        assert_eq!(saved.target_filter, None);

        let toggled = store
            .toggle_alert_rule(&saved.id, false)
            .expect("toggle alert rule");
        assert!(!toggled.enabled);

        let reloaded = ConfigStore::with_path(path.clone()).expect("reload");
        assert_eq!(reloaded.get_alert_rules().unwrap().len(), 1);
        assert!(reloaded.delete_alert_rule(&saved.id).unwrap());
        assert!(reloaded.get_alert_rules().unwrap().is_empty());

        if let Some(parent) = path.parent() {
            let _ = fs::remove_dir_all(parent);
        }
    }

    #[test]
    fn v04_config_migrates_v05_settings_and_focus_mode() {
        let path = temp_config_path("v04_migration_v05");
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent).expect("create parent");
        }
        let v04_json = r#"{
            "schemaVersion": 1,
            "settings": {
                "refreshIntervalMs": 1500,
                "theme": "dark",
                "minimizeToTray": true,
                "hudOpacity": 92
            },
            "performanceProfiles": [],
            "cleanupRules": [],
            "alertRules": []
        }"#;
        fs::write(&path, v04_json).expect("write v04 json");

        let store = ConfigStore::with_path(path.clone()).expect("load v04");
        let cfg = store.get_config().expect("get config");
        assert!(!cfg.settings.launch_at_login);
        assert!(!cfg.settings.start_minimized_to_tray);
        assert!(cfg.settings.global_hotkeys_enabled);
        assert_eq!(cfg.settings.hotkey_show_main, "Ctrl+Alt+M");
        assert_eq!(cfg.settings.hotkey_toggle_hud, "Ctrl+Alt+H");
        assert!(cfg.settings.check_updates_on_startup);
        assert!(!cfg.focus_mode.enabled);
        assert!(!cfg.focus_mode.manual_active);
        assert!(cfg.focus_mode.pause_alerts_during_focus);
        assert!(cfg.focus_mode.trigger_processes.is_empty());

        let mut blank_hotkeys = cfg.settings.clone();
        blank_hotkeys.hotkey_show_main = "   ".to_string();
        blank_hotkeys.hotkey_toggle_hud = "".to_string();
        let saved_settings = store.update_settings(blank_hotkeys).unwrap().settings;
        assert_eq!(saved_settings.hotkey_show_main, "Ctrl+Alt+M");
        assert_eq!(saved_settings.hotkey_toggle_hud, "Ctrl+Alt+H");

        let saved_focus = store
            .update_focus_mode_config(FocusModeConfig {
                enabled: true,
                manual_active: false,
                target_power_plan_guid: Some("  8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c  ".to_string()),
                pause_alerts_during_focus: true,
                trigger_processes: vec![
                    "eldenring.exe".to_string(),
                    "ELDENRING.EXE".to_string(),
                    "   ".to_string(),
                    "cs2.exe".to_string(),
                ],
            })
            .expect("save focus mode");
        assert_eq!(
            saved_focus.target_power_plan_guid.as_deref(),
            Some("8c5e7fda-e8bf-4a96-9a85-a6e23a8c635c")
        );
        assert_eq!(
            saved_focus.trigger_processes,
            vec!["eldenring.exe".to_string(), "cs2.exe".to_string()]
        );

        assert!(store
            .upsert_alert_rule(AlertRule {
                name: "GPU Overheat Bad".to_string(),
                metric: AlertMetric::GpuTempC,
                threshold: 150.0,
                ..AlertRule::default()
            })
            .is_err());
        let temp_rule = store
            .upsert_alert_rule(AlertRule {
                name: "GPU Temp High".to_string(),
                metric: AlertMetric::GpuTempC,
                threshold: 82.0,
                ..AlertRule::default()
            })
            .expect("save gpu temp rule");
        assert_eq!(temp_rule.metric, AlertMetric::GpuTempC);

        let reloaded = ConfigStore::with_path(path.clone()).expect("reload");
        assert!(reloaded.get_focus_mode_config().unwrap().enabled);

        if let Some(parent) = path.parent() {
            let _ = fs::remove_dir_all(parent);
        }
    }
}

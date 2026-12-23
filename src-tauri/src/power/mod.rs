use std::sync::{Arc, Mutex};

use crate::error::AppError;
use crate::models::{FocusModeConfig, FocusModeStatus, PowerPlansSnapshot, ProcessSummary};
use crate::platform;
use crate::storage::ConfigStore;

#[derive(Default)]
struct FocusRuntimeState {
    active: bool,
    manual_active: bool,
    matched_process: Option<String>,
    previous_power_plan_guid: Option<String>,
    previous_power_plan_name: Option<String>,
}

/// Manages power plan switching and automated Game/Focus Mode transitions.
pub struct PowerFocusManager {
    config: Arc<ConfigStore>,
    state: Mutex<FocusRuntimeState>,
}

impl PowerFocusManager {
    pub fn new(config: Arc<ConfigStore>) -> Self {
        Self {
            config,
            state: Mutex::new(FocusRuntimeState::default()),
        }
    }

    pub fn should_suppress_alert_notifications(&self) -> bool {
        let suppress_setting = self
            .config
            .get_focus_mode_config()
            .map(|c| c.pause_alerts_during_focus)
            .unwrap_or(false);
        if !suppress_setting {
            return false;
        }
        self.state.lock().map(|s| s.active).unwrap_or(false)
    }

    pub fn status(&self) -> Result<PowerPlansSnapshot, AppError> {
        let mut snap = platform::list_power_plans()?;
        let cfg = self.config.get_focus_mode_config().unwrap_or_default();
        let st = self.state.lock().map_err(|_| AppError::OsError {
            message: "Focus mode state lock poisoned.".to_string(),
            code: None,
        })?;
        snap.focus_mode = FocusModeStatus {
            active: st.active,
            manual_active: st.manual_active || cfg.manual_active,
            matched_process: st.matched_process.clone(),
            active_power_plan_guid: snap.active_guid.clone(),
            previous_power_plan_guid: st.previous_power_plan_guid.clone(),
            previous_power_plan_name: st.previous_power_plan_name.clone(),
            suppressing_alert_notifications: st.active && cfg.pause_alerts_during_focus,
        };
        Ok(snap)
    }

    pub fn set_manual_active(&self, active: bool) -> Result<FocusModeStatus, AppError> {
        let mut cfg = self.config.get_focus_mode_config()?;
        cfg.manual_active = active;
        let saved = self.config.update_focus_mode_config(cfg)?;
        Ok(self.apply_transition(
            &saved,
            None,
            |guid| platform::set_active_power_plan(guid).map(|_| ()),
            || {
                let snap = platform::list_power_plans().ok()?;
                let active_guid = snap.active_guid?;
                let active_name = snap
                    .plans
                    .iter()
                    .find(|p| p.guid.eq_ignore_ascii_case(&active_guid))
                    .map(|p| p.name.clone());
                Some((active_guid, active_name))
            },
        ))
    }

    pub fn evaluate_processes(&self, processes: &[ProcessSummary]) -> FocusModeStatus {
        let cfg = self.config.get_focus_mode_config().unwrap_or_default();
        let matched = if cfg.enabled {
            find_matching_trigger(&cfg, processes)
        } else {
            None
        };

        self.apply_transition(
            &cfg,
            matched,
            |guid| platform::set_active_power_plan(guid).map(|_| ()),
            || {
                let snap = platform::list_power_plans().ok()?;
                let active_guid = snap.active_guid?;
                let active_name = snap
                    .plans
                    .iter()
                    .find(|p| p.guid.eq_ignore_ascii_case(&active_guid))
                    .map(|p| p.name.clone());
                Some((active_guid, active_name))
            },
        )
    }

    fn apply_transition<FSet, FGet>(
        &self,
        cfg: &FocusModeConfig,
        matched_process: Option<String>,
        set_plan: FSet,
        get_current_plan: FGet,
    ) -> FocusModeStatus
    where
        FSet: FnOnce(&str) -> Result<(), AppError>,
        FGet: FnOnce() -> Option<(String, Option<String>)>,
    {
        let should_be_active = cfg.manual_active || matched_process.is_some();
        let Ok(mut st) = self.state.lock() else {
            return FocusModeStatus {
                active: should_be_active,
                manual_active: cfg.manual_active,
                matched_process,
                active_power_plan_guid: None,
                previous_power_plan_guid: None,
                previous_power_plan_name: None,
                suppressing_alert_notifications: should_be_active && cfg.pause_alerts_during_focus,
            };
        };

        let was_active = st.active;
        st.active = should_be_active;
        st.manual_active = cfg.manual_active;
        st.matched_process = matched_process;

        if !was_active && should_be_active {
            if let Some(target_guid) = cfg.target_power_plan_guid.as_deref() {
                if let Some((cur_guid, cur_name)) = get_current_plan() {
                    if !cur_guid.eq_ignore_ascii_case(target_guid) {
                        if set_plan(target_guid).is_ok() {
                            st.previous_power_plan_guid = Some(cur_guid);
                            st.previous_power_plan_name = cur_name;
                        }
                    }
                } else {
                    let _ = set_plan(target_guid);
                }
            }
        } else if was_active && !should_be_active {
            if let Some(prev_guid) = st.previous_power_plan_guid.take() {
                let _ = set_plan(&prev_guid);
                st.previous_power_plan_name = None;
            }
        }

        let active_guid = if st.active {
            cfg.target_power_plan_guid.clone()
        } else {
            st.previous_power_plan_guid.clone()
        };

        FocusModeStatus {
            active: st.active,
            manual_active: st.manual_active,
            matched_process: st.matched_process.clone(),
            active_power_plan_guid: active_guid,
            previous_power_plan_guid: st.previous_power_plan_guid.clone(),
            previous_power_plan_name: st.previous_power_plan_name.clone(),
            suppressing_alert_notifications: st.active && cfg.pause_alerts_during_focus,
        }
    }
}

fn find_matching_trigger(cfg: &FocusModeConfig, processes: &[ProcessSummary]) -> Option<String> {
    if cfg.trigger_processes.is_empty() {
        return None;
    }
    for proc_info in processes {
        let proc_lc = proc_info.name.to_ascii_lowercase();
        let stem_lc = proc_lc.strip_suffix(".exe").unwrap_or(&proc_lc);
        for trigger in &cfg.trigger_processes {
            let trig_lc = trigger.trim().to_ascii_lowercase();
            let trig_stem = trig_lc.strip_suffix(".exe").unwrap_or(&trig_lc);
            if !trig_lc.is_empty() && (proc_lc == trig_lc || stem_lc == trig_stem) {
                return Some(proc_info.name.clone());
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    fn fake_proc(name: &str) -> ProcessSummary {
        ProcessSummary {
            pid: 42,
            parent_pid: Some(1),
            name: name.to_string(),
            exe_path: None,
            status: "Running".to_string(),
            cpu_percent: 5.0,
            memory_bytes: 1024,
            memory_percent: 1.0,
            disk_read_bytes_per_sec: 0,
            disk_write_bytes_per_sec: 0,
            network_bytes_per_sec: None,
            gpu_percent: None,
            gpu_memory_bytes: None,
            user: None,
            priority: None,
            run_time_secs: 10,
        }
    }

    #[test]
    fn transitions_focus_mode_and_restores_previous_power_plan() {
        let tmp = std::env::temp_dir()
            .join(format!("btm_focus_test_{}", uuid::Uuid::new_v4()))
            .join("config.json");
        let store = Arc::new(ConfigStore::with_path(tmp.clone()).unwrap());
        let mgr = PowerFocusManager::new(store);
        let cfg = FocusModeConfig {
            enabled: true,
            manual_active: false,
            target_power_plan_guid: Some("high-perf".to_string()),
            pause_alerts_during_focus: true,
            trigger_processes: vec!["eldenring.exe".to_string()],
        };

        let switched: RefCell<Vec<String>> = RefCell::new(Vec::new());

        // Inactive -> Active on trigger match
        let s1 = mgr.apply_transition(
            &cfg,
            find_matching_trigger(&cfg, &[fake_proc("EldenRing.exe")]),
            |g| {
                switched.borrow_mut().push(g.to_string());
                Ok(())
            },
            || Some(("balanced".to_string(), Some("Balanced".to_string()))),
        );
        assert!(s1.active);
        assert!(s1.suppressing_alert_notifications);
        assert_eq!(s1.matched_process.as_deref(), Some("EldenRing.exe"));
        assert_eq!(s1.previous_power_plan_guid.as_deref(), Some("balanced"));
        assert_eq!(*switched.borrow(), vec!["high-perf"]);

        // Still active -> no duplicate switch
        let s2 = mgr.apply_transition(
            &cfg,
            find_matching_trigger(&cfg, &[fake_proc("EldenRing.exe")]),
            |g| {
                switched.borrow_mut().push(g.to_string());
                Ok(())
            },
            || Some(("high-perf".to_string(), Some("High Performance".to_string()))),
        );
        assert!(s2.active);
        assert_eq!(*switched.borrow(), vec!["high-perf"]);

        // Active -> Inactive restores Balanced
        let s3 = mgr.apply_transition(
            &cfg,
            find_matching_trigger(&cfg, &[fake_proc("explorer.exe")]),
            |g| {
                switched.borrow_mut().push(g.to_string());
                Ok(())
            },
            || Some(("high-perf".to_string(), Some("High Performance".to_string()))),
        );
        assert!(!s3.active);
        assert!(!s3.suppressing_alert_notifications);
        assert!(s3.previous_power_plan_guid.is_none());
        assert_eq!(*switched.borrow(), vec!["high-perf", "balanced"]);

        if let Some(p) = tmp.parent() {
            let _ = std::fs::remove_dir_all(p);
        }
    }
}

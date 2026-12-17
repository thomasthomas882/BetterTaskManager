use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

use chrono::Utc;
use regex::{Regex, RegexBuilder};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, RefreshKind, System};

use crate::error::AppError;
use crate::models::{
    MatchMode, PerformanceProfile, ProcessPriority, ProfileEnforcementEntry, ProfileRunSummary,
    ProfileWatcherStatus,
};
use crate::platform;
use crate::storage::ConfigStore;

const MAX_RECENT_LOGS: usize = 200;

struct EnforcedRecord {
    start_time: u64,
    profile_id: String,
    failed_code: Option<String>,
}

enum CompiledMatcher {
    Exact {
        pattern: String,
        case_sensitive: bool,
    },
    Substring {
        pattern: String,
        case_sensitive: bool,
    },
    Regex(Regex),
}

impl CompiledMatcher {
    fn compile(profile: &PerformanceProfile) -> Result<Self, AppError> {
        match profile.match_mode {
            MatchMode::Exact => Ok(Self::Exact {
                pattern: if profile.case_sensitive {
                    profile.pattern.clone()
                } else {
                    profile.pattern.to_ascii_lowercase()
                },
                case_sensitive: profile.case_sensitive,
            }),
            MatchMode::Substring => Ok(Self::Substring {
                pattern: if profile.case_sensitive {
                    profile.pattern.clone()
                } else {
                    profile.pattern.to_ascii_lowercase()
                },
                case_sensitive: profile.case_sensitive,
            }),
            MatchMode::Regex => {
                let re = RegexBuilder::new(&profile.pattern)
                    .case_insensitive(!profile.case_sensitive)
                    .build()
                    .map_err(|err| AppError::InvalidInput {
                        message: format!(
                            "Invalid regex '{}' in profile '{}': {err}",
                            profile.pattern, profile.name
                        ),
                    })?;
                Ok(Self::Regex(re))
            }
        }
    }

    fn matches(&self, process_name: &str) -> bool {
        match self {
            Self::Exact {
                pattern,
                case_sensitive,
            } => {
                if *case_sensitive {
                    process_name == pattern
                } else {
                    process_name.to_ascii_lowercase() == *pattern
                }
            }
            Self::Substring {
                pattern,
                case_sensitive,
            } => {
                if *case_sensitive {
                    process_name.contains(pattern)
                } else {
                    process_name.to_ascii_lowercase().contains(pattern)
                }
            }
            Self::Regex(re) => re.is_match(process_name),
        }
    }
}

pub fn profile_matches(profile: &PerformanceProfile, process_name: &str) -> Result<bool, AppError> {
    Ok(CompiledMatcher::compile(profile)?.matches(process_name))
}

/// Evaluates saved `PerformanceProfile` rules against running processes and enforces
/// target scheduling priorities and CPU affinity masks without log spam.
pub struct ProfileEngine {
    config: Arc<ConfigStore>,
    system: Mutex<System>,
    enabled: AtomicBool,
    last_run_at_ms: AtomicI64,
    total_applied: AtomicU64,
    recent_logs: RwLock<VecDeque<ProfileEnforcementEntry>>,
    enforced_state: Mutex<HashMap<u32, EnforcedRecord>>,
}

impl ProfileEngine {
    pub fn new(config: Arc<ConfigStore>) -> Result<Self, AppError> {
        let system = System::new_with_specifics(RefreshKind::nothing()).map_err(|err| {
            AppError::OsError {
                message: format!("Failed to initialize profile watcher sysinfo handle: {err}"),
                code: None,
            }
        })?;

        Ok(Self {
            config,
            system: Mutex::new(system),
            enabled: AtomicBool::new(true),
            last_run_at_ms: AtomicI64::new(0),
            total_applied: AtomicU64::new(0),
            recent_logs: RwLock::new(VecDeque::with_capacity(MAX_RECENT_LOGS)),
            enforced_state: Mutex::new(HashMap::new()),
        })
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::Relaxed);
    }

    pub fn clear_logs(&self) {
        if let Ok(mut logs) = self.recent_logs.write() {
            logs.clear();
        }
    }

    pub fn status(&self) -> Result<ProfileWatcherStatus, AppError> {
        let cfg = self.config.get_config()?;
        let last_raw = self.last_run_at_ms.load(Ordering::Relaxed);
        let logs = self
            .recent_logs
            .read()
            .map(|q| q.iter().cloned().collect())
            .unwrap_or_default();

        Ok(ProfileWatcherStatus {
            enabled: self.enabled.load(Ordering::Relaxed),
            poll_interval_ms: cfg.settings.profile_poll_interval_ms,
            last_run_at_ms: if last_raw > 0 { Some(last_raw) } else { None },
            total_applied: self.total_applied.load(Ordering::Relaxed),
            recent_logs: logs,
        })
    }

    pub fn start_background_loop(self: Arc<Self>) {
        tauri::async_runtime::spawn(async move {
            loop {
                let poll_ms = self
                    .config
                    .get_config()
                    .map(|c| c.settings.profile_poll_interval_ms)
                    .unwrap_or(5_000)
                    .clamp(1_000, 60_000);

                tokio::time::sleep(Duration::from_millis(poll_ms)).await;

                if !self.enabled.load(Ordering::Relaxed) {
                    continue;
                }

                let engine = Arc::clone(&self);
                let _ = tokio::task::spawn_blocking(move || engine.run_once(false)).await;
            }
        });
    }

    pub fn run_once(&self, is_manual: bool) -> Result<ProfileRunSummary, AppError> {
        let now_ms = Utc::now().timestamp_millis();
        self.last_run_at_ms.store(now_ms, Ordering::Relaxed);

        let profiles = self.config.get_performance_profiles()?;
        let mut active_rules: Vec<(&PerformanceProfile, CompiledMatcher)> = Vec::new();
        for p in &profiles {
            if !p.enabled {
                continue;
            }
            match CompiledMatcher::compile(p) {
                Ok(matcher) => active_rules.push((p, matcher)),
                Err(_) => continue,
            }
        }

        if active_rules.is_empty() {
            return Ok(ProfileRunSummary {
                timestamp_ms: now_ms,
                scanned_processes: 0,
                matched_processes: 0,
                applied_count: 0,
                already_compliant_count: 0,
                failed_count: 0,
                entries: Vec::new(),
            });
        }

        let snapshot_procs: Vec<(u32, String, u64)> = {
            let mut sys = self.system.lock().map_err(|_| AppError::OsError {
                message: "Profile watcher sysinfo lock poisoned.".to_string(),
                code: None,
            })?;
            sys.refresh_processes_specifics(
                ProcessesToUpdate::All,
                true,
                ProcessRefreshKind::nothing(),
            );
            sys.processes()
                .iter()
                .map(|(pid, proc_)| {
                    (
                        pid.as_u32(),
                        proc_.name().to_string_lossy().into_owned(),
                        proc_.start_time(),
                    )
                })
                .collect()
        };

        let scanned_processes = snapshot_procs.len();
        let live_pids: std::collections::HashSet<u32> =
            snapshot_procs.iter().map(|(pid, _, _)| *pid).collect();

        if let Ok(mut state) = self.enforced_state.lock() {
            state.retain(|pid, _| live_pids.contains(pid));
        }

        let mut matched_processes = 0usize;
        let mut applied_count = 0usize;
        let mut already_compliant_count = 0usize;
        let mut failed_count = 0usize;
        let mut run_entries: Vec<ProfileEnforcementEntry> = Vec::new();

        for (pid, proc_name, start_time) in snapshot_procs {
            if is_kernel_system_pid(pid) {
                continue;
            }

            let Some((rule, _)) = active_rules
                .iter()
                .find(|(_, matcher)| matcher.matches(&proc_name))
            else {
                continue;
            };

            matched_processes += 1;

            let need_priority = match rule.priority {
                Some(target_prio) => match platform::get_process_priority(pid) {
                    Some(cur) if cur == target_prio => None,
                    Some(_) => Some(target_prio),
                    None => Some(target_prio),
                },
                None => None,
            };

            let need_affinity = match rule.affinity_mask {
                Some(target_mask) => match platform::get_process_affinity(pid) {
                    Some((cur_mask, sys_mask)) => {
                        let masked_target = target_mask & sys_mask;
                        if masked_target != 0 && cur_mask != masked_target {
                            Some(masked_target)
                        } else {
                            None
                        }
                    }
                    None => Some(target_mask),
                },
                None => None,
            };

            if need_priority.is_none() && need_affinity.is_none() {
                already_compliant_count += 1;
                continue;
            }

            // Suppress repeated automated retries for processes that already denied access.
            if !is_manual {
                if let Ok(state) = self.enforced_state.lock() {
                    if let Some(prev) = state.get(&pid) {
                        if prev.start_time == start_time
                            && prev.profile_id == rule.id
                            && prev.failed_code.is_some()
                        {
                            continue;
                        }
                    }
                }
            }

            let mut applied_prio: Option<ProcessPriority> = None;
            let mut applied_aff: Option<u64> = None;
            let mut messages: Vec<String> = Vec::new();
            let mut failure: Option<AppError> = None;

            if let Some(prio) = need_priority {
                match platform::set_process_priority(pid, prio) {
                    Ok(_) => {
                        applied_prio = Some(prio);
                        messages.push(format!("Priority -> {}", prio.label()));
                    }
                    Err(AppError::ProcessNotFound { .. }) => continue,
                    Err(err) => {
                        failure = Some(err);
                    }
                }
            }

            if failure.is_none() {
                if let Some(mask) = need_affinity {
                    match platform::set_process_affinity(pid, mask) {
                        Ok(_) => {
                            applied_aff = Some(mask);
                            messages.push(format!("Affinity -> 0x{mask:X}"));
                        }
                        Err(AppError::ProcessNotFound { .. }) => {
                            // Process exited mid-check after priority or before affinity.
                            if applied_prio.is_none() {
                                continue;
                            }
                        }
                        Err(err) => {
                            failure = Some(err);
                        }
                    }
                }
            }

            if let Some(err) = failure {
                failed_count += 1;
                let err_code = err.code().to_string();
                if let Ok(mut state) = self.enforced_state.lock() {
                    state.insert(
                        pid,
                        EnforcedRecord {
                            start_time,
                            profile_id: rule.id.clone(),
                            failed_code: Some(err_code),
                        },
                    );
                }

                let entry = ProfileEnforcementEntry {
                    timestamp_ms: Utc::now().timestamp_millis(),
                    profile_id: rule.id.clone(),
                    profile_name: rule.name.clone(),
                    pid,
                    process_name: proc_name,
                    applied_priority: applied_prio,
                    applied_affinity_mask: applied_aff,
                    success: false,
                    message: err.to_string(),
                };
                self.push_log(entry.clone());
                run_entries.push(entry);
            } else if applied_prio.is_some() || applied_aff.is_some() {
                applied_count += 1;
                self.total_applied.fetch_add(1, Ordering::Relaxed);
                if let Ok(mut state) = self.enforced_state.lock() {
                    state.insert(
                        pid,
                        EnforcedRecord {
                            start_time,
                            profile_id: rule.id.clone(),
                            failed_code: None,
                        },
                    );
                }

                let entry = ProfileEnforcementEntry {
                    timestamp_ms: Utc::now().timestamp_millis(),
                    profile_id: rule.id.clone(),
                    profile_name: rule.name.clone(),
                    pid,
                    process_name: proc_name,
                    applied_priority: applied_prio,
                    applied_affinity_mask: applied_aff,
                    success: true,
                    message: messages.join(", "),
                };
                self.push_log(entry.clone());
                run_entries.push(entry);
            }
        }

        Ok(ProfileRunSummary {
            timestamp_ms: now_ms,
            scanned_processes,
            matched_processes,
            applied_count,
            already_compliant_count,
            failed_count,
            entries: run_entries,
        })
    }

    fn push_log(&self, entry: ProfileEnforcementEntry) {
        if let Ok(mut logs) = self.recent_logs.write() {
            logs.push_front(entry);
            while logs.len() > MAX_RECENT_LOGS {
                logs.pop_back();
            }
        }
    }
}

fn is_kernel_system_pid(pid: u32) -> bool {
    #[cfg(target_os = "windows")]
    {
        pid == 0 || pid == 4
    }
    #[cfg(not(target_os = "windows"))]
    {
        pid == 0 || pid == 1
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_profile(pattern: &str, mode: MatchMode, case_sensitive: bool) -> PerformanceProfile {
        PerformanceProfile {
            id: "p1".to_string(),
            name: "Test".to_string(),
            enabled: true,
            pattern: pattern.to_string(),
            match_mode: mode,
            case_sensitive,
            priority: Some(ProcessPriority::Normal),
            affinity_mask: None,
            notes: None,
            created_at: 0,
            updated_at: 0,
        }
    }

    #[test]
    fn matches_exact_substring_and_regex_patterns() {
        let exact_ci = sample_profile("Code.exe", MatchMode::Exact, false);
        assert!(profile_matches(&exact_ci, "code.exe").unwrap());
        assert!(!profile_matches(&exact_ci, "CodeHelper.exe").unwrap());

        let exact_cs = sample_profile("Code.exe", MatchMode::Exact, true);
        assert!(!profile_matches(&exact_cs, "code.exe").unwrap());
        assert!(profile_matches(&exact_cs, "Code.exe").unwrap());

        let sub = sample_profile("rust-analyzer", MatchMode::Substring, false);
        assert!(profile_matches(&sub, "rust-analyzer-proc-macro.exe").unwrap());

        let regex_rule = sample_profile(r"^(chrome|msedge)\.exe$", MatchMode::Regex, false);
        assert!(profile_matches(&regex_rule, "CHROME.EXE").unwrap());
        assert!(profile_matches(&regex_rule, "msedge.exe").unwrap());
        assert!(!profile_matches(&regex_rule, "firefox.exe").unwrap());

        let bad = sample_profile("[invalid", MatchMode::Regex, false);
        assert!(profile_matches(&bad, "anything").is_err());
    }
}

use std::collections::{HashMap, VecDeque};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use chrono::Utc;
use uuid::Uuid;

use crate::error::AppError;
use crate::models::{
    ActiveAlertBreach, AlertEngineStatus, AlertEvent, AlertMetric, AlertRule, TelemetrySnapshot,
};
use crate::storage::ConfigStore;

const MAX_ALERT_EVENTS: usize = 150;

#[derive(Default)]
struct AlertRuntimeState {
    breach_started_ms: HashMap<String, i64>,
    last_fired_ms: HashMap<String, i64>,
    active_breaches: Vec<ActiveAlertBreach>,
    recent_events: VecDeque<AlertEvent>,
}

/// Evaluates user-defined threshold rules against live telemetry snapshots with
/// sustained-duration and cooldown gating to avoid alert spam.
pub struct AlertEngine {
    config: Arc<ConfigStore>,
    enabled: AtomicBool,
    state: Mutex<AlertRuntimeState>,
}

impl AlertEngine {
    pub fn new(config: Arc<ConfigStore>) -> Self {
        Self {
            config,
            enabled: AtomicBool::new(true),
            state: Mutex::new(AlertRuntimeState::default()),
        }
    }

    pub fn set_enabled(&self, enabled: bool) {
        self.enabled.store(enabled, Ordering::Relaxed);
        if !enabled {
            if let Ok(mut st) = self.state.lock() {
                st.active_breaches.clear();
                st.breach_started_ms.clear();
            }
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.enabled.load(Ordering::Relaxed)
    }

    pub fn status(&self) -> AlertEngineStatus {
        let Ok(st) = self.state.lock() else {
            return AlertEngineStatus {
                enabled: self.is_enabled(),
                active_breaches: Vec::new(),
                recent_events: Vec::new(),
                unacknowledged_count: 0,
            };
        };
        let unacknowledged_count = st.recent_events.iter().filter(|e| !e.acknowledged).count();
        AlertEngineStatus {
            enabled: self.is_enabled(),
            active_breaches: st.active_breaches.clone(),
            recent_events: st.recent_events.iter().cloned().collect(),
            unacknowledged_count,
        }
    }

    pub fn acknowledge_all(&self) {
        if let Ok(mut st) = self.state.lock() {
            for ev in &mut st.recent_events {
                ev.acknowledged = true;
            }
        }
    }

    pub fn clear_events(&self) {
        if let Ok(mut st) = self.state.lock() {
            st.recent_events.clear();
        }
    }

    pub fn evaluate_snapshot(&self, snapshot: &TelemetrySnapshot) -> Vec<(AlertEvent, bool)> {
        self.evaluate_snapshot_at(snapshot, Utc::now().timestamp_millis())
    }

    pub fn evaluate_snapshot_at(
        &self,
        snapshot: &TelemetrySnapshot,
        now_ms: i64,
    ) -> Vec<(AlertEvent, bool)> {
        if !self.enabled.load(Ordering::Relaxed) {
            if let Ok(mut st) = self.state.lock() {
                st.active_breaches.clear();
                st.breach_started_ms.clear();
            }
            return Vec::new();
        }

        let rules = match self.config.get_alert_rules() {
            Ok(r) => r,
            Err(_) => return Vec::new(),
        };

        let Ok(mut st) = self.state.lock() else {
            return Vec::new();
        };

        // Drop state for deleted/disabled rules
        let enabled_ids: std::collections::HashSet<&str> = rules
            .iter()
            .filter(|r| r.enabled)
            .map(|r| r.id.as_str())
            .collect();
        st.breach_started_ms
            .retain(|id, _| enabled_ids.contains(id.as_str()));
        st.last_fired_ms
            .retain(|id, _| enabled_ids.contains(id.as_str()));

        let mut next_breaches: Vec<ActiveAlertBreach> = Vec::new();
        let mut newly_fired: Vec<(AlertEvent, bool)> = Vec::new();

        for rule in rules.iter().filter(|r| r.enabled) {
            let Some((observed, target)) = measure_rule(rule, snapshot) else {
                st.breach_started_ms.remove(&rule.id);
                continue;
            };

            if observed >= rule.threshold {
                let since_ms = *st.breach_started_ms.entry(rule.id.clone()).or_insert(now_ms);
                let msg = format_alert_message(rule, observed, target.as_deref());

                next_breaches.push(ActiveAlertBreach {
                    rule_id: rule.id.clone(),
                    rule_name: rule.name.clone(),
                    metric: rule.metric,
                    severity: rule.severity,
                    observed_value: observed,
                    threshold: rule.threshold,
                    message: msg.clone(),
                    target: target.clone(),
                    since_ms,
                });

                let sustained_ms = (rule.duration_secs as i64).saturating_mul(1_000);
                let cooldown_ms = (rule.cooldown_secs as i64).saturating_mul(1_000);
                let last_fired = st.last_fired_ms.get(&rule.id).copied();
                let cooldown_ok = last_fired
                    .map(|ts| now_ms.saturating_sub(ts) >= cooldown_ms)
                    .unwrap_or(true);

                if now_ms.saturating_sub(since_ms) >= sustained_ms && cooldown_ok {
                    st.last_fired_ms.insert(rule.id.clone(), now_ms);
                    let event = AlertEvent {
                        id: Uuid::new_v4().to_string(),
                        rule_id: rule.id.clone(),
                        rule_name: rule.name.clone(),
                        metric: rule.metric,
                        severity: rule.severity,
                        observed_value: observed,
                        threshold: rule.threshold,
                        message: msg,
                        target,
                        timestamp_ms: now_ms,
                        acknowledged: false,
                    };
                    st.recent_events.push_front(event.clone());
                    while st.recent_events.len() > MAX_ALERT_EVENTS {
                        st.recent_events.pop_back();
                    }
                    newly_fired.push((event, rule.send_desktop_notification));
                }
            } else {
                st.breach_started_ms.remove(&rule.id);
            }
        }

        st.active_breaches = next_breaches;
        newly_fired
    }

    pub fn fire_test_event(&self, rule_id: &str) -> Result<(AlertEvent, bool), AppError> {
        let rule = self.config.get_alert_rule(rule_id)?;
        let now_ms = Utc::now().timestamp_millis();
        let unit = metric_unit(rule.metric);
        let event = AlertEvent {
            id: Uuid::new_v4().to_string(),
            rule_id: rule.id.clone(),
            rule_name: rule.name.clone(),
            metric: rule.metric,
            severity: rule.severity,
            observed_value: rule.threshold,
            threshold: rule.threshold,
            message: format!(
                "[Test] {} triggered threshold ({:.1}{unit})",
                rule.name, rule.threshold
            ),
            target: rule.target_filter.clone(),
            timestamp_ms: now_ms,
            acknowledged: false,
        };

        if let Ok(mut st) = self.state.lock() {
            st.recent_events.push_front(event.clone());
            while st.recent_events.len() > MAX_ALERT_EVENTS {
                st.recent_events.pop_back();
            }
        }

        Ok((event, rule.send_desktop_notification))
    }
}

fn metric_unit(metric: AlertMetric) -> &'static str {
    match metric {
        AlertMetric::ProcessMemoryMb => " MB",
        AlertMetric::GpuTempC => "°C",
        _ => "%",
    }
}

fn measure_rule(rule: &AlertRule, snapshot: &TelemetrySnapshot) -> Option<(f64, Option<String>)> {
    let filter_lc = rule
        .target_filter
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_ascii_lowercase());

    match rule.metric {
        AlertMetric::CpuTotal => Some((snapshot.system.cpu.total_usage_percent as f64, None)),
        AlertMetric::MemoryPercent => Some((snapshot.system.memory.usage_percent as f64, None)),
        AlertMetric::GpuUsage => {
            let mut best: Option<(f64, Option<String>)> = None;
            for gpu in &snapshot.system.gpus {
                if let Some(f) = &filter_lc {
                    if !gpu.name.to_ascii_lowercase().contains(f) {
                        continue;
                    }
                }
                if let Some(usage) = gpu.usage_percent {
                    let val = usage as f64;
                    if best.as_ref().map(|(b, _)| val > *b).unwrap_or(true) {
                        best = Some((val, Some(gpu.name.clone())));
                    }
                }
            }
            best
        }
        AlertMetric::GpuVramPercent => {
            let mut best: Option<(f64, Option<String>)> = None;
            for gpu in &snapshot.system.gpus {
                if let Some(f) = &filter_lc {
                    if !gpu.name.to_ascii_lowercase().contains(f) {
                        continue;
                    }
                }
                if let (Some(used), Some(total)) = (gpu.used_memory_bytes, gpu.total_memory_bytes) {
                    if total > 0 {
                        let pct = (used as f64 / total as f64) * 100.0;
                        if best.as_ref().map(|(b, _)| pct > *b).unwrap_or(true) {
                            best = Some((pct, Some(gpu.name.clone())));
                        }
                    }
                }
            }
            best
        }
        AlertMetric::GpuTempC => {
            let mut best: Option<(f64, Option<String>)> = None;
            for gpu in &snapshot.system.gpus {
                if let Some(f) = &filter_lc {
                    if !gpu.name.to_ascii_lowercase().contains(f) {
                        continue;
                    }
                }
                if let Some(temp) = gpu.temperature_c {
                    let val = temp as f64;
                    if best.as_ref().map(|(b, _)| val > *b).unwrap_or(true) {
                        best = Some((val, Some(gpu.name.clone())));
                    }
                }
            }
            best
        }
        AlertMetric::DiskVolumePercent => {
            let mut best: Option<(f64, Option<String>)> = None;
            for vol in &snapshot.system.disk.volumes {
                if let Some(f) = &filter_lc {
                    let mount_match = vol.mount_point.to_ascii_lowercase().contains(f);
                    let name_match = vol.name.to_ascii_lowercase().contains(f);
                    if !mount_match && !name_match {
                        continue;
                    }
                }
                let pct = vol.usage_percent as f64;
                if best.as_ref().map(|(b, _)| pct > *b).unwrap_or(true) {
                    best = Some((pct, Some(vol.mount_point.clone())));
                }
            }
            best
        }
        AlertMetric::ProcessCpu => {
            let mut best: Option<(f64, Option<String>)> = None;
            for proc_item in &snapshot.processes {
                if let Some(f) = &filter_lc {
                    if !proc_item.name.to_ascii_lowercase().contains(f) {
                        continue;
                    }
                }
                let val = proc_item.cpu_percent as f64;
                if best.as_ref().map(|(b, _)| val > *b).unwrap_or(true) {
                    best = Some((val, Some(format!("{} (PID {})", proc_item.name, proc_item.pid))));
                }
            }
            best
        }
        AlertMetric::ProcessMemoryMb => {
            let mut best: Option<(f64, Option<String>)> = None;
            for proc_item in &snapshot.processes {
                if let Some(f) = &filter_lc {
                    if !proc_item.name.to_ascii_lowercase().contains(f) {
                        continue;
                    }
                }
                let mb = proc_item.memory_bytes as f64 / (1024.0 * 1024.0);
                if best.as_ref().map(|(b, _)| mb > *b).unwrap_or(true) {
                    best = Some((mb, Some(format!("{} (PID {})", proc_item.name, proc_item.pid))));
                }
            }
            best
        }
    }
}

fn format_alert_message(rule: &AlertRule, observed: f64, target: Option<&str>) -> String {
    let unit = metric_unit(rule.metric);
    let label = match rule.metric {
        AlertMetric::CpuTotal => "Total CPU",
        AlertMetric::MemoryPercent => "Memory usage",
        AlertMetric::GpuUsage => "GPU usage",
        AlertMetric::GpuVramPercent => "GPU VRAM",
        AlertMetric::GpuTempC => "GPU temperature",
        AlertMetric::DiskVolumePercent => "Disk usage",
        AlertMetric::ProcessCpu => "Process CPU",
        AlertMetric::ProcessMemoryMb => "Process memory",
    };
    if let Some(t) = target {
        format!(
            "{label} on {t} reached {observed:.1}{unit} (threshold {th:.1}{unit}).",
            th = rule.threshold
        )
    } else {
        format!(
            "{label} reached {observed:.1}{unit} (threshold {th:.1}{unit}).",
            th = rule.threshold
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{
        AlertSeverity, CpuOverview, DiskIoOverview, GpuInfo, MemoryOverview, NetworkOverview,
        ProcessSummary, SystemOverview, VolumeInfo,
    };

    fn make_snapshot(cpu: f32, mem: f32, disk_pct: f32, proc_name: &str, proc_mb: u64) -> TelemetrySnapshot {
        TelemetrySnapshot {
            system: SystemOverview {
                timestamp_ms: 0,
                uptime_secs: 100,
                process_count: 1,
                cpu: CpuOverview {
                    total_usage_percent: cpu,
                    brand: "Test CPU".to_string(),
                    physical_cores: 4,
                    logical_cores: 8,
                    frequency_mhz: 3600,
                    per_core: Vec::new(),
                },
                memory: MemoryOverview {
                    total_bytes: 16 * 1024 * 1024 * 1024,
                    used_bytes: 8 * 1024 * 1024 * 1024,
                    available_bytes: 8 * 1024 * 1024 * 1024,
                    free_bytes: 8 * 1024 * 1024 * 1024,
                    usage_percent: mem,
                    swap_total_bytes: 0,
                    swap_used_bytes: 0,
                    swap_usage_percent: 0.0,
                },
                disk: DiskIoOverview {
                    total_read_bytes_per_sec: 0,
                    total_write_bytes_per_sec: 0,
                    volumes: vec![
                        VolumeInfo {
                            name: "OS".to_string(),
                            mount_point: "C:\\".to_string(),
                            file_system: "NTFS".to_string(),
                            kind: "SSD".to_string(),
                            total_bytes: 1000,
                            available_bytes: 50,
                            used_bytes: 950,
                            usage_percent: disk_pct,
                            is_removable: false,
                            read_bytes_per_sec: 0,
                            write_bytes_per_sec: 0,
                        },
                        VolumeInfo {
                            name: "Data".to_string(),
                            mount_point: "D:\\".to_string(),
                            file_system: "NTFS".to_string(),
                            kind: "SSD".to_string(),
                            total_bytes: 1000,
                            available_bytes: 700,
                            used_bytes: 300,
                            usage_percent: 30.0,
                            is_removable: false,
                            read_bytes_per_sec: 0,
                            write_bytes_per_sec: 0,
                        },
                    ],
                },
                network: NetworkOverview {
                    total_rx_bytes_per_sec: 0,
                    total_tx_bytes_per_sec: 0,
                    interfaces: Vec::new(),
                },
                gpus: vec![GpuInfo {
                    name: "RTX 5070 Ti".to_string(),
                    vendor: "NVIDIA".to_string(),
                    usage_percent: Some(50.0),
                    used_memory_bytes: Some(900),
                    total_memory_bytes: Some(1000),
                    temperature_c: Some(85.0),
                    fan_speed_percent: Some(62),
                    core_clock_mhz: Some(2610),
                    memory_clock_mhz: Some(14000),
                    power_draw_watts: Some(210.0),
                    power_limit_watts: Some(300.0),
                }],
            },
            processes: vec![ProcessSummary {
                pid: 4242,
                parent_pid: Some(1),
                name: proc_name.to_string(),
                exe_path: None,
                status: "Running".to_string(),
                cpu_percent: 35.0,
                memory_bytes: proc_mb * 1024 * 1024,
                memory_percent: 12.5,
                disk_read_bytes_per_sec: 0,
                disk_write_bytes_per_sec: 0,
                network_bytes_per_sec: None,
                gpu_percent: None,
                gpu_memory_bytes: None,
                user: None,
                run_time_secs: 10,
                priority: None,
            }],
        }
    }

    fn temp_store(name: &str) -> Arc<ConfigStore> {
        let dir = std::env::temp_dir().join(format!("btm_alert_test_{name}_{}", Uuid::new_v4()));
        Arc::new(ConfigStore::with_path(dir.join("config.json")).expect("init store"))
    }

    #[test]
    fn evaluates_duration_cooldown_recovery_and_filters() {
        let store = temp_store("eval");
        let rule_cpu = store
            .upsert_alert_rule(AlertRule {
                name: "High CPU".to_string(),
                enabled: true,
                metric: AlertMetric::CpuTotal,
                threshold: 80.0,
                duration_secs: 5,
                cooldown_secs: 30,
                severity: AlertSeverity::Critical,
                ..AlertRule::default()
            })
            .expect("cpu rule");
        let _rule_disk = store
            .upsert_alert_rule(AlertRule {
                name: "Low D Drive".to_string(),
                enabled: true,
                metric: AlertMetric::DiskVolumePercent,
                threshold: 80.0,
                duration_secs: 0,
                cooldown_secs: 10,
                target_filter: Some("D:\\".to_string()),
                ..AlertRule::default()
            })
            .expect("disk rule");
        let _rule_proc = store
            .upsert_alert_rule(AlertRule {
                name: "Big Node".to_string(),
                enabled: true,
                metric: AlertMetric::ProcessMemoryMb,
                threshold: 1024.0,
                duration_secs: 0,
                cooldown_secs: 60,
                target_filter: Some("node".to_string()),
                ..AlertRule::default()
            })
            .expect("proc rule");

        let engine = AlertEngine::new(Arc::clone(&store));

        // t=0: CPU starts breaching (needs 5s); D:\ is only 30% (must NOT fire); node.exe is 2048 MB (fires immediately!)
        let fired_t0 = engine.evaluate_snapshot_at(&make_snapshot(85.0, 40.0, 95.0, "node.exe", 2048), 10_000);
        assert_eq!(fired_t0.len(), 1);
        assert_eq!(fired_t0[0].0.rule_name, "Big Node");
        assert!(fired_t0[0].0.target.as_deref().unwrap_or("").contains("node.exe"));
        assert_eq!(engine.status().active_breaches.len(), 2);

        // t=3s: CPU still under 5s duration; Big Node in cooldown -> nothing fires
        assert!(engine
            .evaluate_snapshot_at(&make_snapshot(90.0, 40.0, 95.0, "node.exe", 2048), 13_000)
            .is_empty());

        // t=5s: CPU duration elapsed -> fires!
        let fired_t5 = engine.evaluate_snapshot_at(&make_snapshot(92.0, 40.0, 95.0, "node.exe", 2048), 15_000);
        assert_eq!(fired_t5.len(), 1);
        assert_eq!(fired_t5[0].0.rule_id, rule_cpu.id);

        // t=10s: CPU still in 30s cooldown -> suppressed
        assert!(engine
            .evaluate_snapshot_at(&make_snapshot(95.0, 40.0, 95.0, "node.exe", 2048), 20_000)
            .is_empty());

        // t=40s: Recovery resets duration timer
        assert!(engine
            .evaluate_snapshot_at(&make_snapshot(20.0, 40.0, 95.0, "node.exe", 512), 50_000)
            .is_empty());
        assert!(engine.status().active_breaches.is_empty());

        // Acknowledge & clear
        assert_eq!(engine.status().unacknowledged_count, 2);
        engine.acknowledge_all();
        assert_eq!(engine.status().unacknowledged_count, 0);
        engine.clear_events();
        assert!(engine.status().recent_events.is_empty());

        // Pause disables active breaches
        let _ = engine.evaluate_snapshot_at(&make_snapshot(99.0, 99.0, 99.0, "node.exe", 4096), 60_000);
        assert!(!engine.status().active_breaches.is_empty());
        engine.set_enabled(false);
        assert!(engine.status().active_breaches.is_empty());

        // GpuTempC alert metric triggers with °C formatting
        let _rule_gpu_temp = store
            .upsert_alert_rule(AlertRule {
                name: "Hot GPU".to_string(),
                enabled: true,
                metric: AlertMetric::GpuTempC,
                threshold: 80.0,
                duration_secs: 0,
                cooldown_secs: 60,
                ..AlertRule::default()
            })
            .expect("gpu temp rule");
        engine.set_enabled(true);
        let temp_fired = engine.evaluate_snapshot_at(&make_snapshot(20.0, 40.0, 95.0, "node.exe", 512), 70_000);
        let gpu_ev = temp_fired
            .iter()
            .find(|(ev, _)| ev.rule_name == "Hot GPU")
            .expect("gpu temp event");
        assert!(gpu_ev.0.message.contains("85.0°C"));

        if let Some(parent) = store.path().parent() {
            let _ = std::fs::remove_dir_all(parent);
        }
    }
}

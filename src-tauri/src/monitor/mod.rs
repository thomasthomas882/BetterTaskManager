use std::collections::HashSet;
use std::sync::mpsc as std_mpsc;
use std::time::{Duration, Instant};

use chrono::Utc;
use sysinfo::{
    CpuRefreshKind, DiskRefreshKind, Disks, Gpus, MemoryRefreshKind, Pid, ProcessRefreshKind,
    ProcessStatus, ProcessesToUpdate, RefreshKind, System, UpdateKind, Users,
};
#[cfg(not(target_os = "windows"))]
use sysinfo::Networks;
use tokio::sync::{mpsc, oneshot};

use crate::error::AppError;
use crate::models::{
    CoreUsage, CpuOverview, DiskIoOverview, GpuInfo, HostInfo, MemoryOverview, PortsSnapshot,
    ProcessDetails, ProcessSummary, SystemOverview, TelemetrySnapshot, VolumeInfo,
};
#[cfg(not(target_os = "windows"))]
use crate::models::{NetworkInterfaceStats, NetworkOverview};
use crate::platform;

enum MonitorRequest {
    HostInfo {
        config_path: String,
        reply: oneshot::Sender<HostInfo>,
    },
    Sample {
        reply: oneshot::Sender<TelemetrySnapshot>,
    },
    ProcessDetails {
        pid: u32,
        reply: oneshot::Sender<Result<ProcessDetails, AppError>>,
    },
    Ports {
        reply: oneshot::Sender<Result<PortsSnapshot, AppError>>,
    },
}

/// Thread-safe handle to a dedicated telemetry OS thread that owns `SystemMonitor`.
/// Keeping `SystemMonitor` pinned to a single thread satisfies `!Send` GPU handles
/// (such as Linux NVML `dlopen` pointers and Windows DXGI/PDH COM state) while keeping
/// Tauri IPC and async runtimes responsive under heavy CPU load.
#[derive(Clone)]
pub struct MonitorHandle {
    tx: mpsc::UnboundedSender<MonitorRequest>,
}

impl MonitorHandle {
    pub fn spawn() -> Result<Self, AppError> {
        let (tx, mut rx) = mpsc::unbounded_channel::<MonitorRequest>();
        let (init_tx, init_rx) = std_mpsc::sync_channel::<Result<(), AppError>>(1);

        std::thread::Builder::new()
            .name("btm-telemetry".to_string())
            .spawn(move || {
                let mut monitor = match SystemMonitor::new() {
                    Ok(m) => {
                        let _ = init_tx.send(Ok(()));
                        m
                    }
                    Err(err) => {
                        let _ = init_tx.send(Err(err));
                        return;
                    }
                };

                while let Some(req) = rx.blocking_recv() {
                    match req {
                        MonitorRequest::HostInfo { config_path, reply } => {
                            let _ = reply.send(monitor.host_info(config_path));
                        }
                        MonitorRequest::Sample { reply } => {
                            let _ = reply.send(monitor.sample());
                        }
                        MonitorRequest::ProcessDetails { pid, reply } => {
                            let _ = reply.send(monitor.process_details(pid));
                        }
                        MonitorRequest::Ports { reply } => {
                            let _ = reply.send(monitor.list_ports());
                        }
                    }
                }
            })
            .map_err(|err| AppError::OsError {
                message: format!("Failed to spawn telemetry thread: {err}"),
                code: None,
            })?;

        init_rx.recv().map_err(|_| AppError::OsError {
            message: "Telemetry worker terminated during initialization.".to_string(),
            code: None,
        })??;

        Ok(Self { tx })
    }

    pub async fn host_info(&self, config_path: String) -> Result<HostInfo, AppError> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(MonitorRequest::HostInfo { config_path, reply })
            .map_err(|_| AppError::OsError {
                message: "Telemetry worker channel closed.".to_string(),
                code: None,
            })?;
        rx.await.map_err(|_| AppError::OsError {
            message: "Telemetry worker dropped host info reply.".to_string(),
            code: None,
        })
    }

    pub async fn sample(&self) -> Result<TelemetrySnapshot, AppError> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(MonitorRequest::Sample { reply })
            .map_err(|_| AppError::OsError {
                message: "Telemetry worker channel closed.".to_string(),
                code: None,
            })?;
        rx.await.map_err(|_| AppError::OsError {
            message: "Telemetry worker dropped telemetry sample reply.".to_string(),
            code: None,
        })
    }

    pub async fn process_details(&self, pid: u32) -> Result<ProcessDetails, AppError> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(MonitorRequest::ProcessDetails { pid, reply })
            .map_err(|_| AppError::OsError {
                message: "Telemetry worker channel closed.".to_string(),
                code: None,
            })?;
        rx.await.map_err(|_| AppError::OsError {
            message: "Telemetry worker dropped process details reply.".to_string(),
            code: None,
        })?
    }

    pub async fn list_ports(&self) -> Result<PortsSnapshot, AppError> {
        let (reply, rx) = oneshot::channel();
        self.tx
            .send(MonitorRequest::Ports { reply })
            .map_err(|_| AppError::OsError {
                message: "Telemetry worker channel closed.".to_string(),
                code: None,
            })?;
        rx.await.map_err(|_| AppError::OsError {
            message: "Telemetry worker dropped open ports reply.".to_string(),
            code: None,
        })?
    }
}

pub struct SystemMonitor {
    system: System,
    disks: Disks,
    #[cfg(not(target_os = "windows"))]
    networks: Networks,
    gpus: Option<Gpus>,
    users: Option<Users>,
    last_sample_at: Instant,
    seen_pids: HashSet<u32>,
    seen_disks: HashSet<String>,
    has_sampled: bool,
    #[cfg(target_os = "windows")]
    win_gpu_vram: Option<platform::WinGpuVramMonitor>,
    #[cfg(target_os = "windows")]
    win_nvml: Option<platform::WinNvmlMonitor>,
    #[cfg(target_os = "windows")]
    win_network: platform::WinNetworkMonitor,
}

impl SystemMonitor {
    pub fn new() -> Result<Self, AppError> {
        let mut system = System::new_with_specifics(
            RefreshKind::nothing()
                .with_cpu(CpuRefreshKind::everything())
                .with_memory(MemoryRefreshKind::everything()),
        )
        .map_err(|err| AppError::OsError {
            message: format!("Failed to initialize system monitor: {err}"),
            code: None,
        })?;

        system.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            base_process_refresh_kind(),
        );

        let disks = Disks::new_with_refreshed_list_specifics(
            DiskRefreshKind::nothing()
                .with_kind()
                .with_storage()
                .with_io_usage(),
        )
        .map_err(|err| AppError::OsError {
            message: format!("Failed to initialize disk telemetry: {err}"),
            code: None,
        })?;

        #[cfg(not(target_os = "windows"))]
        let networks = Networks::new_with_refreshed_list().map_err(|err| AppError::OsError {
            message: format!("Failed to initialize network telemetry: {err}"),
            code: None,
        })?;

        let gpus = Gpus::new_with_refreshed_list().ok();
        let users = Users::new_with_refreshed_list().ok();

        let seen_pids: HashSet<u32> = system.processes().keys().map(|p| p.as_u32()).collect();
        let seen_disks: HashSet<String> = disks
            .iter()
            .map(|d| d.mount_point().to_string_lossy().into_owned())
            .collect();

        #[cfg(target_os = "windows")]
        let win_gpu_vram = platform::WinGpuVramMonitor::new();
        #[cfg(target_os = "windows")]
        let win_nvml = platform::WinNvmlMonitor::new();
        #[cfg(target_os = "windows")]
        let win_network = platform::WinNetworkMonitor::new();

        // Warmup baseline so initial CPU/disk/network diffs are meaningful on the first UI sample.
        std::thread::sleep(Duration::from_millis(120));

        Ok(Self {
            system,
            disks,
            #[cfg(not(target_os = "windows"))]
            networks,
            gpus,
            users,
            last_sample_at: Instant::now() - Duration::from_millis(120),
            seen_pids,
            seen_disks,
            has_sampled: false,
            #[cfg(target_os = "windows")]
            win_gpu_vram,
            #[cfg(target_os = "windows")]
            win_nvml,
            #[cfg(target_os = "windows")]
            win_network,
        })
    }

    pub fn host_info(&self, config_path: String) -> HostInfo {
        let cpus = self.system.cpus();
        let cpu_brand = cpus
            .first()
            .map(|c| c.brand().trim().to_string())
            .filter(|b| !b.is_empty())
            .unwrap_or_else(|| "Unknown CPU".to_string());

        let os_name = System::name().unwrap_or_else(|_| std::env::consts::OS.to_string());
        let os_version = System::long_os_version()
            .or_else(|_| System::os_version())
            .unwrap_or_else(|_| std::env::consts::OS.to_string());

        HostInfo {
            hostname: System::host_name().unwrap_or_else(|_| "localhost".to_string()),
            os_name,
            os_version,
            kernel_version: System::kernel_version().unwrap_or_else(|_| "Unknown".to_string()),
            arch: System::cpu_arch(),
            cpu_brand,
            physical_cores: System::physical_core_count().unwrap_or_else(|_| cpus.len().max(1)),
            logical_cores: cpus.len().max(1),
            is_elevated: platform::is_elevated(),
            current_pid: std::process::id(),
            config_path,
            capabilities: platform::platform_capabilities(),
        }
    }

    pub fn sample(&mut self) -> TelemetrySnapshot {
        let now = Instant::now();
        let elapsed_secs = now
            .saturating_duration_since(self.last_sample_at)
            .as_secs_f64()
            .max(0.25);
        self.last_sample_at = now;
        let zero_rates = !self.has_sampled;

        self.system.refresh_cpu_all();
        self.system.refresh_memory();
        self.system.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            base_process_refresh_kind(),
        );
        self.disks.refresh_specifics(
            true,
            DiskRefreshKind::nothing()
                .with_kind()
                .with_storage()
                .with_io_usage(),
        );
        #[cfg(not(target_os = "windows"))]
        self.networks.refresh(true);
        if let Some(gpus) = &mut self.gpus {
            gpus.refresh(true);
        }

        let total_memory = self.system.total_memory();
        let logical_cores = self.system.cpus().len().max(1);

        let mut processes = Vec::with_capacity(self.system.processes().len());
        let mut next_seen_pids = HashSet::with_capacity(self.system.processes().len());
        let mut proc_read_bps_sum: u64 = 0;
        let mut proc_write_bps_sum: u64 = 0;

        for (pid, proc_) in self.system.processes() {
            let pid_u32 = pid.as_u32();
            next_seen_pids.insert(pid_u32);
            let is_new_proc = zero_rates || !self.seen_pids.contains(&pid_u32);
            let disk = proc_.disk_usage();
            let (read_bps, write_bps) = if is_new_proc {
                (0, 0)
            } else {
                (
                    (disk.read_bytes as f64 / elapsed_secs).round() as u64,
                    (disk.written_bytes as f64 / elapsed_secs).round() as u64,
                )
            };
            proc_read_bps_sum = proc_read_bps_sum.saturating_add(read_bps);
            proc_write_bps_sum = proc_write_bps_sum.saturating_add(write_bps);

            let mem_bytes = proc_.memory();
            let memory_percent = if total_memory > 0 {
                ((mem_bytes as f64 / total_memory as f64) * 100.0) as f32
            } else {
                0.0
            };

            // sysinfo reports process CPU % summed across logical cores (0..100*cores);
            // normalize to 0..100% to match Task Manager.
            let cpu_percent = (proc_.cpu_usage() / logical_cores as f32).clamp(0.0, 100.0);

            let user = proc_.user_id().and_then(|uid| {
                self.users
                    .as_ref()
                    .and_then(|users| users.get_user_by_id(uid))
                    .map(|u| u.name().to_string())
            });

            processes.push(ProcessSummary {
                pid: pid_u32,
                parent_pid: proc_.parent().map(|p| p.as_u32()),
                name: proc_.name().to_string_lossy().into_owned(),
                exe_path: proc_.exe().map(|p| p.to_string_lossy().into_owned()),
                status: format_process_status(proc_.status()),
                cpu_percent,
                memory_bytes: mem_bytes,
                memory_percent,
                disk_read_bytes_per_sec: read_bps,
                disk_write_bytes_per_sec: write_bps,
                network_bytes_per_sec: None,
                gpu_percent: proc_.gpu_usage().map(|v| v.clamp(0.0, 100.0)),
                gpu_memory_bytes: proc_.gpu_memory(),
                user,
                priority: platform::get_process_priority(pid_u32),
                run_time_secs: proc_.run_time(),
            });
        }
        self.seen_pids = next_seen_pids;

        processes.sort_by(|a, b| {
            b.cpu_percent
                .total_cmp(&a.cpu_percent)
                .then_with(|| b.memory_bytes.cmp(&a.memory_bytes))
                .then_with(|| a.pid.cmp(&b.pid))
        });

        let cpus = self.system.cpus();
        let cpu_brand = cpus
            .first()
            .map(|c| c.brand().trim().to_string())
            .filter(|b| !b.is_empty())
            .unwrap_or_else(|| "CPU".to_string());
        let avg_freq = if cpus.is_empty() {
            0
        } else {
            cpus.iter().map(|c| c.frequency()).sum::<u64>() / cpus.len() as u64
        };
        let per_core = cpus
            .iter()
            .enumerate()
            .map(|(id, c)| CoreUsage {
                id,
                name: c.name().to_string(),
                usage_percent: c.usage().clamp(0.0, 100.0),
                frequency_mhz: c.frequency(),
            })
            .collect();

        let cpu = CpuOverview {
            total_usage_percent: self.system.global_cpu_usage().clamp(0.0, 100.0),
            brand: cpu_brand,
            physical_cores: System::physical_core_count().unwrap_or(logical_cores),
            logical_cores,
            frequency_mhz: avg_freq,
            per_core,
        };

        let used_memory = self.system.used_memory();
        let available_memory = self.system.available_memory();
        let free_memory = self.system.free_memory();
        let memory_usage_percent = if total_memory > 0 {
            ((used_memory as f64 / total_memory as f64) * 100.0).clamp(0.0, 100.0) as f32
        } else {
            0.0
        };
        let swap_total = self.system.total_swap();
        let swap_used = self.system.used_swap();
        let swap_usage_percent = if swap_total > 0 {
            ((swap_used as f64 / swap_total as f64) * 100.0).clamp(0.0, 100.0) as f32
        } else {
            0.0
        };

        let memory = MemoryOverview {
            total_bytes: total_memory,
            used_bytes: used_memory,
            available_bytes: available_memory,
            free_bytes: free_memory,
            usage_percent: memory_usage_percent,
            swap_total_bytes: swap_total,
            swap_used_bytes: swap_used,
            swap_usage_percent,
        };

        let mut next_seen_disks = HashSet::with_capacity(self.disks.len());
        let mut vol_read_sum: u64 = 0;
        let mut vol_write_sum: u64 = 0;
        let mut volumes: Vec<VolumeInfo> = self
            .disks
            .iter()
            .filter(|d| d.total_space() > 0)
            .map(|d| {
                let total = d.total_space();
                let available = d.available_space();
                let used = total.saturating_sub(available);
                let usage_percent = if total > 0 {
                    ((used as f64 / total as f64) * 100.0).clamp(0.0, 100.0) as f32
                } else {
                    0.0
                };
                let mount_point = d.mount_point().to_string_lossy().into_owned();
                let is_new_disk = zero_rates || !self.seen_disks.contains(&mount_point);
                next_seen_disks.insert(mount_point.clone());

                let io = d.usage();
                let (read_bps, write_bps) = if is_new_disk {
                    (0, 0)
                } else {
                    (
                        (io.read_bytes as f64 / elapsed_secs).round() as u64,
                        (io.written_bytes as f64 / elapsed_secs).round() as u64,
                    )
                };
                vol_read_sum = vol_read_sum.saturating_add(read_bps);
                vol_write_sum = vol_write_sum.saturating_add(write_bps);

                let raw_name = d.name().to_string_lossy().into_owned();
                let name = if raw_name.is_empty() {
                    mount_point.clone()
                } else {
                    raw_name
                };

                VolumeInfo {
                    name,
                    mount_point,
                    file_system: d.file_system().to_string_lossy().into_owned(),
                    kind: d.kind().to_string(),
                    total_bytes: total,
                    available_bytes: available,
                    used_bytes: used,
                    usage_percent,
                    is_removable: d.is_removable(),
                    read_bytes_per_sec: read_bps,
                    write_bytes_per_sec: write_bps,
                }
            })
            .collect();
        self.seen_disks = next_seen_disks;
        volumes.sort_by(|a, b| a.mount_point.cmp(&b.mount_point));

        // On virtualized disks/containers where block device counters remain 0,
        // fall back to summed per-process disk I/O throughput.
        let disk = DiskIoOverview {
            total_read_bytes_per_sec: if vol_read_sum > 0 {
                vol_read_sum
            } else {
                proc_read_bps_sum
            },
            total_write_bytes_per_sec: if vol_write_sum > 0 {
                vol_write_sum
            } else {
                proc_write_bps_sum
            },
            volumes,
        };

        #[cfg(target_os = "windows")]
        let network = self.win_network.sample(elapsed_secs, zero_rates);

        #[cfg(not(target_os = "windows"))]
        let network = {
            let mut total_rx_bps: u64 = 0;
            let mut total_tx_bps: u64 = 0;
            let mut interfaces: Vec<NetworkInterfaceStats> = self
                .networks
                .iter()
                .filter_map(|(iface_os, data)| {
                    let name = iface_os.to_string_lossy().into_owned();
                    let (rx_bps, tx_bps) = if zero_rates {
                        (0, 0)
                    } else {
                        (
                            (data.received() as f64 / elapsed_secs).round() as u64,
                            (data.transmitted() as f64 / elapsed_secs).round() as u64,
                        )
                    };
                    let total_rx = data.total_received();
                    let total_tx = data.total_transmitted();
                    let is_loopback = name == "lo" || name.starts_with("Loopback");
                    if is_loopback && total_rx == 0 && total_tx == 0 {
                        return None;
                    }
                    if !is_loopback {
                        total_rx_bps = total_rx_bps.saturating_add(rx_bps);
                        total_tx_bps = total_tx_bps.saturating_add(tx_bps);
                    }
                    Some(NetworkInterfaceStats {
                        name,
                        rx_bytes_per_sec: rx_bps,
                        tx_bytes_per_sec: tx_bps,
                        total_rx_bytes: total_rx,
                        total_tx_bytes: total_tx,
                    })
                })
                .collect();
            interfaces.sort_by(|a, b| {
                (b.rx_bytes_per_sec + b.tx_bytes_per_sec)
                    .cmp(&(a.rx_bytes_per_sec + a.tx_bytes_per_sec))
                    .then_with(|| {
                        (b.total_rx_bytes + b.total_tx_bytes)
                            .cmp(&(a.total_rx_bytes + a.total_tx_bytes))
                    })
                    .then_with(|| a.name.cmp(&b.name))
            });

            NetworkOverview {
                total_rx_bytes_per_sec: total_rx_bps,
                total_tx_bytes_per_sec: total_tx_bps,
                interfaces,
            }
        };

        #[cfg(target_os = "windows")]
        let win_vram = self
            .win_gpu_vram
            .as_mut()
            .map(|m| m.sample())
            .unwrap_or_default();
        #[cfg(target_os = "windows")]
        let win_nvml_samples = self
            .win_nvml
            .as_ref()
            .map(|m| m.sample())
            .unwrap_or_default();
        #[cfg(target_os = "linux")]
        let linux_gpu_sensors = platform::read_linux_gpu_sensors();

        let gpus = self
            .gpus
            .as_ref()
            .map(|list| {
                list.iter()
                    .map(|g| {
                        let gpu_name = g
                            .model()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .unwrap_or("Unknown GPU")
                            .to_string();

                        #[cfg(target_os = "windows")]
                        let nvml_match = {
                            let pci = g.pci();
                            let name_lc = gpu_name.to_ascii_lowercase();
                            win_nvml_samples
                                .iter()
                                .find(|s| s.pci_bus == pci.bus as u32 && s.pci_device == pci.device as u32)
                                .or_else(|| {
                                    win_nvml_samples.iter().find(|s| {
                                        !s.name.is_empty()
                                            && (name_lc.contains(&s.name.to_ascii_lowercase())
                                                || s.name.to_ascii_lowercase().contains(&name_lc))
                                    })
                                })
                                .or_else(|| {
                                    if list.len() == 1 && win_nvml_samples.len() == 1 {
                                        win_nvml_samples.first()
                                    } else {
                                        None
                                    }
                                })
                        };

                        #[cfg(target_os = "windows")]
                        let used_memory_bytes = {
                            let pci = g.pci();
                            win_vram
                                .by_pci
                                .get(&(pci.bus, pci.device, pci.function))
                                .copied()
                                .or_else(|| {
                                    if list.len() == 1 {
                                        win_vram.by_luid.values().copied().max()
                                    } else {
                                        None
                                    }
                                })
                                .or_else(|| nvml_match.and_then(|s| s.used_memory_bytes))
                                .or_else(|| g.used_memory())
                        };
                        #[cfg(not(target_os = "windows"))]
                        let used_memory_bytes = g.used_memory();

                        #[cfg(target_os = "windows")]
                        let (usage_percent, total_memory_bytes, temperature_c, fan_speed_percent, core_clock_mhz, memory_clock_mhz, power_draw_watts, power_limit_watts) = (
                            g.usage().map(|v| v.clamp(0.0, 100.0)).or_else(|| nvml_match.and_then(|s| s.usage_percent)),
                            g.total_memory().or_else(|| nvml_match.and_then(|s| s.total_memory_bytes)),
                            nvml_match.and_then(|s| s.temperature_c),
                            nvml_match.and_then(|s| s.fan_speed_percent),
                            nvml_match.and_then(|s| s.core_clock_mhz),
                            nvml_match.and_then(|s| s.memory_clock_mhz),
                            nvml_match.and_then(|s| s.power_draw_watts),
                            nvml_match.and_then(|s| s.power_limit_watts),
                        );

                        #[cfg(target_os = "linux")]
                        let (usage_percent, total_memory_bytes, temperature_c, fan_speed_percent, core_clock_mhz, memory_clock_mhz, power_draw_watts, power_limit_watts) = (
                            g.usage().map(|v| v.clamp(0.0, 100.0)),
                            g.total_memory(),
                            linux_gpu_sensors.as_ref().and_then(|s| s.temperature_c),
                            linux_gpu_sensors.as_ref().and_then(|s| s.fan_speed_percent),
                            None,
                            None,
                            linux_gpu_sensors.as_ref().and_then(|s| s.power_draw_watts),
                            None,
                        );

                        #[cfg(not(any(target_os = "windows", target_os = "linux")))]
                        let (usage_percent, total_memory_bytes, temperature_c, fan_speed_percent, core_clock_mhz, memory_clock_mhz, power_draw_watts, power_limit_watts) = (
                            g.usage().map(|v| v.clamp(0.0, 100.0)),
                            g.total_memory(),
                            None,
                            None,
                            None,
                            None,
                            None,
                            None,
                        );

                        GpuInfo {
                            name: gpu_name,
                            vendor: g
                                .vendor()
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .unwrap_or("Unknown")
                                .to_string(),
                            usage_percent,
                            used_memory_bytes,
                            total_memory_bytes,
                            temperature_c,
                            fan_speed_percent,
                            core_clock_mhz,
                            memory_clock_mhz,
                            power_draw_watts,
                            power_limit_watts,
                        }
                    })
                    .collect()
            })
            .unwrap_or_default();

        let process_count = processes.len();
        self.has_sampled = true;

        TelemetrySnapshot {
            system: SystemOverview {
                timestamp_ms: Utc::now().timestamp_millis(),
                uptime_secs: System::uptime().unwrap_or(0),
                process_count,
                cpu,
                memory,
                disk,
                network,
                gpus,
            },
            processes,
        }
    }

    pub fn process_details(&mut self, pid_u32: u32) -> Result<ProcessDetails, AppError> {
        let pid = Pid::from_u32(pid_u32);
        self.system.refresh_processes_specifics(
            ProcessesToUpdate::Some(&[pid]),
            true,
            detail_process_refresh_kind(),
        );

        let proc_ = self
            .system
            .process(pid)
            .ok_or(AppError::ProcessNotFound { pid: pid_u32 })?;

        let total_memory = self.system.total_memory();
        let logical_cores = self.system.cpus().len().max(1);
        let mem_bytes = proc_.memory();
        let memory_percent = if total_memory > 0 {
            ((mem_bytes as f64 / total_memory as f64) * 100.0) as f32
        } else {
            0.0
        };
        let disk = proc_.disk_usage();
        let user = proc_.user_id().and_then(|uid| {
            self.users
                .as_ref()
                .and_then(|users| users.get_user_by_id(uid))
                .map(|u| u.name().to_string())
        });

        let summary = ProcessSummary {
            pid: pid_u32,
            parent_pid: proc_.parent().map(|p| p.as_u32()),
            name: proc_.name().to_string_lossy().into_owned(),
            exe_path: proc_.exe().map(|p| p.to_string_lossy().into_owned()),
            status: format_process_status(proc_.status()),
            cpu_percent: (proc_.cpu_usage() / logical_cores as f32).clamp(0.0, 100.0),
            memory_bytes: mem_bytes,
            memory_percent,
            disk_read_bytes_per_sec: disk.read_bytes,
            disk_write_bytes_per_sec: disk.written_bytes,
            network_bytes_per_sec: None,
            gpu_percent: proc_.gpu_usage().map(|v| v.clamp(0.0, 100.0)),
            gpu_memory_bytes: proc_.gpu_memory(),
            user,
            priority: platform::get_process_priority(pid_u32),
            run_time_secs: proc_.run_time(),
        };

        let mut child_pids: Vec<u32> = self
            .system
            .processes()
            .values()
            .filter_map(|candidate| {
                candidate
                    .parent()
                    .filter(|parent| parent.as_u32() == pid_u32)
                    .map(|_| candidate.pid().as_u32())
            })
            .collect();
        child_pids.sort_unstable();

        let (affinity_mask, system_affinity_mask) = match platform::get_process_affinity(pid_u32) {
            Some((proc_mask, sys_mask)) => (Some(proc_mask), Some(sys_mask)),
            None => (None, None),
        };

        Ok(ProcessDetails {
            summary,
            cmd: proc_
                .cmd()
                .iter()
                .map(|s| s.to_string_lossy().into_owned())
                .collect(),
            cwd: proc_.cwd().map(|p| p.to_string_lossy().into_owned()),
            virtual_memory_bytes: proc_.virtual_memory(),
            total_read_bytes: disk.total_read_bytes,
            total_written_bytes: disk.total_written_bytes,
            start_time_epoch_secs: proc_.start_time(),
            affinity_mask,
            system_affinity_mask,
            child_pids,
        })
    }

    pub fn list_ports(&mut self) -> Result<PortsSnapshot, AppError> {
        let mut entries = platform::list_open_ports();

        let mut missing_pids: Vec<Pid> = entries
            .iter()
            .filter_map(|e| e.pid)
            .filter(|&pid| self.system.process(Pid::from_u32(pid)).is_none())
            .map(Pid::from_u32)
            .collect();
        missing_pids.sort_unstable();
        missing_pids.dedup();

        if !missing_pids.is_empty() {
            self.system.refresh_processes_specifics(
                ProcessesToUpdate::Some(&missing_pids),
                false,
                ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet),
            );
        }

        for entry in &mut entries {
            if let Some(pid) = entry.pid {
                if let Some(proc_) = self.system.process(Pid::from_u32(pid)) {
                    if entry.process_name.is_none() {
                        entry.process_name = Some(proc_.name().to_string_lossy().into_owned());
                    }
                    if entry.exe_path.is_none() {
                        entry.exe_path = proc_.exe().map(|p| p.to_string_lossy().into_owned());
                    }
                } else if pid == 4 && cfg!(target_os = "windows") && entry.process_name.is_none() {
                    entry.process_name = Some("System".to_string());
                }
            }
        }

        entries.sort_by(|a, b| {
            b.is_listening
                .cmp(&a.is_listening)
                .then_with(|| a.local_port.cmp(&b.local_port))
                .then_with(|| a.protocol.cmp(&b.protocol))
                .then_with(|| a.pid.cmp(&b.pid))
        });

        let total_count = entries.len();
        let listening_count = entries.iter().filter(|e| e.is_listening).count();
        let established_count = entries.iter().filter(|e| e.state == "ESTABLISHED").count();

        Ok(PortsSnapshot {
            timestamp_ms: Utc::now().timestamp_millis(),
            total_count,
            listening_count,
            established_count,
            entries,
        })
    }
}

fn base_process_refresh_kind() -> ProcessRefreshKind {
    ProcessRefreshKind::nothing()
        .with_memory()
        .with_cpu()
        .with_disk_usage()
        .with_exe(UpdateKind::OnlyIfNotSet)
        .with_user(UpdateKind::OnlyIfNotSet)
        .with_gpu_usage()
        .with_gpu_memory()
}

fn detail_process_refresh_kind() -> ProcessRefreshKind {
    base_process_refresh_kind()
        .with_cmd(UpdateKind::OnlyIfNotSet)
        .with_cwd(UpdateKind::OnlyIfNotSet)
}

fn format_process_status(status: ProcessStatus) -> String {
    match status {
        ProcessStatus::Run => "Running".to_string(),
        ProcessStatus::Sleep => "Sleeping".to_string(),
        ProcessStatus::Idle => "Idle".to_string(),
        ProcessStatus::Stop | ProcessStatus::Tracing => "Stopped".to_string(),
        ProcessStatus::Zombie => "Zombie".to_string(),
        ProcessStatus::Dead | ProcessStatus::UninterruptibleDiskSleep => "Disk Sleep".to_string(),
        ProcessStatus::Suspended | ProcessStatus::Parked | ProcessStatus::LockBlocked => {
            "Suspended".to_string()
        }
        ProcessStatus::Wakekill | ProcessStatus::Waking => "Waking".to_string(),
        ProcessStatus::Unknown(_) => "Unknown".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sample_collects_host_and_current_process() {
        let mut monitor = SystemMonitor::new().expect("create SystemMonitor");
        let host = monitor.host_info("/tmp/config.json".to_string());
        assert!(host.logical_cores >= 1);
        assert_eq!(host.current_pid, std::process::id());

        let snapshot = monitor.sample();
        assert!(!snapshot.processes.is_empty());
        assert!((0.0..=100.0).contains(&snapshot.system.cpu.total_usage_percent));
        assert!(snapshot.system.memory.total_bytes > 0);
        assert!(snapshot
            .processes
            .iter()
            .any(|p| p.pid == std::process::id()));

        let details = monitor
            .process_details(std::process::id())
            .expect("inspect current process");
        assert_eq!(details.summary.pid, std::process::id());
    }

    #[test]
    fn list_ports_enriches_active_tcp_listener_with_process_name() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").expect("bind listener");
        let port = listener.local_addr().expect("local addr").port();

        let mut monitor = SystemMonitor::new().expect("create SystemMonitor");
        let snapshot = monitor.list_ports().expect("list ports");
        assert_eq!(snapshot.total_count, snapshot.entries.len());

        let found = snapshot
            .entries
            .iter()
            .find(|e| e.local_port == port && e.state == "LISTEN")
            .expect("listener present in snapshot");
        assert_eq!(found.pid, Some(std::process::id()));
        assert!(found.process_name.is_some());
        assert!(found.is_listening);
        assert!(found.is_loopback);
        drop(listener);
    }
}

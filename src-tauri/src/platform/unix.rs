use crate::error::AppError;
use crate::models::{PlatformCapabilities, ProcessActionResult, ProcessPriority};

pub fn platform_capabilities() -> PlatformCapabilities {
    PlatformCapabilities {
        can_set_priority: true,
        can_set_affinity: cfg!(target_os = "linux"),
        supports_graceful_close: true,
        supports_per_process_gpu: false,
        supports_per_process_network: false,
        notes: vec![
            if cfg!(target_os = "linux") {
                "Raising process priority (negative nice values) requires root or CAP_SYS_NICE."
                    .to_string()
            } else {
                "macOS supports process priority (nice) adjustments; hard CPU core affinity pinning is not exposed by macOS."
                    .to_string()
            },
        ],
    }
}

pub fn is_elevated() -> bool {
    unsafe { libc::geteuid() == 0 }
}

pub fn get_process_priority(pid: u32) -> Option<ProcessPriority> {
    if pid == 0 {
        return None;
    }

    #[cfg(target_os = "linux")]
    {
        if let Some(nice) = read_linux_nice(pid) {
            return Some(nice_to_priority(nice));
        }
        None
    }

    #[cfg(not(target_os = "linux"))]
    {
        let nice = unsafe { libc::getpriority(libc::PRIO_PROCESS, pid as libc::id_t) };
        if nice == -1 {
            let err = std::io::Error::last_os_error();
            if err.raw_os_error().unwrap_or(0) != 0 {
                return None;
            }
        }
        Some(nice_to_priority(nice))
    }
}

#[cfg(target_os = "linux")]
fn read_linux_nice(pid: u32) -> Option<i32> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    let rparen = stat.rfind(')')?;
    let rest = stat.get(rparen + 2..)?;
    let mut fields = rest.split_ascii_whitespace();
    fields.nth(16)?.parse::<i32>().ok()
}

fn nice_to_priority(nice: i32) -> ProcessPriority {
    if nice >= 15 {
        ProcessPriority::Idle
    } else if nice >= 5 {
        ProcessPriority::BelowNormal
    } else if nice >= -4 {
        ProcessPriority::Normal
    } else if nice >= -12 {
        ProcessPriority::AboveNormal
    } else {
        ProcessPriority::High
    }
}

pub fn set_process_priority(
    pid: u32,
    priority: ProcessPriority,
) -> Result<ProcessActionResult, AppError> {
    if !priority.is_user_settable() {
        return Err(AppError::InvalidInput {
            message: "Realtime scheduling priority is intentionally disabled to prevent system lockups."
                .to_string(),
        });
    }

    if pid == 0 || pid == 1 {
        return Err(AppError::ProtectedProcess {
            pid,
            reason: "Init/kernel process priority cannot be modified.".to_string(),
        });
    }

    let target_nice = match priority {
        ProcessPriority::Idle => 19,
        ProcessPriority::BelowNormal => 10,
        ProcessPriority::Normal => 0,
        ProcessPriority::AboveNormal => -5,
        ProcessPriority::High => -10,
        ProcessPriority::Realtime => unreachable!(),
    };

    let rc = unsafe { libc::setpriority(libc::PRIO_PROCESS, pid as libc::id_t, target_nice) };
    if rc != 0 {
        let err = std::io::Error::last_os_error();
        return Err(map_unix_error(pid, "adjust priority of", err));
    }

    Ok(ProcessActionResult {
        pid,
        action: "set_priority".to_string(),
        message: format!(
            "Priority for PID {pid} updated to {} (nice {target_nice}).",
            priority.label()
        ),
        new_priority: Some(priority),
    })
}

pub fn get_process_affinity(pid: u32) -> Option<(u64, u64)> {
    #[cfg(target_os = "linux")]
    {
        if pid == 0 {
            return None;
        }
        unsafe {
            let mut set: libc::cpu_set_t = std::mem::zeroed();
            let size = std::mem::size_of::<libc::cpu_set_t>();
            if libc::sched_getaffinity(pid as libc::pid_t, size, &mut set) != 0 {
                return None;
            }
            let mut proc_mask: u64 = 0;
            for cpu in 0..64usize {
                if libc::CPU_ISSET(cpu, &set) {
                    proc_mask |= 1u64 << cpu;
                }
            }
            let online = std::thread::available_parallelism()
                .map(|n| n.get())
                .unwrap_or(1)
                .min(64);
            let sys_mask = if online >= 64 {
                u64::MAX
            } else {
                (1u64 << online) - 1
            };
            Some((proc_mask, sys_mask))
        }
    }

    #[cfg(not(target_os = "linux"))]
    {
        let _ = pid;
        None
    }
}

pub fn set_process_affinity(pid: u32, affinity_mask: u64) -> Result<ProcessActionResult, AppError> {
    if pid == 0 || pid == 1 {
        return Err(AppError::ProtectedProcess {
            pid,
            reason: "Init/kernel process CPU affinity cannot be modified.".to_string(),
        });
    }
    if affinity_mask == 0 {
        return Err(AppError::InvalidInput {
            message: "CPU affinity mask must include at least one logical core.".to_string(),
        });
    }

    #[cfg(target_os = "linux")]
    {
        let online = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1)
            .min(64);
        unsafe {
            let mut set: libc::cpu_set_t = std::mem::zeroed();
            libc::CPU_ZERO(&mut set);
            let mut set_count = 0usize;
            for cpu in 0..online {
                if (affinity_mask & (1u64 << cpu)) != 0 {
                    libc::CPU_SET(cpu, &mut set);
                    set_count += 1;
                }
            }
            if set_count == 0 {
                return Err(AppError::InvalidInput {
                    message: format!(
                        "Requested affinity mask 0x{affinity_mask:X} includes no valid online cores (0..{online})."
                    ),
                });
            }

            let size = std::mem::size_of::<libc::cpu_set_t>();
            if libc::sched_setaffinity(pid as libc::pid_t, size, &set) != 0 {
                let err = std::io::Error::last_os_error();
                return Err(map_unix_error(pid, "set CPU affinity for", err));
            }
        }

        Ok(ProcessActionResult {
            pid,
            action: "set_affinity".to_string(),
            message: format!("CPU affinity for PID {pid} updated to mask 0x{affinity_mask:X}."),
            new_priority: None,
        })
    }

    #[cfg(not(target_os = "linux"))]
    {
        Err(AppError::UnsupportedOperation {
            message: "CPU core affinity pinning is not exposed by macOS.".to_string(),
            hint: "Use process priority adjustments on macOS, or run on Windows / Linux for per-core affinity masks."
                .to_string(),
        })
    }
}

pub fn terminate_process(pid: u32, force: bool) -> Result<ProcessActionResult, AppError> {
    if pid == 0 || pid == 1 {
        return Err(AppError::ProtectedProcess {
            pid,
            reason: "PID 0 / PID 1 cannot be terminated.".to_string(),
        });
    }

    if pid == std::process::id() {
        return Err(AppError::ProtectedProcess {
            pid,
            reason: "Better Task Manager cannot terminate its own process from inside the app."
                .to_string(),
        });
    }

    let signal = if force { libc::SIGKILL } else { libc::SIGTERM };
    let rc = unsafe { libc::kill(pid as libc::pid_t, signal) };
    if rc != 0 {
        let err = std::io::Error::last_os_error();
        return Err(map_unix_error(pid, "terminate", err));
    }

    Ok(ProcessActionResult {
        pid,
        action: if force { "force_kill" } else { "graceful_close" }.to_string(),
        message: if force {
            format!("Sent SIGKILL to PID {pid}.")
        } else {
            format!("Sent SIGTERM to PID {pid} for graceful shutdown.")
        },
        new_priority: None,
    })
}

fn map_unix_error(pid: u32, verb: &str, err: std::io::Error) -> AppError {
    match err.raw_os_error() {
        Some(libc::EPERM) | Some(libc::EACCES) => AppError::PermissionDenied {
            message: format!("Permission denied attempting to {verb} PID {pid} ({err})."),
            hint: "Modifying another user's process or raising priority (negative nice) requires root privileges or CAP_SYS_NICE."
                .to_string(),
        },
        Some(libc::ESRCH) => AppError::ProcessNotFound { pid },
        code => AppError::OsError {
            message: format!("Failed to {verb} PID {pid}: {err}"),
            code,
        },
    }
}

pub fn list_open_ports() -> Vec<crate::models::PortEntry> {
    #[cfg(target_os = "linux")]
    {
        linux_ports::list_open_ports()
    }

    #[cfg(not(target_os = "linux"))]
    {
        macos_ports::list_open_ports()
    }
}

#[cfg(target_os = "linux")]
mod linux_ports {
    use std::collections::HashMap;
    use std::fs;
    use std::net::{Ipv4Addr, Ipv6Addr};

    use crate::models::{PortEntry, PortProtocol};
    use crate::platform::{is_loopback_address, service_hint_for_port};

    pub fn list_open_ports() -> Vec<PortEntry> {
        let inode_to_pid = build_socket_inode_map();
        let mut entries = Vec::new();
        entries.extend(parse_proc_net(
            "/proc/net/tcp",
            PortProtocol::Tcp,
            false,
            &inode_to_pid,
        ));
        entries.extend(parse_proc_net(
            "/proc/net/tcp6",
            PortProtocol::Tcp6,
            false,
            &inode_to_pid,
        ));
        entries.extend(parse_proc_net(
            "/proc/net/udp",
            PortProtocol::Udp,
            true,
            &inode_to_pid,
        ));
        entries.extend(parse_proc_net(
            "/proc/net/udp6",
            PortProtocol::Udp6,
            true,
            &inode_to_pid,
        ));
        entries
    }

    fn build_socket_inode_map() -> HashMap<u64, u32> {
        let mut map = HashMap::new();
        let Ok(proc_dir) = fs::read_dir("/proc") else {
            return map;
        };
        for proc_entry in proc_dir.flatten() {
            let file_name = proc_entry.file_name();
            let Some(pid_str) = file_name.to_str() else {
                continue;
            };
            let Ok(pid) = pid_str.parse::<u32>() else {
                continue;
            };
            let fd_path = proc_entry.path().join("fd");
            let Ok(fds) = fs::read_dir(fd_path) else {
                continue;
            };
            for fd_entry in fds.flatten() {
                let Ok(link) = fs::read_link(fd_entry.path()) else {
                    continue;
                };
                if let Some(s) = link.to_str() {
                    if let Some(rest) = s.strip_prefix("socket:[") {
                        if let Some(inode_str) = rest.strip_suffix(']') {
                            if let Ok(inode) = inode_str.parse::<u64>() {
                                map.entry(inode).or_insert(pid);
                            }
                        }
                    }
                }
            }
        }
        map
    }

    fn parse_proc_net(
        path: &str,
        protocol: PortProtocol,
        is_udp: bool,
        inode_to_pid: &HashMap<u64, u32>,
    ) -> Vec<PortEntry> {
        let Ok(content) = fs::read_to_string(path) else {
            return Vec::new();
        };
        let is_v6 = matches!(protocol, PortProtocol::Tcp6 | PortProtocol::Udp6);
        let mut out = Vec::new();

        for line in content.lines().skip(1) {
            let cols: Vec<&str> = line.split_ascii_whitespace().collect();
            if cols.len() < 10 {
                continue;
            }
            let Some((local_addr, local_port)) = parse_endpoint(cols[1], is_v6) else {
                continue;
            };
            let remote_parsed = parse_endpoint(cols[2], is_v6);
            let state = if is_udp {
                "BOUND".to_string()
            } else {
                map_linux_tcp_state(cols[3]).to_string()
            };
            let is_listening = is_udp || state == "LISTEN";

            let (remote_address, remote_port) = if is_udp {
                (None, None)
            } else if let Some((rem_addr, rem_port)) = remote_parsed {
                let unspec = rem_port == 0 && (rem_addr == "0.0.0.0" || rem_addr == "::");
                if state == "LISTEN" || unspec {
                    (None, None)
                } else {
                    (Some(rem_addr), Some(rem_port))
                }
            } else {
                (None, None)
            };

            let inode = cols[9].parse::<u64>().ok();
            let pid = inode.and_then(|ino| inode_to_pid.get(&ino).copied());
            let is_loopback = is_loopback_address(&local_addr);
            let service_hint = service_hint_for_port(local_port).map(|s| s.to_string());

            out.push(PortEntry {
                protocol,
                local_address: local_addr,
                local_port,
                remote_address,
                remote_port,
                state,
                pid,
                process_name: None,
                exe_path: None,
                is_listening,
                is_loopback,
                service_hint,
            });
        }

        out
    }

    fn parse_endpoint(raw: &str, is_v6: bool) -> Option<(String, u16)> {
        let (addr_hex, port_hex) = raw.split_once(':')?;
        let port = u16::from_str_radix(port_hex, 16).ok()?;
        let addr = if is_v6 {
            if addr_hex.len() != 32 {
                return None;
            }
            let mut bytes = [0u8; 16];
            for i in 0..4 {
                let word = u32::from_str_radix(&addr_hex[i * 8..(i + 1) * 8], 16).ok()?;
                bytes[i * 4..(i + 1) * 4].copy_from_slice(&word.to_ne_bytes());
            }
            Ipv6Addr::from(bytes).to_string()
        } else {
            let raw_u32 = u32::from_str_radix(addr_hex, 16).ok()?;
            Ipv4Addr::from(raw_u32.to_ne_bytes()).to_string()
        };
        Some((addr, port))
    }

    fn map_linux_tcp_state(code: &str) -> &'static str {
        match code {
            "01" => "ESTABLISHED",
            "02" => "SYN_SENT",
            "03" => "SYN_RCVD",
            "04" => "FIN_WAIT1",
            "05" => "FIN_WAIT2",
            "06" => "TIME_WAIT",
            "07" => "CLOSED",
            "08" => "CLOSE_WAIT",
            "09" => "LAST_ACK",
            "0A" => "LISTEN",
            "0B" => "CLOSING",
            _ => "UNKNOWN",
        }
    }
}

#[cfg(not(target_os = "linux"))]
mod macos_ports {
    use std::process::Command;

    use crate::models::{PortEntry, PortProtocol};
    use crate::platform::{is_loopback_address, service_hint_for_port};

    pub fn list_open_ports() -> Vec<PortEntry> {
        let Ok(output) = Command::new("lsof")
            .args(["-nP", "-iTCP", "-iUDP"])
            .output()
        else {
            return Vec::new();
        };
        if !output.status.success() {
            return Vec::new();
        }
        let stdout = String::from_utf8_lossy(&output.stdout);
        let mut entries = Vec::new();

        for line in stdout.lines().skip(1) {
            let cols: Vec<&str> = line.split_ascii_whitespace().collect();
            if cols.len() < 9 {
                continue;
            }
            let pid = cols[1].parse::<u32>().ok();
            let proc_name = Some(cols[0].to_string());
            let ip_ver = cols[4];
            let proto_raw = cols[7];
            let is_v6 = ip_ver.contains('6');
            let is_udp = proto_raw.eq_ignore_ascii_case("UDP");
            let protocol = match (is_udp, is_v6) {
                (false, false) => PortProtocol::Tcp,
                (false, true) => PortProtocol::Tcp6,
                (true, false) => PortProtocol::Udp,
                (true, true) => PortProtocol::Udp6,
            };

            let name_field = cols[8];
            let (local_part, remote_part) = name_field
                .split_once("->")
                .map(|(l, r)| (l, Some(r)))
                .unwrap_or((name_field, None));
            let Some((local_addr, local_port)) = split_host_port(local_part) else {
                continue;
            };
            let remote_parsed = remote_part.and_then(split_host_port);

            let state = if is_udp {
                "BOUND".to_string()
            } else {
                cols.get(9)
                    .map(|s| s.trim_matches(|c| c == '(' || c == ')').to_ascii_uppercase())
                    .unwrap_or_else(|| "UNKNOWN".to_string())
            };
            let is_listening = is_udp || state == "LISTEN";
            let (remote_address, remote_port) = if is_listening {
                (None, None)
            } else if let Some((ra, rp)) = remote_parsed {
                (Some(ra), Some(rp))
            } else {
                (None, None)
            };

            let is_loopback = is_loopback_address(&local_addr);
            entries.push(PortEntry {
                protocol,
                local_address: local_addr,
                local_port,
                remote_address,
                remote_port,
                state,
                pid,
                process_name: proc_name,
                exe_path: None,
                is_listening,
                is_loopback,
                service_hint: service_hint_for_port(local_port).map(|s| s.to_string()),
            });
        }

        entries
    }

    fn split_host_port(raw: &str) -> Option<(String, u16)> {
        let (host, port_str) = raw.rsplit_once(':')?;
        let port = port_str.parse::<u16>().ok()?;
        let cleaned = host.trim_matches(|c| c == '[' || c == ']');
        let addr = if cleaned == "*" {
            "0.0.0.0".to_string()
        } else {
            cleaned.to_string()
        };
        Some((addr, port))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::TcpListener;

    #[test]
    fn lists_bound_tcp_listener_with_current_pid() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let port = listener.local_addr().expect("local addr").port();

        let ports = list_open_ports();
        let found = ports.iter().find(|p| p.local_port == port && p.state == "LISTEN");
        assert!(found.is_some(), "expected to find listening port {port}");
        let entry = found.unwrap();
        assert!(entry.is_listening);
        assert!(entry.is_loopback);
        assert_eq!(entry.pid, Some(std::process::id()));
        drop(listener);
    }
}

pub fn copy_to_clipboard(text: &str) -> Result<(), AppError> {
    use std::io::Write;
    use std::process::{Command, Stdio};

    #[cfg(target_os = "macos")]
    let candidates: &[(&str, &[&str])] = &[("pbcopy", &[])];
    #[cfg(not(target_os = "macos"))]
    let candidates: &[(&str, &[&str])] = &[
        ("wl-copy", &[]),
        ("xclip", &["-selection", "clipboard"]),
        ("xsel", &["--clipboard", "--input"]),
    ];

    for (cmd, args) in candidates {
        let Ok(mut child) = Command::new(cmd)
            .args(*args)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
        else {
            continue;
        };
        if let Some(mut stdin) = child.stdin.take() {
            if stdin.write_all(text.as_bytes()).is_err() {
                let _ = child.wait();
                continue;
            }
        }
        if let Ok(status) = child.wait() {
            if status.success() {
                return Ok(());
            }
        }
    }

    Err(AppError::OsError {
        message: "No system clipboard utility (pbcopy / wl-copy / xclip / xsel) succeeded."
            .to_string(),
        code: None,
    })
}

// ---------------------------------------------------------------------------
// Startup Apps Manager (Linux XDG Autostart / macOS LaunchAgents)
// ---------------------------------------------------------------------------

pub fn list_startup_entries() -> Result<crate::models::StartupSnapshot, AppError> {
    use chrono::Utc;
    use crate::models::{StartupEntry, StartupScope, StartupSnapshot, StartupSource};
    use std::path::PathBuf;

    let mut entries: Vec<StartupEntry> = Vec::new();
    let home = std::env::var_os("HOME").map(PathBuf::from);

    #[cfg(target_os = "macos")]
    {
        let mut dirs: Vec<(PathBuf, StartupSource, StartupScope, bool)> = Vec::new();
        if let Some(h) = &home {
            dirs.push((
                h.join("Library/LaunchAgents"),
                StartupSource::LaunchAgent,
                StartupScope::CurrentUser,
                false,
            ));
        }
        dirs.push((
            PathBuf::from("/Library/LaunchAgents"),
            StartupSource::LaunchAgent,
            StartupScope::AllUsers,
            !is_elevated(),
        ));

        for (dir, source, scope, req_elev) in dirs {
            let Ok(rd) = std::fs::read_dir(&dir) else {
                continue;
            };
            for item in rd.flatten() {
                let path = item.path();
                if path.extension().and_then(|e| e.to_str()) != Some("plist") {
                    continue;
                }
                let file_name = item.file_name().to_string_lossy().into_owned();
                let name = file_name.trim_end_matches(".plist").to_string();
                let content = std::fs::read_to_string(&path).unwrap_or_default();
                let disabled = content.contains("<key>Disabled</key>")
                    && content.contains("<true/>");
                let enabled = !disabled;
                let cmd = path.to_string_lossy().into_owned();
                entries.push(StartupEntry {
                    id: format!("{}::{file_name}", source.as_key()),
                    publisher: crate::platform::infer_publisher(Some(&cmd), &name),
                    impact: crate::platform::estimate_startup_impact(&name, &cmd, enabled),
                    name,
                    command: cmd.clone(),
                    executable_path: Some(cmd),
                    location: dir.to_string_lossy().into_owned(),
                    source,
                    scope,
                    enabled,
                    exists_on_disk: path.exists(),
                    requires_elevation: req_elev,
                });
            }
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        let mut dirs: Vec<(PathBuf, StartupSource, StartupScope, bool)> = Vec::new();
        if let Some(h) = &home {
            let xdg = std::env::var_os("XDG_CONFIG_HOME")
                .map(PathBuf::from)
                .unwrap_or_else(|| h.join(".config"));
            dirs.push((
                xdg.join("autostart"),
                StartupSource::XdgAutostartUser,
                StartupScope::CurrentUser,
                false,
            ));
        }
        dirs.push((
            PathBuf::from("/etc/xdg/autostart"),
            StartupSource::XdgAutostartSystem,
            StartupScope::AllUsers,
            !is_elevated(),
        ));

        for (dir, source, scope, req_elev) in dirs {
            let Ok(rd) = std::fs::read_dir(&dir) else {
                continue;
            };
            for item in rd.flatten() {
                let path = item.path();
                if path.extension().and_then(|e| e.to_str()) != Some("desktop") {
                    continue;
                }
                let file_name = item.file_name().to_string_lossy().into_owned();
                let Ok(content) = std::fs::read_to_string(&path) else {
                    continue;
                };
                let (name, command, hidden, gnome_enabled) = parse_desktop_entry(&content, &file_name);
                let enabled = !hidden && gnome_enabled;
                let exe_path = crate::platform::parse_startup_command(&command);
                let exists_on_disk = exe_path
                    .as_deref()
                    .map(|p| std::path::Path::new(p).exists() || !p.contains('/'))
                    .unwrap_or(true);
                entries.push(StartupEntry {
                    id: format!("{}::{file_name}", source.as_key()),
                    publisher: crate::platform::infer_publisher(exe_path.as_deref(), &name),
                    impact: crate::platform::estimate_startup_impact(&name, &command, enabled),
                    name,
                    command,
                    executable_path: exe_path,
                    location: dir.to_string_lossy().into_owned(),
                    source,
                    scope,
                    enabled,
                    exists_on_disk,
                    requires_elevation: req_elev,
                });
            }
        }
    }

    entries.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
    let enabled_count = entries.iter().filter(|e| e.enabled).count();
    let total_count = entries.len();

    Ok(StartupSnapshot {
        timestamp_ms: Utc::now().timestamp_millis(),
        total_count,
        enabled_count,
        disabled_count: total_count.saturating_sub(enabled_count),
        entries,
    })
}

#[cfg(not(target_os = "macos"))]
fn parse_desktop_entry(content: &str, file_name: &str) -> (String, String, bool, bool) {
    let mut name = file_name.trim_end_matches(".desktop").to_string();
    let mut exec = String::new();
    let mut hidden = false;
    let mut gnome_enabled = true;
    let mut in_desktop_entry = false;

    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with('[') && trimmed.ends_with(']') {
            in_desktop_entry = trimmed == "[Desktop Entry]";
            continue;
        }
        if !in_desktop_entry || trimmed.starts_with('#') {
            continue;
        }
        if let Some((k, v)) = trimmed.split_once('=') {
            match k.trim() {
                "Name" => name = v.trim().to_string(),
                "Exec" => exec = v.trim().to_string(),
                "Hidden" => hidden = v.trim().eq_ignore_ascii_case("true"),
                "X-GNOME-Autostart-enabled" => {
                    gnome_enabled = !v.trim().eq_ignore_ascii_case("false");
                }
                _ => {}
            }
        }
    }
    (name, exec, hidden, gnome_enabled)
}

pub fn set_startup_entry_enabled(
    id: &str,
    enabled: bool,
) -> Result<crate::models::StartupEntry, AppError> {
    let (source_key, file_name) = id.split_once("::").ok_or_else(|| AppError::InvalidInput {
        message: format!("Invalid startup entry ID '{id}'."),
    })?;
    let source = crate::models::StartupSource::from_key(source_key).ok_or_else(|| {
        AppError::InvalidInput {
            message: format!("Unknown startup source '{source_key}'."),
        }
    })?;

    if matches!(source, crate::models::StartupSource::XdgAutostartSystem) && !is_elevated() {
        return Err(AppError::PermissionDenied {
            message: format!("Root privileges are required to modify system startup entry '{file_name}'."),
            hint: "Re-run Better Task Manager with elevated permissions to edit /etc/xdg/autostart.".to_string(),
        });
    }

    #[cfg(not(target_os = "macos"))]
    {
        use std::path::PathBuf;
        let dir = match source {
            crate::models::StartupSource::XdgAutostartUser => {
                let xdg = std::env::var_os("XDG_CONFIG_HOME")
                    .map(PathBuf::from)
                    .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
                    .ok_or_else(|| AppError::OsError {
                        message: "Cannot resolve user autostart directory.".to_string(),
                        code: None,
                    })?;
                xdg.join("autostart")
            }
            crate::models::StartupSource::XdgAutostartSystem => PathBuf::from("/etc/xdg/autostart"),
            _ => {
                return Err(AppError::UnsupportedOperation {
                    message: format!("Startup source '{source_key}' is not supported on this OS."),
                    hint: "Select an XDG autostart entry.".to_string(),
                });
            }
        };
        let path = dir.join(file_name);
        let raw = std::fs::read_to_string(&path).map_err(|err| AppError::OsError {
            message: format!("Failed to read startup entry {}: {err}", path.display()),
            code: err.raw_os_error(),
        })?;
        let mut updated_lines: Vec<String> = Vec::new();
        let mut wrote_flag = false;
        for line in raw.lines() {
            if line.trim_start().starts_with("X-GNOME-Autostart-enabled=") {
                updated_lines.push(format!("X-GNOME-Autostart-enabled={enabled}"));
                wrote_flag = true;
            } else {
                updated_lines.push(line.to_string());
            }
        }
        if !wrote_flag {
            updated_lines.push(format!("X-GNOME-Autostart-enabled={enabled}"));
        }
        let mut content = updated_lines.join("\n");
        content.push('\n');
        std::fs::write(&path, content).map_err(|err| {
            if err.kind() == std::io::ErrorKind::PermissionDenied {
                AppError::PermissionDenied {
                    message: format!("Permission denied writing {}.", path.display()),
                    hint: "Elevate privileges to modify this startup entry.".to_string(),
                }
            } else {
                AppError::OsError {
                    message: format!("Failed to update {}: {err}", path.display()),
                    code: err.raw_os_error(),
                }
            }
        })?;
    }

    #[cfg(target_os = "macos")]
    {
        return Err(AppError::UnsupportedOperation {
            message: format!("Toggling macOS LaunchAgent '{file_name}' is not supported yet."),
            hint: "Use `launchctl` to enable or disable LaunchAgents.".to_string(),
        });
    }

    #[cfg(not(target_os = "macos"))]
    {
        let snapshot = list_startup_entries()?;
        snapshot
            .entries
            .into_iter()
            .find(|e| e.id == id)
            .ok_or_else(|| AppError::InvalidInput {
                message: format!("Startup entry '{id}' was not found after update."),
            })
    }
}

// ---------------------------------------------------------------------------
// Services Manager (Linux systemd best-effort)
// ---------------------------------------------------------------------------

pub fn list_services() -> Result<crate::models::ServicesSnapshot, AppError> {
    use chrono::Utc;
    use crate::models::{ServiceEntry, ServiceStartupType, ServiceState, ServicesSnapshot};
    use std::process::Command;

    let mut entries: Vec<ServiceEntry> = Vec::new();

    #[cfg(target_os = "linux")]
    {
        if let Ok(output) = Command::new("systemctl")
            .args([
                "list-units",
                "--type=service",
                "--all",
                "--no-pager",
                "--no-legend",
                "--plain",
            ])
            .output()
        {
            if output.status.success() {
                let stdout = String::from_utf8_lossy(&output.stdout);
                for line in stdout.lines() {
                    let parts: Vec<&str> = line.split_whitespace().collect();
                    if parts.len() < 4 {
                        continue;
                    }
                    let unit = parts[0].to_string();
                    let active = parts[2];
                    let sub = parts[3];
                    let desc = if parts.len() > 4 {
                        Some(parts[4..].join(" "))
                    } else {
                        None
                    };
                    let state = match (active, sub) {
                        ("active", "running") => ServiceState::Running,
                        ("activating", _) => ServiceState::StartPending,
                        ("deactivating", _) => ServiceState::StopPending,
                        ("inactive", _) | ("failed", _) => ServiceState::Stopped,
                        _ => ServiceState::Unknown,
                    };
                    let display = unit.trim_end_matches(".service").to_string();
                    entries.push(ServiceEntry {
                        can_stop: matches!(state, ServiceState::Running),
                        is_protected: matches!(
                            display.as_str(),
                            "dbus" | "systemd-journald" | "systemd-logind"
                        ),
                        name: unit,
                        display_name: display,
                        description: desc,
                        state,
                        startup_type: ServiceStartupType::Unknown,
                        pid: None,
                        binary_path: None,
                        account: None,
                    });
                }
            }
        }
    }

    entries.sort_by(|a, b| {
        a.display_name
            .to_ascii_lowercase()
            .cmp(&b.display_name.to_ascii_lowercase())
    });
    let running_count = entries
        .iter()
        .filter(|e| matches!(e.state, ServiceState::Running))
        .count();
    let stopped_count = entries
        .iter()
        .filter(|e| matches!(e.state, ServiceState::Stopped))
        .count();

    Ok(ServicesSnapshot {
        timestamp_ms: Utc::now().timestamp_millis(),
        total_count: entries.len(),
        running_count,
        stopped_count,
        entries,
    })
}

pub fn control_service(
    service_name: &str,
    action: crate::models::ServiceAction,
) -> Result<crate::models::ServiceActionResult, AppError> {
    use crate::models::{ServiceAction, ServiceActionResult, ServiceState};
    use std::process::Command;

    let verb = match action {
        ServiceAction::Start => "start",
        ServiceAction::Stop => "stop",
        ServiceAction::Restart => "restart",
    };

    #[cfg(target_os = "linux")]
    {
        let output = Command::new("systemctl")
            .args([verb, service_name])
            .output()
            .map_err(|err| AppError::UnsupportedOperation {
                message: format!("Failed to invoke systemctl: {err}"),
                hint: "systemd is required to control services on Linux.".to_string(),
            })?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            let lc = stderr.to_ascii_lowercase();
            if lc.contains("access denied")
                || lc.contains("interactive authentication")
                || lc.contains("permission")
            {
                return Err(AppError::PermissionDenied {
                    message: format!("Permission denied to {verb} service '{service_name}'."),
                    hint: "Re-run with root privileges to control system services.".to_string(),
                });
            }
            return Err(AppError::OsError {
                message: if stderr.is_empty() {
                    format!("systemctl {verb} {service_name} failed.")
                } else {
                    stderr
                },
                code: output.status.code(),
            });
        }
        let new_state = match action {
            ServiceAction::Stop => ServiceState::Stopped,
            ServiceAction::Start | ServiceAction::Restart => ServiceState::Running,
        };
        Ok(ServiceActionResult {
            service_name: service_name.to_string(),
            action: verb.to_string(),
            new_state,
            new_startup_type: None,
            message: format!("Service '{service_name}' {verb} command succeeded."),
        })
    }

    #[cfg(not(target_os = "linux"))]
    {
        let _ = service_name;
        Err(AppError::UnsupportedOperation {
            message: format!("Service control ({verb}) is not supported on this OS."),
            hint: "Service management is primarily supported on Windows and systemd-based Linux.".to_string(),
        })
    }
}

pub fn set_service_startup_type(
    service_name: &str,
    startup_type: crate::models::ServiceStartupType,
) -> Result<crate::models::ServiceActionResult, AppError> {
    use crate::models::{ServiceActionResult, ServiceStartupType, ServiceState};
    use std::process::Command;

    #[cfg(target_os = "linux")]
    {
        let verb = match startup_type {
            ServiceStartupType::Automatic | ServiceStartupType::AutomaticDelayed => "enable",
            ServiceStartupType::Manual => "disable",
            ServiceStartupType::Disabled => "mask",
            ServiceStartupType::System | ServiceStartupType::Unknown => {
                return Err(AppError::InvalidInput {
                    message: "Selected startup type cannot be applied by the user.".to_string(),
                });
            }
        };
        let output = Command::new("systemctl")
            .args([verb, service_name])
            .output()
            .map_err(|err| AppError::UnsupportedOperation {
                message: format!("Failed to invoke systemctl: {err}"),
                hint: "systemd is required to change service startup types on Linux.".to_string(),
            })?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(AppError::PermissionDenied {
                message: if stderr.is_empty() {
                    format!("Permission denied updating startup type for '{service_name}'.")
                } else {
                    stderr
                },
                hint: "Re-run with root privileges to configure systemd units.".to_string(),
            });
        }
        Ok(ServiceActionResult {
            service_name: service_name.to_string(),
            action: "set_startup_type".to_string(),
            new_state: ServiceState::Unknown,
            new_startup_type: Some(startup_type),
            message: format!("Updated startup configuration for '{service_name}'."),
        })
    }

    #[cfg(not(target_os = "linux"))]
    {
        let _ = (service_name, startup_type);
        Err(AppError::UnsupportedOperation {
            message: "Changing service startup types is not supported on this OS.".to_string(),
            hint: "Service management is primarily supported on Windows and systemd-based Linux.".to_string(),
        })
    }
}

pub fn send_desktop_notification(title: &str, body: &str) {
    use std::process::{Command, Stdio};

    #[cfg(target_os = "macos")]
    {
        let escaped_title = title.replace('\\', "\\\\").replace('"', "\\\"");
        let escaped_body = body.replace('\\', "\\\\").replace('"', "\\\"");
        let script = format!("display notification \"{escaped_body}\" with title \"{escaped_title}\"");
        let _ = Command::new("osascript")
            .args(["-e", &script])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = Command::new("notify-send")
            .args([title, body])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn();
    }
}

// ---------------------------------------------------------------------------
// v0.5.0 Platform Helpers (Unix)
// ---------------------------------------------------------------------------

pub fn launch_elevated_self() -> Result<(), AppError> {
    Err(AppError::UnsupportedOperation {
        message: "One-click UAC elevation is only available on Windows.".to_string(),
        hint: "On Linux/macOS, restart the app using your desktop polkit/sudo launcher if elevated permissions are needed.".to_string(),
    })
}

pub fn open_external_url(url: &str) -> Result<(), AppError> {
    use std::process::{Command, Stdio};

    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err(AppError::InvalidInput {
            message: "Only http:// and https:// URLs can be opened externally.".to_string(),
        });
    }

    #[cfg(target_os = "macos")]
    let opener = "open";
    #[cfg(not(target_os = "macos"))]
    let opener = "xdg-open";

    Command::new(opener)
        .arg(trimmed)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|err| AppError::OsError {
            message: format!("Failed to open browser URL with {opener}: {err}"),
            code: err.raw_os_error(),
        })?;
    Ok(())
}

pub fn sync_launch_at_login(enabled: bool, minimized: bool) -> Result<(), AppError> {
    use std::path::PathBuf;

    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return Ok(());
    };
    let exe = std::env::current_exe().map_err(|err| AppError::OsError {
        message: format!("Cannot resolve current executable path: {err}"),
        code: err.raw_os_error(),
    })?;
    let exe_str = exe.to_string_lossy();

    #[cfg(target_os = "macos")]
    {
        let plist_path = home.join("Library/LaunchAgents/com.bettertaskmanager.app.plist");
        if !enabled {
            let _ = std::fs::remove_file(&plist_path);
            return Ok(());
        }
        if let Some(parent) = plist_path.parent() {
            std::fs::create_dir_all(parent).map_err(|err| AppError::OsError {
                message: format!("Failed to create LaunchAgents directory: {err}"),
                code: err.raw_os_error(),
            })?;
        }
        let min_arg = if minimized {
            "\n    <string>--minimized</string>"
        } else {
            ""
        };
        let plist = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>com.bettertaskmanager.app</string>
  <key>ProgramArguments</key>
  <array>
    <string>{exe_str}</string>{min_arg}
  </array>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
"#
        );
        std::fs::write(&plist_path, plist).map_err(|err| AppError::OsError {
            message: format!("Failed to write LaunchAgent plist: {err}"),
            code: err.raw_os_error(),
        })?;
        Ok(())
    }

    #[cfg(not(target_os = "macos"))]
    {
        let xdg = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".config"));
        let desktop_path = xdg.join("autostart/better-task-manager.desktop");
        if !enabled {
            let _ = std::fs::remove_file(&desktop_path);
            return Ok(());
        }
        if let Some(parent) = desktop_path.parent() {
            std::fs::create_dir_all(parent).map_err(|err| AppError::OsError {
                message: format!("Failed to create XDG autostart directory: {err}"),
                code: err.raw_os_error(),
            })?;
        }
        let args = if minimized { " --minimized" } else { "" };
        let content = format!(
            "[Desktop Entry]\nType=Application\nName=Better Task Manager\nExec=\"{exe_str}\"{args}\nX-GNOME-Autostart-enabled=true\n"
        );
        std::fs::write(&desktop_path, content).map_err(|err| AppError::OsError {
            message: format!("Failed to write autostart desktop file: {err}"),
            code: err.raw_os_error(),
        })?;
        Ok(())
    }
}

pub fn set_process_suspended(
    pid: u32,
    suspended: bool,
) -> Result<crate::models::ProcessActionResult, AppError> {
    if pid <= 1 || pid == std::process::id() {
        return Err(AppError::PermissionDenied {
            message: format!("Cannot suspend or resume protected PID {pid}."),
            hint: "System init processes and Better Task Manager itself are protected.".to_string(),
        });
    }

    let sig = if suspended {
        libc::SIGSTOP
    } else {
        libc::SIGCONT
    };
    let rc = unsafe { libc::kill(pid as libc::pid_t, sig) };
    if rc != 0 {
        let err = std::io::Error::last_os_error();
        if err.raw_os_error() == Some(libc::EPERM) {
            return Err(AppError::PermissionDenied {
                message: format!("Permission denied changing suspend state for PID {pid}."),
                hint: "Run with elevated privileges to control processes owned by another user."
                    .to_string(),
            });
        }
        return Err(AppError::OsError {
            message: format!("Failed to send signal to PID {pid}: {err}"),
            code: err.raw_os_error(),
        });
    }

    Ok(crate::models::ProcessActionResult {
        pid,
        action: if suspended { "suspend" } else { "resume" }.to_string(),
        message: if suspended {
            format!("Suspended PID {pid} (SIGSTOP).")
        } else {
            format!("Resumed PID {pid} (SIGCONT).")
        },
        new_priority: None,
    })
}

pub fn find_file_locks(path: &str) -> Result<crate::models::FileLockLookupResult, AppError> {
    use crate::models::{FileLockHolder, FileLockLookupResult};
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput {
            message: "Path cannot be empty.".to_string(),
        });
    }

    #[cfg(target_os = "linux")]
    {
        let target = std::fs::canonicalize(trimmed)
            .unwrap_or_else(|_| std::path::PathBuf::from(trimmed));
        let target_str = target.to_string_lossy().into_owned();
        let mut holders: Vec<FileLockHolder> = Vec::new();
        let mut seen = std::collections::HashSet::new();

        if let Ok(proc_rd) = std::fs::read_dir("/proc") {
            for ent in proc_rd.flatten() {
                let Ok(pid) = ent.file_name().to_string_lossy().parse::<u32>() else {
                    continue;
                };
                let fd_dir = ent.path().join("fd");
                let Ok(fds) = std::fs::read_dir(&fd_dir) else {
                    continue;
                };
                let mut matched = false;
                for fd in fds.flatten() {
                    if let Ok(link) = std::fs::read_link(fd.path()) {
                        let ls = link.to_string_lossy();
                        let clean = ls.strip_suffix(" (deleted)").unwrap_or(&ls);
                        if clean == target_str || clean.starts_with(&format!("{target_str}/")) {
                            matched = true;
                            break;
                        }
                    }
                }
                if matched && seen.insert(pid) {
                    let name = std::fs::read_to_string(ent.path().join("comm"))
                        .map(|s| s.trim().to_string())
                        .unwrap_or_else(|_| format!("PID {pid}"));
                    holders.push(FileLockHolder {
                        pid,
                        name,
                        app_type: "Open File".to_string(),
                        service_name: None,
                    });
                }
            }
        }
        return Ok(FileLockLookupResult {
            path: trimmed.to_string(),
            supported: true,
            holders,
            note: Some("Scanned readable /proc/*/fd descriptors on Linux.".to_string()),
        });
    }

    #[cfg(not(target_os = "linux"))]
    {
        Ok(FileLockLookupResult {
            path: trimmed.to_string(),
            supported: false,
            holders: Vec::new(),
            note: Some("File lock lookup uses Windows Restart Manager (or Linux /proc).".to_string()),
        })
    }
}

pub fn list_power_plans() -> Result<crate::models::PowerPlansSnapshot, AppError> {
    use crate::models::{FocusModeStatus, PowerPlanInfo, PowerPlansSnapshot};

    let empty_focus = FocusModeStatus {
        active: false,
        manual_active: false,
        matched_process: None,
        active_power_plan_guid: None,
        previous_power_plan_guid: None,
        previous_power_plan_name: None,
        suppressing_alert_notifications: false,
    };

    #[cfg(target_os = "linux")]
    {
        use std::process::Command;
        if let Ok(out) = Command::new("powerprofilesctl").arg("get").output() {
            if out.status.success() {
                let active = String::from_utf8_lossy(&out.stdout).trim().to_string();
                let plans = vec![
                    ("power-saver", "Power Saver"),
                    ("balanced", "Balanced"),
                    ("performance", "Performance"),
                ]
                .into_iter()
                .map(|(guid, name)| PowerPlanInfo {
                    guid: guid.to_string(),
                    name: name.to_string(),
                    active: active == guid,
                })
                .collect();
                return Ok(PowerPlansSnapshot {
                    supported: true,
                    active_guid: Some(active),
                    plans,
                    focus_mode: empty_focus,
                    note: None,
                });
            }
        }
    }

    Ok(PowerPlansSnapshot {
        supported: false,
        active_guid: None,
        plans: Vec::new(),
        focus_mode: empty_focus,
        note: Some("Windows power plans are managed natively on Windows (or via powerprofilesctl on Linux).".to_string()),
    })
}

pub fn set_active_power_plan(guid: &str) -> Result<String, AppError> {
    #[cfg(target_os = "linux")]
    {
        use std::process::Command;
        let out = Command::new("powerprofilesctl")
            .args(["set", guid])
            .output()
            .map_err(|err| AppError::UnsupportedOperation {
                message: format!("powerprofilesctl is not available: {err}"),
                hint: "Power plan switching is supported natively on Windows or Linux with power-profiles-daemon.".to_string(),
            })?;
        if !out.status.success() {
            return Err(AppError::OsError {
                message: String::from_utf8_lossy(&out.stderr).trim().to_string(),
                code: out.status.code(),
            });
        }
        return Ok(format!("Switched power profile to '{guid}'."));
    }

    #[cfg(not(target_os = "linux"))]
    {
        let _ = guid;
        Err(AppError::UnsupportedOperation {
            message: "Power plan switching is not supported on this OS.".to_string(),
            hint: "Use Windows or Linux with powerprofilesctl.".to_string(),
        })
    }
}

pub fn list_scheduled_tasks() -> Result<crate::models::ScheduledTasksSnapshot, AppError> {
    Ok(crate::models::ScheduledTasksSnapshot {
        supported: false,
        is_elevated: is_elevated(),
        total_count: 0,
        ready_count: 0,
        running_count: 0,
        disabled_count: 0,
        entries: Vec::new(),
        note: Some("Scheduled Tasks Manager targets Windows Task Scheduler.".to_string()),
    })
}

pub fn set_scheduled_task_enabled(
    task_path: &str,
    task_name: &str,
    enabled: bool,
) -> Result<crate::models::ScheduledTaskActionResult, AppError> {
    let _ = (task_path, task_name, enabled);
    Err(AppError::UnsupportedOperation {
        message: "Scheduled Tasks management is only supported on Windows.".to_string(),
        hint: "Use systemd timers or cron on Unix systems.".to_string(),
    })
}

pub fn run_scheduled_task_now(
    task_path: &str,
    task_name: &str,
) -> Result<crate::models::ScheduledTaskActionResult, AppError> {
    let _ = (task_path, task_name);
    Err(AppError::UnsupportedOperation {
        message: "Scheduled Tasks management is only supported on Windows.".to_string(),
        hint: "Use systemd timers or cron on Unix systems.".to_string(),
    })
}

#[cfg(target_os = "linux")]
pub struct LinuxGpuSensors {
    pub temperature_c: Option<f32>,
    pub fan_speed_percent: Option<u32>,
    pub power_draw_watts: Option<f32>,
}

#[cfg(target_os = "linux")]
pub fn read_linux_gpu_sensors() -> Option<LinuxGpuSensors> {
    let drm = std::fs::read_dir("/sys/class/drm").ok()?;
    for entry in drm.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if !name.starts_with("card") || name.contains('-') {
            continue;
        }
        let hwmon_dir = entry.path().join("device/hwmon");
        let Ok(hwmons) = std::fs::read_dir(hwmon_dir) else {
            continue;
        };
        for hw in hwmons.flatten() {
            let p = hw.path();
            let temp = std::fs::read_to_string(p.join("temp1_input"))
                .ok()
                .and_then(|s| s.trim().parse::<f32>().ok())
                .map(|milli| milli / 1000.0);
            let power = std::fs::read_to_string(p.join("power1_average"))
                .ok()
                .and_then(|s| s.trim().parse::<f32>().ok())
                .map(|micro| micro / 1_000_000.0);
            let fan = std::fs::read_to_string(p.join("pwm1"))
                .ok()
                .and_then(|s| s.trim().parse::<u32>().ok())
                .map(|v| ((v as f32 / 255.0) * 100.0).round() as u32);
            if temp.is_some() || power.is_some() || fan.is_some() {
                return Some(LinuxGpuSensors {
                    temperature_c: temp,
                    fan_speed_percent: fan,
                    power_draw_watts: power,
                });
            }
        }
    }
    None
}

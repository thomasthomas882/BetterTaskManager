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

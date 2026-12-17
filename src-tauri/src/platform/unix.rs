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

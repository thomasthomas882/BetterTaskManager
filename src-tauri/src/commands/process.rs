use tauri::State;

use crate::commands::system::AppState;
use crate::error::AppError;
use crate::models::{
    PortsSnapshot, ProcessActionResult, ProcessDetails, ProcessPriority, ProcessTreeActionResult,
    ProcessTreeFailure,
};
use crate::platform;

#[tauri::command]
pub async fn get_open_ports(state: State<'_, AppState>) -> Result<PortsSnapshot, AppError> {
    state.monitor.list_ports().await
}

#[tauri::command]
pub async fn get_process_details(
    state: State<'_, AppState>,
    pid: u32,
) -> Result<ProcessDetails, AppError> {
    state.monitor.process_details(pid).await
}

#[tauri::command]
pub async fn terminate_process(pid: u32, force: bool) -> Result<ProcessActionResult, AppError> {
    tokio::task::spawn_blocking(move || platform::terminate_process(pid, force))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Process termination task failed for PID {pid}: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn terminate_process_tree(
    pid: u32,
    force: bool,
) -> Result<ProcessTreeActionResult, AppError> {
    tokio::task::spawn_blocking(move || {
        use std::collections::{HashMap, HashSet, VecDeque};
        use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, RefreshKind, System};

        let self_pid = std::process::id();
        let mut sys = System::new_with_specifics(RefreshKind::nothing()).map_err(|err| {
            AppError::OsError {
                message: format!("Failed to snapshot process tree: {err}"),
                code: None,
            }
        })?;
        sys.refresh_processes_specifics(
            ProcessesToUpdate::All,
            true,
            ProcessRefreshKind::nothing(),
        );

        let mut children_map: HashMap<u32, Vec<u32>> = HashMap::new();
        let mut names: HashMap<u32, String> = HashMap::new();
        let mut parents: HashMap<u32, Option<u32>> = HashMap::new();

        for (p, info) in sys.processes() {
            let id = p.as_u32();
            names.insert(id, info.name().to_string_lossy().into_owned());
            let parent = info.parent().map(|pp| pp.as_u32());
            parents.insert(id, parent);
            if let Some(pp) = parent {
                children_map.entry(pp).or_default().push(id);
            }
        }

        // Guard self and any ancestor of self so tree termination cannot kill Better Task Manager.
        let mut cur = Some(self_pid);
        let mut guard_set = HashSet::new();
        while let Some(c) = cur {
            if !guard_set.insert(c) {
                break;
            }
            if c == pid {
                return Err(AppError::PermissionDenied {
                    message: format!("Cannot terminate process tree rooted at PID {pid} because it contains Better Task Manager."),
                    hint: "Select a different process tree to terminate.".to_string(),
                });
            }
            cur = parents.get(&c).copied().flatten();
        }

        // BFS to collect descendants, then terminate bottom-up (leaves first).
        let mut order: Vec<u32> = Vec::new();
        let mut visited: HashSet<u32> = HashSet::new();
        let mut queue: VecDeque<u32> = VecDeque::new();
        queue.push_back(pid);
        visited.insert(pid);
        while let Some(node) = queue.pop_front() {
            order.push(node);
            if let Some(kids) = children_map.get(&node) {
                for &k in kids {
                    if visited.insert(k) {
                        queue.push_back(k);
                    }
                }
            }
        }
        order.reverse();

        let mut terminated_pids = Vec::new();
        let mut failed = Vec::new();
        for target_pid in order {
            if guard_set.contains(&target_pid) {
                continue;
            }
            match platform::terminate_process(target_pid, force) {
                Ok(_) => terminated_pids.push(target_pid),
                Err(err) => failed.push(ProcessTreeFailure {
                    pid: target_pid,
                    name: names
                        .get(&target_pid)
                        .cloned()
                        .unwrap_or_else(|| format!("PID {target_pid}")),
                    reason: err.to_string(),
                }),
            }
        }

        let message = if failed.is_empty() {
            format!(
                "Terminated process tree for PID {pid} ({} process(es) stopped).",
                terminated_pids.len()
            )
        } else {
            format!(
                "Terminated {} process(es) in tree for PID {pid}; {} failed.",
                terminated_pids.len(),
                failed.len()
            )
        };

        Ok(ProcessTreeActionResult {
            root_pid: pid,
            terminated_pids,
            failed,
            message,
        })
    })
    .await
    .map_err(|err| AppError::OsError {
        message: format!("Process tree termination task failed for PID {pid}: {err}"),
        code: None,
    })?
}

#[tauri::command]
pub async fn set_process_suspended(
    pid: u32,
    suspended: bool,
) -> Result<ProcessActionResult, AppError> {
    tokio::task::spawn_blocking(move || platform::set_process_suspended(pid, suspended))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Suspend/resume task failed for PID {pid}: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn set_process_priority(
    pid: u32,
    priority: ProcessPriority,
) -> Result<ProcessActionResult, AppError> {
    tokio::task::spawn_blocking(move || platform::set_process_priority(pid, priority))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Priority change task failed for PID {pid}: {err}"),
            code: None,
        })?
}

#[tauri::command]
pub async fn set_process_affinity(
    pid: u32,
    affinity_mask: u64,
) -> Result<ProcessActionResult, AppError> {
    tokio::task::spawn_blocking(move || platform::set_process_affinity(pid, affinity_mask))
        .await
        .map_err(|err| AppError::OsError {
            message: format!("Affinity change task failed for PID {pid}: {err}"),
            code: None,
        })?
}

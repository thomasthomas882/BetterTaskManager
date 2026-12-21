use std::collections::{HashMap, HashSet};
use std::ptr::null_mut;

use windows_sys::Wdk::Graphics::Direct3D::{
    D3DKMTCloseAdapter, D3DKMTOpenAdapterFromLuid, D3DKMTQueryAdapterInfo, D3DKMT_ADAPTERADDRESS,
    D3DKMT_CLOSEADAPTER, D3DKMT_OPENADAPTERFROMLUID, D3DKMT_QUERYADAPTERINFO,
    KMTQAITYPE_ADAPTERADDRESS,
};
use windows_sys::Win32::Foundation::{
    CloseHandle, GetLastError, GlobalFree, ERROR_ACCESS_DENIED, ERROR_INSUFFICIENT_BUFFER,
    ERROR_INVALID_PARAMETER, ERROR_SUCCESS, HANDLE, HWND, LPARAM, LUID,
};
use windows_sys::Win32::NetworkManagement::IpHelper::{
    FreeMibTable, GetExtendedTcpTable, GetExtendedUdpTable, GetIfTable2, MIB_IF_TABLE2,
    MIB_IF_TYPE_LOOPBACK, MIB_TCP6ROW_OWNER_PID, MIB_TCP6TABLE_OWNER_PID, MIB_TCPROW_OWNER_PID,
    MIB_TCPTABLE_OWNER_PID, MIB_TCP_STATE_CLOSED, MIB_TCP_STATE_CLOSE_WAIT,
    MIB_TCP_STATE_CLOSING, MIB_TCP_STATE_DELETE_TCB, MIB_TCP_STATE_ESTAB,
    MIB_TCP_STATE_FIN_WAIT1, MIB_TCP_STATE_FIN_WAIT2, MIB_TCP_STATE_LAST_ACK,
    MIB_TCP_STATE_LISTEN, MIB_TCP_STATE_SYN_RCVD, MIB_TCP_STATE_SYN_SENT,
    MIB_TCP_STATE_TIME_WAIT, MIB_UDP6ROW_OWNER_PID, MIB_UDP6TABLE_OWNER_PID,
    MIB_UDPROW_OWNER_PID, MIB_UDPTABLE_OWNER_PID, TCP_TABLE_OWNER_PID_ALL, UDP_TABLE_OWNER_PID,
};
use windows_sys::Win32::NetworkManagement::Ndis::{
    IfOperStatusUp, MediaConnectStateDisconnected,
};
use windows_sys::Win32::Security::{
    GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
};
use windows_sys::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
};
use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
use windows_sys::Win32::System::Ole::CF_UNICODETEXT;
use windows_sys::Win32::System::Performance::{
    PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
    PdhOpenQueryW, PdhRemoveCounter, PDH_CSTATUS_NEW_DATA, PDH_CSTATUS_VALID_DATA,
    PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_LARGE, PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA,
};
use windows_sys::Win32::System::Threading::{
    GetCurrentProcess, GetPriorityClass, GetProcessAffinityMask, OpenProcess, OpenProcessToken,
    SetPriorityClass, SetProcessAffinityMask, TerminateProcess, ABOVE_NORMAL_PRIORITY_CLASS,
    BELOW_NORMAL_PRIORITY_CLASS, HIGH_PRIORITY_CLASS, IDLE_PRIORITY_CLASS, NORMAL_PRIORITY_CLASS,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION, PROCESS_SET_LIMITED_INFORMATION,
    PROCESS_TERMINATE, REALTIME_PRIORITY_CLASS,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowThreadProcessId, PostMessageW, WM_CLOSE,
};

use crate::error::AppError;
use crate::models::{
    NetworkInterfaceStats, NetworkOverview, PlatformCapabilities, PortEntry, PortProtocol,
    ProcessActionResult, ProcessPriority,
};

struct OwnedHandle(HANDLE);

impl OwnedHandle {
    fn from_raw(raw: HANDLE) -> Option<Self> {
        if raw.is_null() {
            None
        } else {
            Some(Self(raw))
        }
    }

    fn as_raw(&self) -> HANDLE {
        self.0
    }
}

impl Drop for OwnedHandle {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}

pub fn platform_capabilities() -> PlatformCapabilities {
    PlatformCapabilities {
        can_set_priority: true,
        can_set_affinity: true,
        supports_graceful_close: true,
        supports_per_process_gpu: true,
        supports_per_process_network: false,
        notes: vec![
            "Protected system processes and services (PPL) require Administrator elevation or kernel protection prevents modification."
                .to_string(),
            "Per-process network throughput requires an elevated ETW kernel session and is omitted until enabled."
                .to_string(),
        ],
    }
}

pub fn is_elevated() -> bool {
    unsafe {
        let mut token: HANDLE = null_mut();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
            return false;
        }
        let Some(_token_guard) = OwnedHandle::from_raw(token) else {
            return false;
        };

        let mut elevation = TOKEN_ELEVATION { TokenIsElevated: 0 };
        let mut ret_len: u32 = 0;
        let ok = GetTokenInformation(
            token,
            TokenElevation,
            (&mut elevation as *mut TOKEN_ELEVATION).cast(),
            std::mem::size_of::<TOKEN_ELEVATION>() as u32,
            &mut ret_len,
        );
        ok != 0 && elevation.TokenIsElevated != 0
    }
}

pub fn get_process_priority(pid: u32) -> Option<ProcessPriority> {
    if pid == 0 || pid == 4 {
        return None;
    }

    unsafe {
        let handle = OwnedHandle::from_raw(OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION,
            0,
            pid,
        ))?;
        let raw_class = GetPriorityClass(handle.as_raw());
        match raw_class {
            IDLE_PRIORITY_CLASS => Some(ProcessPriority::Idle),
            BELOW_NORMAL_PRIORITY_CLASS => Some(ProcessPriority::BelowNormal),
            NORMAL_PRIORITY_CLASS => Some(ProcessPriority::Normal),
            ABOVE_NORMAL_PRIORITY_CLASS => Some(ProcessPriority::AboveNormal),
            HIGH_PRIORITY_CLASS => Some(ProcessPriority::High),
            REALTIME_PRIORITY_CLASS => Some(ProcessPriority::Realtime),
            _ => None,
        }
    }
}

pub fn set_process_priority(
    pid: u32,
    priority: ProcessPriority,
) -> Result<ProcessActionResult, AppError> {
    if !priority.is_user_settable() {
        return Err(AppError::InvalidInput {
            message: "Realtime priority is blocked to prevent starving critical Windows input and kernel threads."
                .to_string(),
        });
    }

    if pid == 0 || pid == 4 {
        return Err(AppError::ProtectedProcess {
            pid,
            reason: "Windows System Idle / System kernel process cannot be modified.".to_string(),
        });
    }

    let class_flag = match priority {
        ProcessPriority::Idle => IDLE_PRIORITY_CLASS,
        ProcessPriority::BelowNormal => BELOW_NORMAL_PRIORITY_CLASS,
        ProcessPriority::Normal => NORMAL_PRIORITY_CLASS,
        ProcessPriority::AboveNormal => ABOVE_NORMAL_PRIORITY_CLASS,
        ProcessPriority::High => HIGH_PRIORITY_CLASS,
        ProcessPriority::Realtime => unreachable!(),
    };

    unsafe {
        let mut raw = OpenProcess(PROCESS_SET_INFORMATION, 0, pid);
        if raw.is_null() {
            let err = GetLastError();
            if err == ERROR_ACCESS_DENIED {
                // Standard users can still lower/restore some priorities with limited info rights.
                raw = OpenProcess(PROCESS_SET_LIMITED_INFORMATION, 0, pid);
            }
        }

        let Some(handle) = OwnedHandle::from_raw(raw) else {
            return Err(map_win32_error(pid, "adjust priority of"));
        };

        if SetPriorityClass(handle.as_raw(), class_flag) == 0 {
            return Err(map_win32_error(pid, "adjust priority of"));
        }
    }

    Ok(ProcessActionResult {
        pid,
        action: "set_priority".to_string(),
        message: format!("Priority for PID {pid} updated to {}.", priority.label()),
        new_priority: Some(priority),
    })
}

pub fn get_process_affinity(pid: u32) -> Option<(u64, u64)> {
    if pid == 0 || pid == 4 {
        return None;
    }

    unsafe {
        let handle = OwnedHandle::from_raw(OpenProcess(
            PROCESS_QUERY_LIMITED_INFORMATION,
            0,
            pid,
        ))?;
        let mut process_mask: usize = 0;
        let mut system_mask: usize = 0;
        if GetProcessAffinityMask(handle.as_raw(), &mut process_mask, &mut system_mask) == 0 {
            return None;
        }
        Some((process_mask as u64, system_mask as u64))
    }
}

pub fn set_process_affinity(pid: u32, affinity_mask: u64) -> Result<ProcessActionResult, AppError> {
    if pid == 0 || pid == 4 {
        return Err(AppError::ProtectedProcess {
            pid,
            reason: "Windows System Idle / System kernel process affinity cannot be modified."
                .to_string(),
        });
    }
    if affinity_mask == 0 {
        return Err(AppError::InvalidInput {
            message: "CPU affinity mask must include at least one logical core.".to_string(),
        });
    }

    unsafe {
        let raw = OpenProcess(
            PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION,
            0,
            pid,
        );
        let Some(handle) = OwnedHandle::from_raw(raw) else {
            return Err(map_win32_error(pid, "set CPU affinity for"));
        };

        let mut _cur_mask: usize = 0;
        let mut system_mask: usize = 0;
        if GetProcessAffinityMask(handle.as_raw(), &mut _cur_mask, &mut system_mask) == 0 {
            return Err(map_win32_error(pid, "query CPU affinity for"));
        }

        let effective_mask = (affinity_mask as usize) & system_mask;
        if effective_mask == 0 {
            return Err(AppError::InvalidInput {
                message: format!(
                    "Requested affinity mask 0x{affinity_mask:X} has no cores available in system processor group mask 0x{system_mask:X}."
                ),
            });
        }

        if SetProcessAffinityMask(handle.as_raw(), effective_mask) == 0 {
            return Err(map_win32_error(pid, "set CPU affinity for"));
        }

        Ok(ProcessActionResult {
            pid,
            action: "set_affinity".to_string(),
            message: format!(
                "CPU affinity for PID {pid} updated to mask 0x{effective_mask:X}."
            ),
            new_priority: None,
        })
    }
}

struct WindowSearch {
    target_pid: u32,
    windows: Vec<HWND>,
}

unsafe extern "system" fn collect_windows_for_pid(hwnd: HWND, lparam: LPARAM) -> i32 {
    let search = &mut *(lparam as *mut WindowSearch);
    let mut window_pid: u32 = 0;
    GetWindowThreadProcessId(hwnd, &mut window_pid);
    if window_pid == search.target_pid {
        search.windows.push(hwnd);
    }
    1
}

pub fn terminate_process(pid: u32, force: bool) -> Result<ProcessActionResult, AppError> {
    if pid == 0 || pid == 4 {
        return Err(AppError::ProtectedProcess {
            pid,
            reason: "Windows System Idle / System kernel process cannot be terminated.".to_string(),
        });
    }

    if pid == std::process::id() {
        return Err(AppError::ProtectedProcess {
            pid,
            reason: "Better Task Manager cannot terminate its own process from inside the app."
                .to_string(),
        });
    }

    if !force {
        let mut search = WindowSearch {
            target_pid: pid,
            windows: Vec::new(),
        };
        unsafe {
            EnumWindows(
                Some(collect_windows_for_pid),
                (&mut search as *mut WindowSearch) as LPARAM,
            );
        }

        if !search.windows.is_empty() {
            let mut posted = 0usize;
            let mut access_denied = false;
            for hwnd in search.windows {
                unsafe {
                    if PostMessageW(hwnd, WM_CLOSE, 0, 0) != 0 {
                        posted += 1;
                    } else if GetLastError() == ERROR_ACCESS_DENIED {
                        access_denied = true;
                    }
                }
            }

            if posted > 0 {
                return Ok(ProcessActionResult {
                    pid,
                    action: "graceful_close".to_string(),
                    message: format!(
                        "Sent WM_CLOSE to {posted} top-level window(s) of PID {pid}. Unsaved work dialogs may appear."
                    ),
                    new_priority: None,
                });
            }

            if access_denied {
                return Err(AppError::PermissionDenied {
                    message: format!(
                        "Access denied sending close signal to elevated window of PID {pid}."
                    ),
                    hint: "Windows UIPI blocks lower-privilege apps from messaging elevated windows. Run Better Task Manager as Administrator."
                        .to_string(),
                });
            }
        }
    }

    unsafe {
        let raw = OpenProcess(PROCESS_TERMINATE, 0, pid);
        let Some(handle) = OwnedHandle::from_raw(raw) else {
            return Err(map_win32_error(pid, "terminate"));
        };

        if TerminateProcess(handle.as_raw(), 1) == 0 {
            return Err(map_win32_error(pid, "terminate"));
        }
    }

    let message = if force {
        format!("Force terminated PID {pid} via TerminateProcess.")
    } else {
        format!(
            "No top-level window found for PID {pid}; requested process termination via TerminateProcess."
        )
    };

    Ok(ProcessActionResult {
        pid,
        action: if force { "force_kill" } else { "terminate" }.to_string(),
        message,
        new_priority: None,
    })
}

fn map_win32_error(pid: u32, verb: &str) -> AppError {
    let code = unsafe { GetLastError() };
    match code {
        ERROR_ACCESS_DENIED => AppError::PermissionDenied {
            message: format!("Windows denied permission to {verb} PID {pid} (Error 5: Access Denied)."),
            hint: "This process runs elevated, as a system service, or under Protected Process Light (PPL). Run Better Task Manager as Administrator to manage non-PPL elevated processes."
                .to_string(),
        },
        ERROR_INVALID_PARAMETER => AppError::ProcessNotFound { pid },
        other => AppError::OsError {
            message: format!("Failed to {verb} PID {pid} (Win32 error {other})."),
            code: Some(other as i32),
        },
    }
}

fn utf16_slice_to_string(buf: &[u16]) -> String {
    let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..len])
}

unsafe fn utf16_ptr_to_string(ptr: *const u16, max_len: usize) -> String {
    if ptr.is_null() {
        return String::new();
    }
    let mut len = 0usize;
    while len < max_len && *ptr.add(len) != 0 {
        len += 1;
    }
    let slice = std::slice::from_raw_parts(ptr, len);
    String::from_utf16_lossy(slice)
}

#[derive(Default)]
pub struct WinGpuVramSnapshot {
    pub by_pci: HashMap<(u32, u32, u32), u64>,
    pub by_luid: HashMap<(i32, u32), u64>,
}

/// Queries system-wide GPU dedicated memory usage via Windows PDH
/// (`\GPU Adapter Memory(*)\Dedicated Usage`) because DXGI's `QueryVideoMemoryInfo`
/// only returns the current process's VRAM usage.
pub struct WinGpuVramMonitor {
    query: PDH_HQUERY,
    dedicated_counter: PDH_HCOUNTER,
    luid_to_pci: HashMap<(i32, u32), (u32, u32, u32)>,
}

impl Drop for WinGpuVramMonitor {
    fn drop(&mut self) {
        unsafe {
            if !self.dedicated_counter.is_null() {
                PdhRemoveCounter(self.dedicated_counter);
            }
            if !self.query.is_null() {
                PdhCloseQuery(self.query);
            }
        }
    }
}

impl WinGpuVramMonitor {
    pub fn new() -> Option<Self> {
        unsafe {
            let mut query: PDH_HQUERY = null_mut();
            if PdhOpenQueryW(std::ptr::null(), 0, &mut query) != ERROR_SUCCESS || query.is_null() {
                return None;
            }

            let path: Vec<u16> = r"\GPU Adapter Memory(*)\Dedicated Usage"
                .encode_utf16()
                .chain(std::iter::once(0))
                .collect();
            let mut counter: PDH_HCOUNTER = null_mut();
            if PdhAddEnglishCounterW(query, path.as_ptr(), 0, &mut counter) != ERROR_SUCCESS
                || counter.is_null()
            {
                PdhCloseQuery(query);
                return None;
            }

            let _ = PdhCollectQueryData(query);

            Some(Self {
                query,
                dedicated_counter: counter,
                luid_to_pci: HashMap::new(),
            })
        }
    }

    pub fn sample(&mut self) -> WinGpuVramSnapshot {
        let mut snap = WinGpuVramSnapshot::default();
        if self.query.is_null() || self.dedicated_counter.is_null() {
            return snap;
        }

        unsafe {
            if PdhCollectQueryData(self.query) != ERROR_SUCCESS {
                return snap;
            }

            let mut buffer_size: u32 = 0;
            let mut item_count: u32 = 0;
            let size_status = PdhGetFormattedCounterArrayW(
                self.dedicated_counter,
                PDH_FMT_LARGE,
                &mut buffer_size,
                &mut item_count,
                null_mut(),
            );
            if (size_status != PDH_MORE_DATA && size_status != ERROR_SUCCESS)
                || buffer_size == 0
                || item_count == 0
            {
                return snap;
            }

            // Allocate u64-aligned storage so casting to PDH_FMT_COUNTERVALUE_ITEM_W is aligned.
            let words = (buffer_size as usize).div_ceil(std::mem::size_of::<u64>());
            let mut buffer = vec![0u64; words];
            let status = PdhGetFormattedCounterArrayW(
                self.dedicated_counter,
                PDH_FMT_LARGE,
                &mut buffer_size,
                &mut item_count,
                buffer.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>(),
            );
            if status != ERROR_SUCCESS || item_count == 0 {
                return snap;
            }

            let items = std::slice::from_raw_parts(
                buffer.as_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>(),
                item_count as usize,
            );
            for item in items {
                let cstatus = item.FmtValue.CStatus;
                if cstatus != PDH_CSTATUS_VALID_DATA && cstatus != PDH_CSTATUS_NEW_DATA {
                    continue;
                }
                let raw = item.FmtValue.Anonymous.largeValue;
                if raw < 0 {
                    continue;
                }
                let name = utf16_ptr_to_string(item.szName, 512);
                if let Some(luid) = crate::platform::parse_pdh_luid(&name) {
                    let entry = snap.by_luid.entry(luid).or_insert(0);
                    *entry = entry.saturating_add(raw as u64);
                }
            }
        }

        for (&(high, low), &bytes) in &snap.by_luid {
            let pci = if let Some(&cached) = self.luid_to_pci.get(&(high, low)) {
                Some(cached)
            } else if let Some(resolved) = query_pci_for_luid(high, low) {
                self.luid_to_pci.insert((high, low), resolved);
                Some(resolved)
            } else {
                None
            };
            if let Some(pci_key) = pci {
                let entry = snap.by_pci.entry(pci_key).or_insert(0);
                *entry = entry.saturating_add(bytes);
            }
        }

        snap
    }
}

fn query_pci_for_luid(high: i32, low: u32) -> Option<(u32, u32, u32)> {
    unsafe {
        let mut open = D3DKMT_OPENADAPTERFROMLUID {
            AdapterLuid: LUID {
                LowPart: low,
                HighPart: high,
            },
            hAdapter: 0,
        };
        if D3DKMTOpenAdapterFromLuid(&mut open) < 0 || open.hAdapter == 0 {
            return None;
        }

        let mut addr = D3DKMT_ADAPTERADDRESS::default();
        let mut info = D3DKMT_QUERYADAPTERINFO {
            hAdapter: open.hAdapter,
            Type: KMTQAITYPE_ADAPTERADDRESS,
            pPrivateDriverData: (&mut addr as *mut D3DKMT_ADAPTERADDRESS).cast(),
            PrivateDriverDataSize: std::mem::size_of::<D3DKMT_ADAPTERADDRESS>() as u32,
        };
        let status = D3DKMTQueryAdapterInfo(&mut info);

        let close = D3DKMT_CLOSEADAPTER {
            hAdapter: open.hAdapter,
        };
        let _ = D3DKMTCloseAdapter(&close);

        if status >= 0 {
            Some((addr.BusNumber, addr.DeviceNumber, addr.FunctionNumber))
        } else {
            None
        }
    }
}

struct MibTableGuard(*mut MIB_IF_TABLE2);

impl Drop for MibTableGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                FreeMibTable(self.0.cast());
            }
        }
    }
}

/// Native Windows network sampler using `GetIfTable2` to exclude NDIS lightweight
/// filters (e.g. Npcap) while retaining active Layer-3 VPN interfaces such as Tailscale.
pub struct WinNetworkMonitor {
    prev_counters: HashMap<u64, (u64, u64)>,
}

impl WinNetworkMonitor {
    pub fn new() -> Self {
        let mut monitor = Self {
            prev_counters: HashMap::new(),
        };
        let _ = monitor.sample(1.0, true);
        monitor
    }

    pub fn sample(&mut self, elapsed_secs: f64, zero_rates: bool) -> NetworkOverview {
        let mut table_ptr: *mut MIB_IF_TABLE2 = null_mut();
        let ret = unsafe { GetIfTable2(&mut table_ptr) };
        if ret != ERROR_SUCCESS || table_ptr.is_null() {
            return NetworkOverview {
                total_rx_bytes_per_sec: 0,
                total_tx_bytes_per_sec: 0,
                interfaces: Vec::new(),
            };
        }
        let _guard = MibTableGuard(table_ptr);

        let safe_elapsed = elapsed_secs.max(0.25);
        let mut seen_luids = HashSet::new();
        let mut next_prev = HashMap::new();
        let mut entries: Vec<(bool, NetworkInterfaceStats)> = Vec::new();
        let mut has_hardware = false;

        unsafe {
            let num_entries = (*table_ptr).NumEntries as usize;
            let base = (*table_ptr).Table.as_ptr();
            for i in 0..num_entries {
                let row = &*base.add(i);
                let flags = row.InterfaceAndOperStatusFlags._bitfield;
                let is_hardware = (flags & 0x01) != 0;
                let is_filter = (flags & 0x02) != 0;
                if is_filter {
                    continue;
                }
                if row.OperStatus != IfOperStatusUp
                    || row.MediaConnectState == MediaConnectStateDisconnected
                {
                    continue;
                }
                if row.Type == MIB_IF_TYPE_LOOPBACK {
                    continue;
                }

                let alias = utf16_slice_to_string(&row.Alias);
                let description = utf16_slice_to_string(&row.Description);
                if alias.trim().is_empty()
                    || crate::platform::is_ignored_windows_network(
                        &alias,
                        &description,
                        is_hardware,
                        row.InOctets,
                        row.OutOctets,
                    )
                {
                    continue;
                }

                let luid_val = row.InterfaceLuid.Value;
                if !seen_luids.insert(luid_val) {
                    continue;
                }

                let (rx_bps, tx_bps) = if zero_rates {
                    (0, 0)
                } else if let Some(&(prev_in, prev_out)) = self.prev_counters.get(&luid_val) {
                    let rx = (row.InOctets.saturating_sub(prev_in) as f64 / safe_elapsed).round()
                        as u64;
                    let tx = (row.OutOctets.saturating_sub(prev_out) as f64 / safe_elapsed).round()
                        as u64;
                    (rx, tx)
                } else {
                    (0, 0)
                };

                next_prev.insert(luid_val, (row.InOctets, row.OutOctets));
                if is_hardware {
                    has_hardware = true;
                }

                entries.push((
                    is_hardware,
                    NetworkInterfaceStats {
                        name: alias,
                        rx_bytes_per_sec: rx_bps,
                        tx_bytes_per_sec: tx_bps,
                        total_rx_bytes: row.InOctets,
                        total_tx_bytes: row.OutOctets,
                    },
                ));
            }
        }

        self.prev_counters = next_prev;

        let mut total_rx_bps: u64 = 0;
        let mut total_tx_bps: u64 = 0;
        let mut interfaces = Vec::with_capacity(entries.len());
        for (is_hw, iface) in entries {
            if !has_hardware || is_hw {
                total_rx_bps = total_rx_bps.saturating_add(iface.rx_bytes_per_sec);
                total_tx_bps = total_tx_bps.saturating_add(iface.tx_bytes_per_sec);
            }
            interfaces.push(iface);
        }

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
    }
}

const AF_INET: u32 = 2;
const AF_INET6: u32 = 23;

/// Enumerates all IPv4/IPv6 TCP and UDP endpoints with owning PIDs via IP Helper APIs.
pub fn list_open_ports() -> Vec<PortEntry> {
    let mut entries = Vec::new();
    entries.extend(query_tcp_v4());
    entries.extend(query_tcp_v6());
    entries.extend(query_udp_v4());
    entries.extend(query_udp_v6());
    entries
}

fn fetch_extended_tcp_table(af: u32) -> Option<(Vec<u64>, usize)> {
    let mut buf_size: u32 = 0;
    unsafe {
        let _ = GetExtendedTcpTable(
            null_mut(),
            &mut buf_size,
            0,
            af,
            TCP_TABLE_OWNER_PID_ALL,
            0,
        );
    }
    if buf_size == 0 {
        return None;
    }

    for _ in 0..3 {
        let words = (buf_size as usize)
            .div_ceil(std::mem::size_of::<u64>())
            .max(1);
        let mut buf = vec![0u64; words];
        let mut actual_size = (words * std::mem::size_of::<u64>()) as u32;
        let status = unsafe {
            GetExtendedTcpTable(
                buf.as_mut_ptr().cast(),
                &mut actual_size,
                0,
                af,
                TCP_TABLE_OWNER_PID_ALL,
                0,
            )
        };
        if status == ERROR_SUCCESS {
            return Some((buf, actual_size as usize));
        }
        if status == ERROR_INSUFFICIENT_BUFFER && actual_size > 0 {
            buf_size = actual_size.saturating_add(1024);
            continue;
        }
        return None;
    }
    None
}

fn fetch_extended_udp_table(af: u32) -> Option<(Vec<u64>, usize)> {
    let mut buf_size: u32 = 0;
    unsafe {
        let _ = GetExtendedUdpTable(
            null_mut(),
            &mut buf_size,
            0,
            af,
            UDP_TABLE_OWNER_PID,
            0,
        );
    }
    if buf_size == 0 {
        return None;
    }

    for _ in 0..3 {
        let words = (buf_size as usize)
            .div_ceil(std::mem::size_of::<u64>())
            .max(1);
        let mut buf = vec![0u64; words];
        let mut actual_size = (words * std::mem::size_of::<u64>()) as u32;
        let status = unsafe {
            GetExtendedUdpTable(
                buf.as_mut_ptr().cast(),
                &mut actual_size,
                0,
                af,
                UDP_TABLE_OWNER_PID,
                0,
            )
        };
        if status == ERROR_SUCCESS {
            return Some((buf, actual_size as usize));
        }
        if status == ERROR_INSUFFICIENT_BUFFER && actual_size > 0 {
            buf_size = actual_size.saturating_add(1024);
            continue;
        }
        return None;
    }
    None
}

fn map_win_tcp_state(state: u32) -> &'static str {
    match state {
        x if x == MIB_TCP_STATE_CLOSED as u32 => "CLOSED",
        x if x == MIB_TCP_STATE_LISTEN as u32 => "LISTEN",
        x if x == MIB_TCP_STATE_SYN_SENT as u32 => "SYN_SENT",
        x if x == MIB_TCP_STATE_SYN_RCVD as u32 => "SYN_RCVD",
        x if x == MIB_TCP_STATE_ESTAB as u32 => "ESTABLISHED",
        x if x == MIB_TCP_STATE_FIN_WAIT1 as u32 => "FIN_WAIT1",
        x if x == MIB_TCP_STATE_FIN_WAIT2 as u32 => "FIN_WAIT2",
        x if x == MIB_TCP_STATE_CLOSE_WAIT as u32 => "CLOSE_WAIT",
        x if x == MIB_TCP_STATE_CLOSING as u32 => "CLOSING",
        x if x == MIB_TCP_STATE_LAST_ACK as u32 => "LAST_ACK",
        x if x == MIB_TCP_STATE_TIME_WAIT as u32 => "TIME_WAIT",
        x if x == MIB_TCP_STATE_DELETE_TCB as u32 => "DELETE_TCB",
        _ => "UNKNOWN",
    }
}

fn query_tcp_v4() -> Vec<PortEntry> {
    let Some((buf, buf_bytes)) = fetch_extended_tcp_table(AF_INET) else {
        return Vec::new();
    };
    let header_offset = std::mem::offset_of!(MIB_TCPTABLE_OWNER_PID, table);
    if buf_bytes < header_offset {
        return Vec::new();
    }
    let mut out = Vec::new();
    unsafe {
        let table = &*buf.as_ptr().cast::<MIB_TCPTABLE_OWNER_PID>();
        let max_fit = (buf_bytes - header_offset) / std::mem::size_of::<MIB_TCPROW_OWNER_PID>();
        let count = (table.dwNumEntries as usize).min(max_fit);
        let rows = std::slice::from_raw_parts(table.table.as_ptr(), count);
        for row in rows {
            let local_address = crate::platform::decode_win_ipv4(row.dwLocalAddr).to_string();
            let local_port = crate::platform::decode_win_port(row.dwLocalPort);
            let state = map_win_tcp_state(row.dwState).to_string();
            let is_listening = state == "LISTEN";
            let rem_ip = crate::platform::decode_win_ipv4(row.dwRemoteAddr).to_string();
            let rem_port = crate::platform::decode_win_port(row.dwRemotePort);
            let (remote_address, remote_port) =
                if is_listening || (rem_port == 0 && rem_ip == "0.0.0.0") {
                    (None, None)
                } else {
                    (Some(rem_ip), Some(rem_port))
                };
            let is_loopback = crate::platform::is_loopback_address(&local_address);
            let service_hint =
                crate::platform::service_hint_for_port(local_port).map(|s| s.to_string());
            out.push(PortEntry {
                protocol: PortProtocol::Tcp,
                local_address,
                local_port,
                remote_address,
                remote_port,
                state,
                pid: (row.dwOwningPid != 0).then_some(row.dwOwningPid),
                process_name: None,
                exe_path: None,
                is_listening,
                is_loopback,
                service_hint,
            });
        }
    }
    out
}

fn query_tcp_v6() -> Vec<PortEntry> {
    let Some((buf, buf_bytes)) = fetch_extended_tcp_table(AF_INET6) else {
        return Vec::new();
    };
    let header_offset = std::mem::offset_of!(MIB_TCP6TABLE_OWNER_PID, table);
    if buf_bytes < header_offset {
        return Vec::new();
    }
    let mut out = Vec::new();
    unsafe {
        let table = &*buf.as_ptr().cast::<MIB_TCP6TABLE_OWNER_PID>();
        let max_fit = (buf_bytes - header_offset) / std::mem::size_of::<MIB_TCP6ROW_OWNER_PID>();
        let count = (table.dwNumEntries as usize).min(max_fit);
        let rows = std::slice::from_raw_parts(table.table.as_ptr(), count);
        for row in rows {
            let local_address = std::net::Ipv6Addr::from(row.ucLocalAddr).to_string();
            let local_port = crate::platform::decode_win_port(row.dwLocalPort);
            let state = map_win_tcp_state(row.dwState).to_string();
            let is_listening = state == "LISTEN";
            let rem_ip = std::net::Ipv6Addr::from(row.ucRemoteAddr).to_string();
            let rem_port = crate::platform::decode_win_port(row.dwRemotePort);
            let (remote_address, remote_port) = if is_listening || (rem_port == 0 && rem_ip == "::")
            {
                (None, None)
            } else {
                (Some(rem_ip), Some(rem_port))
            };
            let is_loopback = crate::platform::is_loopback_address(&local_address);
            let service_hint =
                crate::platform::service_hint_for_port(local_port).map(|s| s.to_string());
            out.push(PortEntry {
                protocol: PortProtocol::Tcp6,
                local_address,
                local_port,
                remote_address,
                remote_port,
                state,
                pid: (row.dwOwningPid != 0).then_some(row.dwOwningPid),
                process_name: None,
                exe_path: None,
                is_listening,
                is_loopback,
                service_hint,
            });
        }
    }
    out
}

fn query_udp_v4() -> Vec<PortEntry> {
    let Some((buf, buf_bytes)) = fetch_extended_udp_table(AF_INET) else {
        return Vec::new();
    };
    let header_offset = std::mem::offset_of!(MIB_UDPTABLE_OWNER_PID, table);
    if buf_bytes < header_offset {
        return Vec::new();
    }
    let mut out = Vec::new();
    unsafe {
        let table = &*buf.as_ptr().cast::<MIB_UDPTABLE_OWNER_PID>();
        let max_fit = (buf_bytes - header_offset) / std::mem::size_of::<MIB_UDPROW_OWNER_PID>();
        let count = (table.dwNumEntries as usize).min(max_fit);
        let rows = std::slice::from_raw_parts(table.table.as_ptr(), count);
        for row in rows {
            let local_address = crate::platform::decode_win_ipv4(row.dwLocalAddr).to_string();
            let local_port = crate::platform::decode_win_port(row.dwLocalPort);
            let is_loopback = crate::platform::is_loopback_address(&local_address);
            let service_hint =
                crate::platform::service_hint_for_port(local_port).map(|s| s.to_string());
            out.push(PortEntry {
                protocol: PortProtocol::Udp,
                local_address,
                local_port,
                remote_address: None,
                remote_port: None,
                state: "BOUND".to_string(),
                pid: (row.dwOwningPid != 0).then_some(row.dwOwningPid),
                process_name: None,
                exe_path: None,
                is_listening: true,
                is_loopback,
                service_hint,
            });
        }
    }
    out
}

fn query_udp_v6() -> Vec<PortEntry> {
    let Some((buf, buf_bytes)) = fetch_extended_udp_table(AF_INET6) else {
        return Vec::new();
    };
    let header_offset = std::mem::offset_of!(MIB_UDP6TABLE_OWNER_PID, table);
    if buf_bytes < header_offset {
        return Vec::new();
    }
    let mut out = Vec::new();
    unsafe {
        let table = &*buf.as_ptr().cast::<MIB_UDP6TABLE_OWNER_PID>();
        let max_fit = (buf_bytes - header_offset) / std::mem::size_of::<MIB_UDP6ROW_OWNER_PID>();
        let count = (table.dwNumEntries as usize).min(max_fit);
        let rows = std::slice::from_raw_parts(table.table.as_ptr(), count);
        for row in rows {
            let local_address = std::net::Ipv6Addr::from(row.ucLocalAddr).to_string();
            let local_port = crate::platform::decode_win_port(row.dwLocalPort);
            let is_loopback = crate::platform::is_loopback_address(&local_address);
            let service_hint =
                crate::platform::service_hint_for_port(local_port).map(|s| s.to_string());
            out.push(PortEntry {
                protocol: PortProtocol::Udp6,
                local_address,
                local_port,
                remote_address: None,
                remote_port: None,
                state: "BOUND".to_string(),
                pid: (row.dwOwningPid != 0).then_some(row.dwOwningPid),
                process_name: None,
                exe_path: None,
                is_listening: true,
                is_loopback,
                service_hint,
            });
        }
    }
    out
}

/// Writes UTF-16 text directly to the Windows clipboard via Win32 APIs so copying works
/// reliably in WebView2 without relying on `navigator.clipboard` permissions.
pub fn copy_to_clipboard(text: &str) -> Result<(), AppError> {
    let utf16: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let byte_len = utf16.len() * std::mem::size_of::<u16>();

    unsafe {
        let hmem = GlobalAlloc(GMEM_MOVEABLE, byte_len);
        if hmem.is_null() {
            return Err(AppError::OsError {
                message: "Failed to allocate global memory for clipboard text.".to_string(),
                code: Some(GetLastError() as i32),
            });
        }

        let ptr = GlobalLock(hmem);
        if ptr.is_null() {
            let err = GetLastError();
            GlobalFree(hmem);
            return Err(AppError::OsError {
                message: "Failed to lock memory for clipboard text.".to_string(),
                code: Some(err as i32),
            });
        }

        std::ptr::copy_nonoverlapping(utf16.as_ptr(), ptr.cast::<u16>(), utf16.len());
        GlobalUnlock(hmem);

        let mut opened = false;
        for _ in 0..5 {
            if OpenClipboard(null_mut()) != 0 {
                opened = true;
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }

        if !opened {
            let err = GetLastError();
            GlobalFree(hmem);
            return Err(AppError::OsError {
                message: format!("Windows clipboard is busy or unavailable (Win32 error {err})."),
                code: Some(err as i32),
            });
        }

        EmptyClipboard();
        let set_res = SetClipboardData(CF_UNICODETEXT as u32, hmem.cast());
        let set_err = if set_res.is_null() {
            Some(GetLastError())
        } else {
            None
        };
        CloseClipboard();

        if let Some(err) = set_err {
            // Only free hmem when SetClipboardData failed; on success Windows owns it.
            GlobalFree(hmem);
            return Err(AppError::OsError {
                message: format!("Failed to write text to Windows clipboard (Win32 error {err})."),
                code: Some(err as i32),
            });
        }
    }

    Ok(())
}

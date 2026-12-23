use std::collections::{HashMap, HashSet};
use std::ptr::null_mut;

use windows_sys::Wdk::Graphics::Direct3D::{
    D3DKMTCloseAdapter, D3DKMTOpenAdapterFromLuid, D3DKMTQueryAdapterInfo, D3DKMT_ADAPTERADDRESS,
    D3DKMT_CLOSEADAPTER, D3DKMT_OPENADAPTERFROMLUID, D3DKMT_QUERYADAPTERINFO,
    KMTQAITYPE_ADAPTERADDRESS,
};
use windows_sys::Win32::Foundation::{
    CloseHandle, FreeLibrary, GetLastError, GlobalFree, LocalFree, ERROR_ACCESS_DENIED,
    ERROR_FILE_NOT_FOUND, ERROR_INSUFFICIENT_BUFFER, ERROR_INVALID_PARAMETER, ERROR_MORE_DATA,
    ERROR_NO_MORE_ITEMS, ERROR_SERVICE_ALREADY_RUNNING, ERROR_SERVICE_NOT_ACTIVE, ERROR_SUCCESS,
    HANDLE, HMODULE, HWND, LPARAM, LUID,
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
use windows_sys::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
};
use windows_sys::Win32::System::DataExchange::{
    CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
};
use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress, LoadLibraryW};
use windows_sys::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};
use windows_sys::Win32::System::Ole::CF_UNICODETEXT;
use windows_sys::Win32::System::Performance::{
    PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW,
    PdhOpenQueryW, PdhRemoveCounter, PDH_CSTATUS_NEW_DATA, PDH_CSTATUS_VALID_DATA,
    PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_LARGE, PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA,
};
use windows_sys::Win32::System::Power::{
    PowerEnumerate, PowerGetActiveScheme, PowerReadFriendlyName, PowerSetActiveScheme,
    ACCESS_SCHEME,
};
use windows_sys::Win32::System::Registry::{
    RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegEnumValueW, RegOpenKeyExW, RegSetValueExW,
    HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_QUERY_VALUE, KEY_READ, KEY_SET_VALUE,
    REG_BINARY, REG_EXPAND_SZ, REG_SZ,
};
use windows_sys::Win32::System::RestartManager::{
    RmEndSession, RmGetList, RmRegisterResources, RmStartSession, CCH_RM_SESSION_KEY,
    RM_PROCESS_INFO,
};
use windows_sys::Win32::System::Services::{
    ChangeServiceConfig2W, ChangeServiceConfigW, CloseServiceHandle, ControlService,
    EnumServicesStatusExW, OpenSCManagerW, OpenServiceW, QueryServiceConfig2W, QueryServiceConfigW,
    QueryServiceStatusEx, StartServiceW, ENUM_SERVICE_STATUS_PROCESSW, QUERY_SERVICE_CONFIGW,
    SC_ENUM_PROCESS_INFO, SC_HANDLE, SC_MANAGER_CONNECT, SC_MANAGER_ENUMERATE_SERVICE,
    SC_STATUS_PROCESS_INFO, SERVICE_ACCEPT_STOP, SERVICE_AUTO_START, SERVICE_BOOT_START,
    SERVICE_CHANGE_CONFIG, SERVICE_CONFIG_DELAYED_AUTO_START_INFO, SERVICE_CONFIG_DESCRIPTION,
    SERVICE_CONTINUE_PENDING, SERVICE_CONTROL_STOP, SERVICE_DELAYED_AUTO_START_INFO,
    SERVICE_DEMAND_START, SERVICE_DESCRIPTIONW, SERVICE_DISABLED, SERVICE_NO_CHANGE, SERVICE_PAUSED,
    SERVICE_PAUSE_PENDING, SERVICE_QUERY_CONFIG, SERVICE_QUERY_STATUS, SERVICE_RUNNING,
    SERVICE_START, SERVICE_START_PENDING, SERVICE_STATE_ALL, SERVICE_STATUS,
    SERVICE_STATUS_PROCESS, SERVICE_STOP, SERVICE_STOPPED, SERVICE_STOP_PENDING,
    SERVICE_SYSTEM_START, SERVICE_WIN32,
};
use windows_sys::Win32::System::Threading::{
    GetCurrentProcess, GetPriorityClass, GetProcessAffinityMask, OpenProcess, OpenProcessToken,
    SetPriorityClass, SetProcessAffinityMask, TerminateProcess, ABOVE_NORMAL_PRIORITY_CLASS,
    BELOW_NORMAL_PRIORITY_CLASS, HIGH_PRIORITY_CLASS, IDLE_PRIORITY_CLASS, NORMAL_PRIORITY_CLASS,
    PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION, PROCESS_SET_LIMITED_INFORMATION,
    PROCESS_SUSPEND_RESUME, PROCESS_TERMINATE, REALTIME_PRIORITY_CLASS,
};
use windows_sys::Win32::UI::Shell::ShellExecuteW;
use windows_sys::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowThreadProcessId, PostMessageW, SW_SHOWNORMAL, WM_CLOSE,
};

use crate::error::AppError;
use crate::models::{
    NetworkInterfaceStats, NetworkOverview, PlatformCapabilities, PortEntry, PortProtocol,
    ProcessActionResult, ProcessPriority, ServiceAction, ServiceActionResult, ServiceEntry,
    ServiceStartupType, ServiceState, ServicesSnapshot, StartupEntry, StartupScope,
    StartupSnapshot, StartupSource,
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

// ---------------------------------------------------------------------------
// Shared Win32 wide-string and RAII helpers
// ---------------------------------------------------------------------------

struct OwnedRegKey(HKEY);

impl OwnedRegKey {
    fn as_raw(&self) -> HKEY {
        self.0
    }
}

impl Drop for OwnedRegKey {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                RegCloseKey(self.0);
            }
        }
    }
}

struct OwnedScHandle(SC_HANDLE);

impl OwnedScHandle {
    fn from_raw(raw: SC_HANDLE) -> Option<Self> {
        if raw.is_null() {
            None
        } else {
            Some(Self(raw))
        }
    }

    fn as_raw(&self) -> SC_HANDLE {
        self.0
    }
}

impl Drop for OwnedScHandle {
    fn drop(&mut self) {
        if !self.0.is_null() {
            unsafe {
                CloseServiceHandle(self.0);
            }
        }
    }
}

fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

unsafe fn read_c_wide_str(ptr: *const u16) -> String {
    if ptr.is_null() {
        return String::new();
    }
    let mut len = 0usize;
    while *ptr.add(len) != 0 {
        len += 1;
    }
    let slice = std::slice::from_raw_parts(ptr, len);
    String::from_utf16_lossy(slice)
}

fn current_windows_filetime() -> u64 {
    // Unix epoch (1970-01-01) -> Windows FILETIME epoch (1601-01-01) offset in 100ns ticks.
    const EPOCH_DIFF_TICKS: u64 = 116_444_736_000_000_000;
    let unix_secs = chrono::Utc::now().timestamp().max(0) as u64;
    unix_secs.saturating_mul(10_000_000).saturating_add(EPOCH_DIFF_TICKS)
}

// ---------------------------------------------------------------------------
// Startup Apps Manager (Registry Run keys + Startup folders + StartupApproved)
// ---------------------------------------------------------------------------

const RUN_KEY_PATH: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_WOW64_KEY_PATH: &str = r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run";
const APPROVED_RUN_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const APPROVED_RUN32_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run32";
const APPROVED_FOLDER_PATH: &str =
    r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\StartupFolder";

fn startup_approved_target(source: StartupSource) -> Option<(HKEY, &'static str, u32)> {
    match source {
        StartupSource::RegistryHkcu => Some((HKEY_CURRENT_USER, APPROVED_RUN_PATH, 0)),
        StartupSource::RegistryHklm => Some((HKEY_LOCAL_MACHINE, APPROVED_RUN_PATH, 0)),
        StartupSource::RegistryHklmWow64 => {
            Some((HKEY_LOCAL_MACHINE, APPROVED_RUN32_PATH, 0))
        }
        StartupSource::StartupFolderUser => Some((HKEY_CURRENT_USER, APPROVED_FOLDER_PATH, 0)),
        StartupSource::StartupFolderCommon => Some((HKEY_LOCAL_MACHINE, APPROVED_FOLDER_PATH, 0)),
        _ => None,
    }
}

fn read_startup_approved_map(root: HKEY, subkey: &str, wow_flags: u32) -> HashMap<String, bool> {
    let mut map = HashMap::new();
    let subkey_w = to_wide_null(subkey);
    let mut hkey: HKEY = null_mut();
    let status = unsafe {
        RegOpenKeyExW(
            root,
            subkey_w.as_ptr(),
            0,
            KEY_READ | wow_flags,
            &mut hkey,
        )
    };
    if status != ERROR_SUCCESS || hkey.is_null() {
        return map;
    }
    let _guard = OwnedRegKey(hkey);

    let mut index: u32 = 0;
    loop {
        let mut name_buf = vec![0u16; 512];
        let mut name_len: u32 = name_buf.len() as u32;
        let mut value_type: u32 = 0;
        let mut data_buf = vec![0u8; 64];
        let mut data_len: u32 = data_buf.len() as u32;

        let rc = unsafe {
            RegEnumValueW(
                _guard.as_raw(),
                index,
                name_buf.as_mut_ptr(),
                &mut name_len,
                null_mut(),
                &mut value_type,
                data_buf.as_mut_ptr(),
                &mut data_len,
            )
        };
        if rc == ERROR_NO_MORE_ITEMS {
            break;
        }
        index += 1;
        if rc != ERROR_SUCCESS || value_type != REG_BINARY {
            continue;
        }
        let name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
        let enabled = crate::platform::is_startup_approved_enabled(&data_buf[..data_len as usize]);
        map.insert(name.to_ascii_lowercase(), enabled);
    }

    map
}

fn enum_run_key(
    root: HKEY,
    run_subkey: &str,
    approved_subkey: &str,
    wow_flags: u32,
    location_label: &str,
    source: StartupSource,
    scope: StartupScope,
    requires_elevation: bool,
    out: &mut Vec<StartupEntry>,
) {
    let approved = read_startup_approved_map(root, approved_subkey, wow_flags);
    let subkey_w = to_wide_null(run_subkey);
    let mut hkey: HKEY = null_mut();
    let status = unsafe {
        RegOpenKeyExW(
            root,
            subkey_w.as_ptr(),
            0,
            KEY_READ | wow_flags,
            &mut hkey,
        )
    };
    if status != ERROR_SUCCESS || hkey.is_null() {
        return;
    }
    let _guard = OwnedRegKey(hkey);

    let mut index: u32 = 0;
    loop {
        let mut name_buf = vec![0u16; 512];
        let mut name_len: u32 = name_buf.len() as u32;
        let mut value_type: u32 = 0;
        let mut data_buf = vec![0u8; 4096];
        let mut data_len: u32 = data_buf.len() as u32;

        let rc = unsafe {
            RegEnumValueW(
                _guard.as_raw(),
                index,
                name_buf.as_mut_ptr(),
                &mut name_len,
                null_mut(),
                &mut value_type,
                data_buf.as_mut_ptr(),
                &mut data_len,
            )
        };
        if rc == ERROR_NO_MORE_ITEMS {
            break;
        }
        index += 1;
        if rc != ERROR_SUCCESS || (value_type != REG_SZ && value_type != REG_EXPAND_SZ) {
            continue;
        }

        let name = String::from_utf16_lossy(&name_buf[..name_len as usize]);
        let word_count = (data_len as usize) / 2;
        let words = unsafe {
            std::slice::from_raw_parts(data_buf.as_ptr().cast::<u16>(), word_count)
        };
        let command = String::from_utf16_lossy(words)
            .trim_end_matches('\0')
            .to_string();
        if command.trim().is_empty() {
            continue;
        }

        let enabled = approved
            .get(&name.to_ascii_lowercase())
            .copied()
            .unwrap_or(true);
        let exe_path = crate::platform::parse_startup_command(&command);
        let exists_on_disk = exe_path
            .as_deref()
            .map(|p| std::path::Path::new(p).exists())
            .unwrap_or(false);

        out.push(StartupEntry {
            id: format!("{}::{name}", source.as_key()),
            publisher: resolve_startup_publisher(exe_path.as_deref(), &name),
            impact: crate::platform::estimate_startup_impact(&name, &command, enabled),
            name,
            command,
            executable_path: exe_path,
            location: location_label.to_string(),
            source,
            scope,
            enabled,
            exists_on_disk,
            requires_elevation,
        });
    }
}

fn enum_startup_folder(
    dir: std::path::PathBuf,
    approved_root: HKEY,
    approved_subkey: &str,
    source: StartupSource,
    scope: StartupScope,
    requires_elevation: bool,
    out: &mut Vec<StartupEntry>,
) {
    let approved = read_startup_approved_map(approved_root, approved_subkey, 0);
    let Ok(rd) = std::fs::read_dir(&dir) else {
        return;
    };
    let loc_label = dir.to_string_lossy().into_owned();

    for item in rd.flatten() {
        let path = item.path();
        if !path.is_file() {
            continue;
        }
        let file_name = item.file_name().to_string_lossy().into_owned();
        if file_name.eq_ignore_ascii_case("desktop.ini") {
            continue;
        }
        let display = path
            .file_stem()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| file_name.clone());
        let cmd = path.to_string_lossy().into_owned();
        let enabled = approved
            .get(&file_name.to_ascii_lowercase())
            .copied()
            .unwrap_or(true);

        out.push(StartupEntry {
            id: format!("{}::{file_name}", source.as_key()),
            publisher: resolve_startup_publisher(Some(&cmd), &display),
            impact: crate::platform::estimate_startup_impact(&display, &cmd, enabled),
            name: display,
            command: cmd.clone(),
            executable_path: Some(cmd),
            location: loc_label.clone(),
            source,
            scope,
            enabled,
            exists_on_disk: path.exists(),
            requires_elevation,
        });
    }
}

pub fn list_startup_entries() -> Result<StartupSnapshot, AppError> {
    let elevated = is_elevated();
    let mut entries = Vec::new();

    enum_run_key(
        HKEY_CURRENT_USER,
        RUN_KEY_PATH,
        APPROVED_RUN_PATH,
        0,
        r"HKCU\...\CurrentVersion\Run",
        StartupSource::RegistryHkcu,
        StartupScope::CurrentUser,
        false,
        &mut entries,
    );
    enum_run_key(
        HKEY_LOCAL_MACHINE,
        RUN_KEY_PATH,
        APPROVED_RUN_PATH,
        0,
        r"HKLM\...\CurrentVersion\Run",
        StartupSource::RegistryHklm,
        StartupScope::AllUsers,
        !elevated,
        &mut entries,
    );
    enum_run_key(
        HKEY_LOCAL_MACHINE,
        RUN_WOW64_KEY_PATH,
        APPROVED_RUN32_PATH,
        0,
        r"HKLM\...\WOW6432Node\...\Run",
        StartupSource::RegistryHklmWow64,
        StartupScope::AllUsers,
        !elevated,
        &mut entries,
    );

    if let Ok(appdata) = std::env::var("APPDATA") {
        let user_dir = std::path::PathBuf::from(appdata)
            .join(r"Microsoft\Windows\Start Menu\Programs\Startup");
        enum_startup_folder(
            user_dir,
            HKEY_CURRENT_USER,
            APPROVED_FOLDER_PATH,
            StartupSource::StartupFolderUser,
            StartupScope::CurrentUser,
            false,
            &mut entries,
        );
    }

    let program_data =
        std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".to_string());
    let common_dir = std::path::PathBuf::from(program_data)
        .join(r"Microsoft\Windows\Start Menu\Programs\Startup");
    enum_startup_folder(
        common_dir,
        HKEY_LOCAL_MACHINE,
        APPROVED_FOLDER_PATH,
        StartupSource::StartupFolderCommon,
        StartupScope::AllUsers,
        !elevated,
        &mut entries,
    );

    entries.sort_by(|a, b| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()));
    let enabled_count = entries.iter().filter(|e| e.enabled).count();
    let total_count = entries.len();

    Ok(StartupSnapshot {
        timestamp_ms: chrono::Utc::now().timestamp_millis(),
        total_count,
        enabled_count,
        disabled_count: total_count.saturating_sub(enabled_count),
        entries,
    })
}

pub fn set_startup_entry_enabled(id: &str, enabled: bool) -> Result<StartupEntry, AppError> {
    let (source_key, entry_name) = id.split_once("::").ok_or_else(|| AppError::InvalidInput {
        message: format!("Invalid startup entry ID '{id}'."),
    })?;
    let source = StartupSource::from_key(source_key).ok_or_else(|| AppError::InvalidInput {
        message: format!("Unknown startup source '{source_key}'."),
    })?;
    let (root, approved_subkey, wow_flags) = startup_approved_target(source).ok_or_else(|| {
        AppError::UnsupportedOperation {
            message: format!("Startup source '{source_key}' is not supported on Windows."),
            hint: "Select a Windows Registry or Startup Folder entry.".to_string(),
        }
    })?;

    let subkey_w = to_wide_null(approved_subkey);
    let mut hkey: HKEY = null_mut();
    let open_rc = unsafe {
        RegCreateKeyExW(
            root,
            subkey_w.as_ptr(),
            0,
            null_mut(),
            0,
            KEY_SET_VALUE | KEY_QUERY_VALUE | wow_flags,
            null_mut(),
            &mut hkey,
            null_mut(),
        )
    };
    if open_rc != ERROR_SUCCESS || hkey.is_null() {
        if open_rc == ERROR_ACCESS_DENIED {
            return Err(AppError::PermissionDenied {
                message: format!(
                    "Windows denied permission to modify startup entry '{entry_name}' (Error 5: Access Denied)."
                ),
                hint: "All-users (HKLM / ProgramData) startup items require running Better Task Manager as Administrator.".to_string(),
            });
        }
        return Err(AppError::OsError {
            message: format!("Failed to open StartupApproved registry key (Win32 error {open_rc})."),
            code: Some(open_rc as i32),
        });
    }
    let _guard = OwnedRegKey(hkey);

    let val_name_w = to_wide_null(entry_name);
    let payload = crate::platform::build_startup_approved_bytes(enabled, current_windows_filetime());
    let set_rc = unsafe {
        RegSetValueExW(
            _guard.as_raw(),
            val_name_w.as_ptr(),
            0,
            REG_BINARY,
            payload.as_ptr(),
            payload.len() as u32,
        )
    };
    if set_rc != ERROR_SUCCESS && set_rc != ERROR_FILE_NOT_FOUND {
        if set_rc == ERROR_ACCESS_DENIED {
            return Err(AppError::PermissionDenied {
                message: format!(
                    "Windows denied permission to toggle '{entry_name}' (Error 5: Access Denied)."
                ),
                hint: "Run Better Task Manager as Administrator to change machine-wide startup items.".to_string(),
            });
        }
        return Err(AppError::OsError {
            message: format!("Failed to write StartupApproved value (Win32 error {set_rc})."),
            code: Some(set_rc as i32),
        });
    }

    let snapshot = list_startup_entries()?;
    snapshot
        .entries
        .into_iter()
        .find(|e| e.id == id)
        .ok_or_else(|| AppError::InvalidInput {
            message: format!("Startup entry '{id}' was not found after update."),
        })
}

// ---------------------------------------------------------------------------
// Windows Services Manager (Service Control Manager)
// ---------------------------------------------------------------------------

fn map_service_state(raw: u32) -> ServiceState {
    match raw {
        SERVICE_RUNNING => ServiceState::Running,
        SERVICE_STOPPED => ServiceState::Stopped,
        SERVICE_START_PENDING => ServiceState::StartPending,
        SERVICE_STOP_PENDING => ServiceState::StopPending,
        SERVICE_PAUSED => ServiceState::Paused,
        SERVICE_PAUSE_PENDING => ServiceState::PausePending,
        SERVICE_CONTINUE_PENDING => ServiceState::ContinuePending,
        _ => ServiceState::Unknown,
    }
}

fn query_service_details(
    scm: SC_HANDLE,
    service_name: &str,
) -> (ServiceStartupType, Option<String>, Option<String>, Option<String>) {
    let name_w = to_wide_null(service_name);
    let raw_svc = unsafe { OpenServiceW(scm, name_w.as_ptr(), SERVICE_QUERY_CONFIG) };
    let Some(svc) = OwnedScHandle::from_raw(raw_svc) else {
        return (ServiceStartupType::Unknown, None, None, None);
    };

    let mut startup_type = ServiceStartupType::Unknown;
    let mut binary_path: Option<String> = None;
    let mut account: Option<String> = None;

    let mut needed: u32 = 0;
    unsafe {
        QueryServiceConfigW(svc.as_raw(), null_mut(), 0, &mut needed);
    }
    if needed > 0 {
        let mut buf = vec![0u8; needed as usize];
        let ok = unsafe {
            QueryServiceConfigW(
                svc.as_raw(),
                buf.as_mut_ptr().cast::<QUERY_SERVICE_CONFIGW>(),
                needed,
                &mut needed,
            )
        };
        if ok != 0 {
            let cfg = unsafe { &*buf.as_ptr().cast::<QUERY_SERVICE_CONFIGW>() };
            startup_type = match cfg.dwStartType {
                SERVICE_AUTO_START => ServiceStartupType::Automatic,
                SERVICE_DEMAND_START => ServiceStartupType::Manual,
                SERVICE_DISABLED => ServiceStartupType::Disabled,
                SERVICE_BOOT_START | SERVICE_SYSTEM_START => ServiceStartupType::System,
                _ => ServiceStartupType::Unknown,
            };
            let bin = unsafe { read_c_wide_str(cfg.lpBinaryPathName) };
            if !bin.is_empty() {
                binary_path = Some(bin);
            }
            let acct = unsafe { read_c_wide_str(cfg.lpServiceStartName) };
            if !acct.is_empty() {
                account = Some(acct);
            }
        }
    }

    if matches!(startup_type, ServiceStartupType::Automatic) {
        let mut delayed_needed: u32 = 0;
        let mut delayed = SERVICE_DELAYED_AUTO_START_INFO {
            fDelayedAutostart: 0,
        };
        let ok = unsafe {
            QueryServiceConfig2W(
                svc.as_raw(),
                SERVICE_CONFIG_DELAYED_AUTO_START_INFO,
                (&mut delayed as *mut SERVICE_DELAYED_AUTO_START_INFO).cast(),
                std::mem::size_of::<SERVICE_DELAYED_AUTO_START_INFO>() as u32,
                &mut delayed_needed,
            )
        };
        if ok != 0 && delayed.fDelayedAutostart != 0 {
            startup_type = ServiceStartupType::AutomaticDelayed;
        }
    }

    let mut description: Option<String> = None;
    let mut desc_needed: u32 = 0;
    unsafe {
        QueryServiceConfig2W(
            svc.as_raw(),
            SERVICE_CONFIG_DESCRIPTION,
            null_mut(),
            0,
            &mut desc_needed,
        );
    }
    if desc_needed > 0 {
        let mut desc_buf = vec![0u8; desc_needed as usize];
        let ok = unsafe {
            QueryServiceConfig2W(
                svc.as_raw(),
                SERVICE_CONFIG_DESCRIPTION,
                desc_buf.as_mut_ptr(),
                desc_needed,
                &mut desc_needed,
            )
        };
        if ok != 0 {
            let sd = unsafe { &*desc_buf.as_ptr().cast::<SERVICE_DESCRIPTIONW>() };
            let text = unsafe { read_c_wide_str(sd.lpDescription) };
            if !text.trim().is_empty() {
                description = Some(text);
            }
        }
    }

    (startup_type, binary_path, account, description)
}

pub fn list_services() -> Result<ServicesSnapshot, AppError> {
    let raw_scm = unsafe {
        OpenSCManagerW(
            null_mut(),
            null_mut(),
            SC_MANAGER_ENUMERATE_SERVICE | SC_MANAGER_CONNECT,
        )
    };
    let Some(scm) = OwnedScHandle::from_raw(raw_scm) else {
        let err = unsafe { GetLastError() };
        return Err(AppError::OsError {
            message: format!("Failed to open Windows Service Control Manager (error {err})."),
            code: Some(err as i32),
        });
    };

    let mut bytes_needed: u32 = 0;
    let mut services_returned: u32 = 0;
    let mut resume_handle: u32 = 0;

    let _ = unsafe {
        EnumServicesStatusExW(
            scm.as_raw(),
            SC_ENUM_PROCESS_INFO,
            SERVICE_WIN32,
            SERVICE_STATE_ALL,
            null_mut(),
            0,
            &mut bytes_needed,
            &mut services_returned,
            &mut resume_handle,
            null_mut(),
        )
    };

    let mut buf = vec![0u8; (bytes_needed as usize).max(65_536)];
    let mut ok = 0;
    for _ in 0..3 {
        services_returned = 0;
        resume_handle = 0;
        ok = unsafe {
            EnumServicesStatusExW(
                scm.as_raw(),
                SC_ENUM_PROCESS_INFO,
                SERVICE_WIN32,
                SERVICE_STATE_ALL,
                buf.as_mut_ptr(),
                buf.len() as u32,
                &mut bytes_needed,
                &mut services_returned,
                &mut resume_handle,
                null_mut(),
            )
        };
        if ok != 0 {
            break;
        }
        let err = unsafe { GetLastError() };
        if err == ERROR_MORE_DATA || err == ERROR_INSUFFICIENT_BUFFER {
            buf.resize(buf.len() + (bytes_needed as usize).max(16_384), 0);
        } else {
            return Err(AppError::OsError {
                message: format!("Failed to enumerate Windows services (error {err})."),
                code: Some(err as i32),
            });
        }
    }
    if ok == 0 {
        return Err(AppError::OsError {
            message: "Windows service enumeration exceeded buffer retry limit.".to_string(),
            code: None,
        });
    }

    let mut entries = Vec::with_capacity(services_returned as usize);
    let rows = unsafe {
        std::slice::from_raw_parts(
            buf.as_ptr().cast::<ENUM_SERVICE_STATUS_PROCESSW>(),
            services_returned as usize,
        )
    };

    for row in rows {
        let name = unsafe { read_c_wide_str(row.lpServiceName) };
        let display_name = unsafe { read_c_wide_str(row.lpDisplayName) };
        let state = map_service_state(row.ServiceStatusProcess.dwCurrentState);
        let pid = (row.ServiceStatusProcess.dwProcessId != 0)
            .then_some(row.ServiceStatusProcess.dwProcessId);
        let is_protected = crate::platform::is_protected_windows_service(&name);
        let can_stop = !is_protected
            && matches!(state, ServiceState::Running)
            && (row.ServiceStatusProcess.dwControlsAccepted & SERVICE_ACCEPT_STOP) != 0;

        let (startup_type, binary_path, account, description) =
            query_service_details(scm.as_raw(), &name);

        entries.push(ServiceEntry {
            name,
            display_name,
            description,
            state,
            startup_type,
            pid,
            binary_path,
            account,
            can_stop,
            is_protected,
        });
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
    let total_count = entries.len();

    Ok(ServicesSnapshot {
        timestamp_ms: chrono::Utc::now().timestamp_millis(),
        total_count,
        running_count,
        stopped_count,
        entries,
    })
}

fn query_current_service_state(svc: SC_HANDLE) -> ServiceState {
    let mut status_proc = SERVICE_STATUS_PROCESS {
        dwServiceType: 0,
        dwCurrentState: 0,
        dwControlsAccepted: 0,
        dwWin32ExitCode: 0,
        dwServiceSpecificExitCode: 0,
        dwCheckPoint: 0,
        dwWaitHint: 0,
        dwProcessId: 0,
        dwServiceFlags: 0,
    };
    let mut needed: u32 = 0;
    let ok = unsafe {
        QueryServiceStatusEx(
            svc,
            SC_STATUS_PROCESS_INFO,
            (&mut status_proc as *mut SERVICE_STATUS_PROCESS).cast(),
            std::mem::size_of::<SERVICE_STATUS_PROCESS>() as u32,
            &mut needed,
        )
    };
    if ok != 0 {
        map_service_state(status_proc.dwCurrentState)
    } else {
        ServiceState::Unknown
    }
}

fn wait_for_service_state(svc: SC_HANDLE, target: ServiceState) -> ServiceState {
    let start = std::time::Instant::now();
    let mut state = query_current_service_state(svc);
    while state != target && start.elapsed() < std::time::Duration::from_secs(4) {
        std::thread::sleep(std::time::Duration::from_millis(150));
        state = query_current_service_state(svc);
    }
    state
}

fn map_service_win_error(service_name: &str, verb: &str, err: u32) -> AppError {
    if err == ERROR_ACCESS_DENIED {
        AppError::PermissionDenied {
            message: format!(
                "Windows denied permission to {verb} service '{service_name}' (Error 5: Access Denied)."
            ),
            hint: "Controlling Windows services requires running Better Task Manager as Administrator."
                .to_string(),
        }
    } else {
        AppError::OsError {
            message: format!("Failed to {verb} service '{service_name}' (Win32 error {err})."),
            code: Some(err as i32),
        }
    }
}

pub fn control_service(
    service_name: &str,
    action: ServiceAction,
) -> Result<ServiceActionResult, AppError> {
    if matches!(action, ServiceAction::Stop | ServiceAction::Restart)
        && crate::platform::is_protected_windows_service(service_name)
    {
        return Err(AppError::PermissionDenied {
            message: format!(
                "Service '{service_name}' is protected and cannot be stopped or restarted."
            ),
            hint: "Stopping core Windows RPC, security, or event services can destabilize the OS."
                .to_string(),
        });
    }

    let raw_scm = unsafe { OpenSCManagerW(null_mut(), null_mut(), SC_MANAGER_CONNECT) };
    let Some(scm) = OwnedScHandle::from_raw(raw_scm) else {
        let err = unsafe { GetLastError() };
        return Err(map_service_win_error(service_name, "connect SCM for", err));
    };

    let access = match action {
        ServiceAction::Start => SERVICE_START | SERVICE_QUERY_STATUS,
        ServiceAction::Stop => SERVICE_STOP | SERVICE_QUERY_STATUS,
        ServiceAction::Restart => SERVICE_STOP | SERVICE_START | SERVICE_QUERY_STATUS,
    };
    let verb = match action {
        ServiceAction::Start => "start",
        ServiceAction::Stop => "stop",
        ServiceAction::Restart => "restart",
    };

    let name_w = to_wide_null(service_name);
    let raw_svc = unsafe { OpenServiceW(scm.as_raw(), name_w.as_ptr(), access) };
    let Some(svc) = OwnedScHandle::from_raw(raw_svc) else {
        let err = unsafe { GetLastError() };
        return Err(map_service_win_error(service_name, verb, err));
    };

    let new_state = match action {
        ServiceAction::Start => {
            let ok = unsafe { StartServiceW(svc.as_raw(), 0, null_mut()) };
            if ok == 0 {
                let err = unsafe { GetLastError() };
                if err != ERROR_SERVICE_ALREADY_RUNNING {
                    return Err(map_service_win_error(service_name, "start", err));
                }
            }
            wait_for_service_state(svc.as_raw(), ServiceState::Running)
        }
        ServiceAction::Stop => {
            let mut st = SERVICE_STATUS {
                dwServiceType: 0,
                dwCurrentState: 0,
                dwControlsAccepted: 0,
                dwWin32ExitCode: 0,
                dwServiceSpecificExitCode: 0,
                dwCheckPoint: 0,
                dwWaitHint: 0,
            };
            let ok = unsafe { ControlService(svc.as_raw(), SERVICE_CONTROL_STOP, &mut st) };
            if ok == 0 {
                let err = unsafe { GetLastError() };
                if err != ERROR_SERVICE_NOT_ACTIVE {
                    return Err(map_service_win_error(service_name, "stop", err));
                }
            }
            wait_for_service_state(svc.as_raw(), ServiceState::Stopped)
        }
        ServiceAction::Restart => {
            let mut st = SERVICE_STATUS {
                dwServiceType: 0,
                dwCurrentState: 0,
                dwControlsAccepted: 0,
                dwWin32ExitCode: 0,
                dwServiceSpecificExitCode: 0,
                dwCheckPoint: 0,
                dwWaitHint: 0,
            };
            let stop_ok = unsafe { ControlService(svc.as_raw(), SERVICE_CONTROL_STOP, &mut st) };
            if stop_ok == 0 {
                let err = unsafe { GetLastError() };
                if err != ERROR_SERVICE_NOT_ACTIVE {
                    return Err(map_service_win_error(service_name, "stop", err));
                }
            }
            let _ = wait_for_service_state(svc.as_raw(), ServiceState::Stopped);
            let start_ok = unsafe { StartServiceW(svc.as_raw(), 0, null_mut()) };
            if start_ok == 0 {
                let err = unsafe { GetLastError() };
                if err != ERROR_SERVICE_ALREADY_RUNNING {
                    return Err(map_service_win_error(service_name, "restart", err));
                }
            }
            wait_for_service_state(svc.as_raw(), ServiceState::Running)
        }
    };

    Ok(ServiceActionResult {
        service_name: service_name.to_string(),
        action: verb.to_string(),
        new_state,
        new_startup_type: None,
        message: format!("Service '{service_name}' {verb} completed (state: {new_state:?})."),
    })
}

pub fn set_service_startup_type(
    service_name: &str,
    startup_type: ServiceStartupType,
) -> Result<ServiceActionResult, AppError> {
    if crate::platform::is_protected_windows_service(service_name) {
        return Err(AppError::PermissionDenied {
            message: format!(
                "Service '{service_name}' is protected and its startup type cannot be modified."
            ),
            hint: "Modifying critical OS service startup policies can prevent Windows from booting or securing itself.".to_string(),
        });
    }

    let (raw_start, delayed_flag): (u32, Option<i32>) = match startup_type {
        ServiceStartupType::Automatic => (SERVICE_AUTO_START, Some(0)),
        ServiceStartupType::AutomaticDelayed => (SERVICE_AUTO_START, Some(1)),
        ServiceStartupType::Manual => (SERVICE_DEMAND_START, None),
        ServiceStartupType::Disabled => (SERVICE_DISABLED, None),
        ServiceStartupType::System | ServiceStartupType::Unknown => {
            return Err(AppError::InvalidInput {
                message: "Selected startup type cannot be set manually.".to_string(),
            });
        }
    };

    let raw_scm = unsafe { OpenSCManagerW(null_mut(), null_mut(), SC_MANAGER_CONNECT) };
    let Some(scm) = OwnedScHandle::from_raw(raw_scm) else {
        let err = unsafe { GetLastError() };
        return Err(map_service_win_error(
            service_name,
            "connect SCM for",
            err,
        ));
    };

    let name_w = to_wide_null(service_name);
    let raw_svc = unsafe {
        OpenServiceW(
            scm.as_raw(),
            name_w.as_ptr(),
            SERVICE_CHANGE_CONFIG | SERVICE_QUERY_STATUS,
        )
    };
    let Some(svc) = OwnedScHandle::from_raw(raw_svc) else {
        let err = unsafe { GetLastError() };
        return Err(map_service_win_error(
            service_name,
            "change startup type of",
            err,
        ));
    };

    let ok = unsafe {
        ChangeServiceConfigW(
            svc.as_raw(),
            SERVICE_NO_CHANGE,
            raw_start,
            SERVICE_NO_CHANGE,
            null_mut(),
            null_mut(),
            null_mut(),
            null_mut(),
            null_mut(),
            null_mut(),
            null_mut(),
        )
    };
    if ok == 0 {
        let err = unsafe { GetLastError() };
        return Err(map_service_win_error(
            service_name,
            "change startup type of",
            err,
        ));
    }

    if let Some(flag) = delayed_flag {
        let info = SERVICE_DELAYED_AUTO_START_INFO {
            fDelayedAutostart: flag,
        };
        unsafe {
            ChangeServiceConfig2W(
                svc.as_raw(),
                SERVICE_CONFIG_DELAYED_AUTO_START_INFO,
                (&info as *const SERVICE_DELAYED_AUTO_START_INFO).cast(),
            );
        }
    }

    let state = query_current_service_state(svc.as_raw());
    Ok(ServiceActionResult {
        service_name: service_name.to_string(),
        action: "set_startup_type".to_string(),
        new_state: state,
        new_startup_type: Some(startup_type),
        message: format!("Updated startup type for '{service_name}'."),
    })
}

// ---------------------------------------------------------------------------
// Best-effort Windows Toast Notification (no console flash, XML-escaped env vars)
// ---------------------------------------------------------------------------

fn escape_xml_text(raw: &str) -> String {
    raw.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

pub fn send_desktop_notification(title: &str, body: &str) {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let ps_script = r#"
$ErrorActionPreference = 'SilentlyContinue'
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
$xml = New-Object Windows.Data.Xml.Dom.XmlDocument
$xml.LoadXml("<toast><visual><binding template='ToastGeneric'><text>$env:BTM_TOAST_TITLE</text><text>$env:BTM_TOAST_BODY</text></binding></visual></toast>")
$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\WindowsPowerShell\v1.0\powershell.exe').Show($toast)
"#;

    let _ = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps_script])
        .env("BTM_TOAST_TITLE", escape_xml_text(title))
        .env("BTM_TOAST_BODY", escape_xml_text(body))
        .creation_flags(CREATE_NO_WINDOW)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn();
}

// ---------------------------------------------------------------------------
// PE FileVersionInfo CompanyName Publisher Lookup
// ---------------------------------------------------------------------------

fn read_pe_company_name(path: &str) -> Option<String> {
    let ext_lc = path.rsplit('.').next()?.to_ascii_lowercase();
    if ext_lc != "exe" && ext_lc != "dll" && ext_lc != "sys" {
        return None;
    }
    if !std::path::Path::new(path).is_file() {
        return None;
    }

    let path_w = to_wide_null(path);
    let mut handle: u32 = 0;
    let size = unsafe { GetFileVersionInfoSizeW(path_w.as_ptr(), &mut handle) };
    if size == 0 || size > 16 * 1024 * 1024 {
        return None;
    }

    let mut buffer = vec![0u8; size as usize];
    let ok = unsafe {
        GetFileVersionInfoW(path_w.as_ptr(), handle, size, buffer.as_mut_ptr().cast())
    };
    if ok == 0 {
        return None;
    }

    let mut langs: Vec<(u16, u16)> = Vec::new();
    let trans_key = to_wide_null(r"\VarFileInfo\Translation");
    let mut trans_ptr: *mut core::ffi::c_void = null_mut();
    let mut trans_len: u32 = 0;
    if unsafe {
        VerQueryValueW(
            buffer.as_ptr().cast(),
            trans_key.as_ptr(),
            &mut trans_ptr,
            &mut trans_len,
        )
    } != 0
        && !trans_ptr.is_null()
        && trans_len >= 4
    {
        let count = (trans_len as usize) / 4;
        let words = unsafe { std::slice::from_raw_parts(trans_ptr.cast::<u16>(), count * 2) };
        for chunk in words.chunks_exact(2) {
            langs.push((chunk[0], chunk[1]));
        }
    }

    for fallback in [(0x0409u16, 0x04B0u16), (0x0409u16, 0x04E4u16)] {
        if !langs.contains(&fallback) {
            langs.push(fallback);
        }
    }

    for (lang, cp) in langs {
        let query = to_wide_null(&format!(r"\StringFileInfo\{lang:04X}{cp:04X}\CompanyName"));
        let mut val_ptr: *mut core::ffi::c_void = null_mut();
        let mut val_len: u32 = 0;
        let found = unsafe {
            VerQueryValueW(
                buffer.as_ptr().cast(),
                query.as_ptr(),
                &mut val_ptr,
                &mut val_len,
            )
        };
        if found != 0 && !val_ptr.is_null() && val_len > 0 {
            let slice =
                unsafe { std::slice::from_raw_parts(val_ptr.cast::<u16>(), val_len as usize) };
            let text = String::from_utf16_lossy(slice)
                .trim_matches('\0')
                .trim()
                .to_string();
            if !text.is_empty() {
                return Some(text);
            }
        }
    }

    None
}

fn resolve_startup_publisher(exe_path: Option<&str>, name: &str) -> Option<String> {
    if let Some(p) = exe_path {
        if let Some(company) = read_pe_company_name(p) {
            return Some(company);
        }
    }
    crate::platform::infer_publisher(exe_path, name)
}

// ---------------------------------------------------------------------------
// UAC Elevation Relaunch & External Browser URL Opener
// ---------------------------------------------------------------------------

pub fn launch_elevated_self() -> Result<(), AppError> {
    let exe = std::env::current_exe().map_err(|err| AppError::OsError {
        message: format!("Failed to resolve executable path for elevation: {err}"),
        code: err.raw_os_error(),
    })?;
    let exe_w = to_wide_null(&exe.to_string_lossy());
    let verb_w = to_wide_null("runas");

    let rc = unsafe {
        ShellExecuteW(
            null_mut(),
            verb_w.as_ptr(),
            exe_w.as_ptr(),
            null_mut(),
            null_mut(),
            SW_SHOWNORMAL,
        )
    } as isize;

    if rc <= 32 {
        let code = unsafe { GetLastError() };
        if rc == 5 || code == 5 || code == 1223 {
            return Err(AppError::PermissionDenied {
                message: "UAC elevation prompt was canceled or denied.".to_string(),
                hint: "Click 'Yes' on the Windows User Account Control prompt to restart as Administrator.".to_string(),
            });
        }
        return Err(AppError::OsError {
            message: format!("Failed to relaunch as Administrator (ShellExecuteW code {rc}, Win32 error {code})."),
            code: Some(code as i32),
        });
    }
    Ok(())
}

pub fn open_external_url(url: &str) -> Result<(), AppError> {
    let trimmed = url.trim();
    if !(trimmed.starts_with("https://") || trimmed.starts_with("http://")) {
        return Err(AppError::InvalidInput {
            message: "Only http:// and https:// URLs can be opened externally.".to_string(),
        });
    }
    let verb_w = to_wide_null("open");
    let url_w = to_wide_null(trimmed);
    let rc = unsafe {
        ShellExecuteW(
            null_mut(),
            verb_w.as_ptr(),
            url_w.as_ptr(),
            null_mut(),
            null_mut(),
            SW_SHOWNORMAL,
        )
    } as isize;
    if rc <= 32 {
        let code = unsafe { GetLastError() };
        return Err(AppError::OsError {
            message: format!("Windows could not open the URL (code {rc}, Win32 error {code})."),
            code: Some(code as i32),
        });
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Launch at Windows Login (HKCU Run + StartupApproved)
// ---------------------------------------------------------------------------

const BTM_RUN_VALUE_NAME: &str = "BetterTaskManager";

pub fn sync_launch_at_login(enabled: bool, minimized: bool) -> Result<(), AppError> {
    let subkey_w = to_wide_null(RUN_KEY_PATH);
    let name_w = to_wide_null(BTM_RUN_VALUE_NAME);
    let mut hkey: HKEY = null_mut();
    let mut disp: u32 = 0;

    let status = unsafe {
        RegCreateKeyExW(
            HKEY_CURRENT_USER,
            subkey_w.as_ptr(),
            0,
            null_mut(),
            0,
            KEY_SET_VALUE | KEY_QUERY_VALUE,
            null_mut(),
            &mut hkey,
            &mut disp,
        )
    };
    if status != ERROR_SUCCESS || hkey.is_null() {
        return Err(AppError::OsError {
            message: format!("Failed to open HKCU Run key (error {status})."),
            code: Some(status as i32),
        });
    }
    let _run_guard = OwnedRegKey(hkey);

    if !enabled {
        let del_rc = unsafe { RegDeleteValueW(hkey, name_w.as_ptr()) };
        if del_rc != ERROR_SUCCESS && del_rc != ERROR_FILE_NOT_FOUND {
            return Err(AppError::OsError {
                message: format!("Failed to remove startup entry (error {del_rc})."),
                code: Some(del_rc as i32),
            });
        }
        return Ok(());
    }

    let exe = std::env::current_exe().map_err(|err| AppError::OsError {
        message: format!("Failed to resolve executable path: {err}"),
        code: err.raw_os_error(),
    })?;
    let exe_str = exe.to_string_lossy();
    let cmd = if minimized {
        format!("\"{exe_str}\" --minimized")
    } else {
        format!("\"{exe_str}\"")
    };
    let cmd_w = to_wide_null(&cmd);
    let byte_len = (cmd_w.len() * std::mem::size_of::<u16>()) as u32;

    let set_rc = unsafe {
        RegSetValueExW(
            hkey,
            name_w.as_ptr(),
            0,
            REG_SZ,
            cmd_w.as_ptr().cast(),
            byte_len,
        )
    };
    if set_rc != ERROR_SUCCESS {
        return Err(AppError::OsError {
            message: format!("Failed to save launch-at-login value (error {set_rc})."),
            code: Some(set_rc as i32),
        });
    }

    // Ensure Task Manager StartupApproved\Run marks BetterTaskManager as enabled.
    let approved_subkey_w = to_wide_null(APPROVED_RUN_PATH);
    let mut approved_key: HKEY = null_mut();
    let app_rc = unsafe {
        RegCreateKeyExW(
            HKEY_CURRENT_USER,
            approved_subkey_w.as_ptr(),
            0,
            null_mut(),
            0,
            KEY_SET_VALUE,
            null_mut(),
            &mut approved_key,
            &mut disp,
        )
    };
    if app_rc == ERROR_SUCCESS && !approved_key.is_null() {
        let _approved_guard = OwnedRegKey(approved_key);
        let bytes = crate::platform::build_startup_approved_bytes(true, 0);
        unsafe {
            let _ = RegSetValueExW(
                approved_key,
                name_w.as_ptr(),
                0,
                REG_BINARY,
                bytes.as_ptr(),
                bytes.len() as u32,
            );
        }
    }

    Ok(())
}

// ---------------------------------------------------------------------------
// Dynamic NVML GPU Hardware Sensors (zero extra crates, NVIDIA driver DLL)
// ---------------------------------------------------------------------------

#[repr(C)]
#[derive(Clone, Copy)]
struct NvmlPciInfo {
    bus_id_legacy: [u8; 16],
    domain: u32,
    bus: u32,
    device: u32,
    pci_device_id: u32,
    pci_sub_system_id: u32,
    bus_id: [u8; 32],
    _pad: [u8; 64],
}

#[repr(C)]
#[derive(Clone, Copy)]
struct NvmlUtilization {
    gpu: u32,
    memory: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
struct NvmlMemory {
    total: u64,
    free: u64,
    used: u64,
}

type NvmlHandle = *mut core::ffi::c_void;
type FnNvmlInit = unsafe extern "C" fn() -> i32;
type FnNvmlShutdown = unsafe extern "C" fn() -> i32;
type FnNvmlDeviceGetCount = unsafe extern "C" fn(*mut u32) -> i32;
type FnNvmlDeviceGetHandleByIndex = unsafe extern "C" fn(u32, *mut NvmlHandle) -> i32;
type FnNvmlDeviceGetName = unsafe extern "C" fn(NvmlHandle, *mut u8, u32) -> i32;
type FnNvmlDeviceGetPciInfo = unsafe extern "C" fn(NvmlHandle, *mut NvmlPciInfo) -> i32;
type FnNvmlDeviceGetTemperature = unsafe extern "C" fn(NvmlHandle, i32, *mut u32) -> i32;
type FnNvmlDeviceGetFanSpeed = unsafe extern "C" fn(NvmlHandle, *mut u32) -> i32;
type FnNvmlDeviceGetClockInfo = unsafe extern "C" fn(NvmlHandle, i32, *mut u32) -> i32;
type FnNvmlDeviceGetPowerUsage = unsafe extern "C" fn(NvmlHandle, *mut u32) -> i32;
type FnNvmlDeviceGetEnforcedPowerLimit = unsafe extern "C" fn(NvmlHandle, *mut u32) -> i32;
type FnNvmlDeviceGetUtilizationRates = unsafe extern "C" fn(NvmlHandle, *mut NvmlUtilization) -> i32;
type FnNvmlDeviceGetMemoryInfo = unsafe extern "C" fn(NvmlHandle, *mut NvmlMemory) -> i32;

#[derive(Debug, Clone, Default)]
pub struct WinNvmlSample {
    pub pci_bus: u32,
    pub pci_device: u32,
    pub name: String,
    pub temperature_c: Option<f32>,
    pub fan_speed_percent: Option<u32>,
    pub core_clock_mhz: Option<u32>,
    pub memory_clock_mhz: Option<u32>,
    pub power_draw_watts: Option<f32>,
    pub power_limit_watts: Option<f32>,
    pub usage_percent: Option<f32>,
    pub used_memory_bytes: Option<u64>,
    pub total_memory_bytes: Option<u64>,
}

pub struct WinNvmlMonitor {
    module: HMODULE,
    shutdown: Option<FnNvmlShutdown>,
    get_count: FnNvmlDeviceGetCount,
    get_handle: FnNvmlDeviceGetHandleByIndex,
    get_name: Option<FnNvmlDeviceGetName>,
    get_pci: Option<FnNvmlDeviceGetPciInfo>,
    get_temp: Option<FnNvmlDeviceGetTemperature>,
    get_fan: Option<FnNvmlDeviceGetFanSpeed>,
    get_clock: Option<FnNvmlDeviceGetClockInfo>,
    get_power: Option<FnNvmlDeviceGetPowerUsage>,
    get_power_limit: Option<FnNvmlDeviceGetEnforcedPowerLimit>,
    get_util: Option<FnNvmlDeviceGetUtilizationRates>,
    get_mem: Option<FnNvmlDeviceGetMemoryInfo>,
}

impl WinNvmlMonitor {
    pub fn new() -> Option<Self> {
        unsafe {
            let candidates = [
                "nvml.dll",
                r"C:\Program Files\NVIDIA Corporation\NVSMI\nvml.dll",
            ];
            let mut module: HMODULE = null_mut();
            for path in candidates {
                let w = to_wide_null(path);
                let h = LoadLibraryW(w.as_ptr());
                if !h.is_null() {
                    module = h;
                    break;
                }
            }
            if module.is_null() {
                return None;
            }

            macro_rules! load_opt {
                ($sym:literal, $ty:ty) => {{
                    let p = GetProcAddress(module, concat!($sym, "\0").as_ptr());
                    p.map(|f| std::mem::transmute::<_, $ty>(f))
                }};
            }

            let init: Option<FnNvmlInit> = load_opt!("nvmlInit_v2", FnNvmlInit);
            let init = init.or_else(|| load_opt!("nvmlInit", FnNvmlInit));
            let shutdown: Option<FnNvmlShutdown> = load_opt!("nvmlShutdown", FnNvmlShutdown);
            let get_count: Option<FnNvmlDeviceGetCount> =
                load_opt!("nvmlDeviceGetCount_v2", FnNvmlDeviceGetCount)
                    .or_else(|| load_opt!("nvmlDeviceGetCount", FnNvmlDeviceGetCount));
            let get_handle: Option<FnNvmlDeviceGetHandleByIndex> =
                load_opt!("nvmlDeviceGetHandleByIndex_v2", FnNvmlDeviceGetHandleByIndex)
                    .or_else(|| load_opt!("nvmlDeviceGetHandleByIndex", FnNvmlDeviceGetHandleByIndex));

            let (Some(init), Some(get_count), Some(get_handle)) = (init, get_count, get_handle)
            else {
                let _ = FreeLibrary(module);
                return None;
            };

            if init() != 0 {
                let _ = FreeLibrary(module);
                return None;
            }

            Some(Self {
                module,
                shutdown,
                get_count,
                get_handle,
                get_name: load_opt!("nvmlDeviceGetName", FnNvmlDeviceGetName),
                get_pci: load_opt!("nvmlDeviceGetPciInfo_v3", FnNvmlDeviceGetPciInfo)
                    .or_else(|| load_opt!("nvmlDeviceGetPciInfo_v2", FnNvmlDeviceGetPciInfo))
                    .or_else(|| load_opt!("nvmlDeviceGetPciInfo", FnNvmlDeviceGetPciInfo)),
                get_temp: load_opt!("nvmlDeviceGetTemperature", FnNvmlDeviceGetTemperature),
                get_fan: load_opt!("nvmlDeviceGetFanSpeed", FnNvmlDeviceGetFanSpeed),
                get_clock: load_opt!("nvmlDeviceGetClockInfo", FnNvmlDeviceGetClockInfo),
                get_power: load_opt!("nvmlDeviceGetPowerUsage", FnNvmlDeviceGetPowerUsage),
                get_power_limit: load_opt!(
                    "nvmlDeviceGetEnforcedPowerLimit",
                    FnNvmlDeviceGetEnforcedPowerLimit
                ),
                get_util: load_opt!(
                    "nvmlDeviceGetUtilizationRates",
                    FnNvmlDeviceGetUtilizationRates
                ),
                get_mem: load_opt!("nvmlDeviceGetMemoryInfo", FnNvmlDeviceGetMemoryInfo),
            })
        }
    }

    pub fn sample(&self) -> Vec<WinNvmlSample> {
        let mut count: u32 = 0;
        if unsafe { (self.get_count)(&mut count) } != 0 || count == 0 {
            return Vec::new();
        }
        let mut out = Vec::with_capacity(count.min(8) as usize);
        for idx in 0..count.min(8) {
            let mut dev: NvmlHandle = null_mut();
            if unsafe { (self.get_handle)(idx, &mut dev) } != 0 || dev.is_null() {
                continue;
            }
            let mut sample = WinNvmlSample::default();

            if let Some(f) = self.get_name {
                let mut buf = [0u8; 96];
                if unsafe { f(dev, buf.as_mut_ptr(), buf.len() as u32) } == 0 {
                    let end = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
                    sample.name = String::from_utf8_lossy(&buf[..end]).trim().to_string();
                }
            }
            if let Some(f) = self.get_pci {
                let mut pci: NvmlPciInfo = unsafe { std::mem::zeroed() };
                if unsafe { f(dev, &mut pci) } == 0 {
                    sample.pci_bus = pci.bus;
                    sample.pci_device = pci.device;
                }
            }
            if let Some(f) = self.get_temp {
                let mut t: u32 = 0;
                // NVML_TEMPERATURE_GPU = 0
                if unsafe { f(dev, 0, &mut t) } == 0 {
                    sample.temperature_c = Some(t as f32);
                }
            }
            if let Some(f) = self.get_fan {
                let mut fan: u32 = 0;
                if unsafe { f(dev, &mut fan) } == 0 {
                    sample.fan_speed_percent = Some(fan.min(100));
                }
            }
            if let Some(f) = self.get_clock {
                let mut core_clk: u32 = 0;
                let mut mem_clk: u32 = 0;
                // NVML_CLOCK_GRAPHICS = 0, NVML_CLOCK_MEM = 2
                if unsafe { f(dev, 0, &mut core_clk) } == 0 {
                    sample.core_clock_mhz = Some(core_clk);
                }
                if unsafe { f(dev, 2, &mut mem_clk) } == 0 {
                    sample.memory_clock_mhz = Some(mem_clk);
                }
            }
            if let Some(f) = self.get_power {
                let mut mw: u32 = 0;
                if unsafe { f(dev, &mut mw) } == 0 {
                    sample.power_draw_watts = Some(mw as f32 / 1000.0);
                }
            }
            if let Some(f) = self.get_power_limit {
                let mut mw: u32 = 0;
                if unsafe { f(dev, &mut mw) } == 0 {
                    sample.power_limit_watts = Some(mw as f32 / 1000.0);
                }
            }
            if let Some(f) = self.get_util {
                let mut u: NvmlUtilization = unsafe { std::mem::zeroed() };
                if unsafe { f(dev, &mut u) } == 0 {
                    sample.usage_percent = Some((u.gpu as f32).clamp(0.0, 100.0));
                }
            }
            if let Some(f) = self.get_mem {
                let mut m: NvmlMemory = unsafe { std::mem::zeroed() };
                if unsafe { f(dev, &mut m) } == 0 && m.total > 0 {
                    sample.used_memory_bytes = Some(m.used);
                    sample.total_memory_bytes = Some(m.total);
                }
            }
            out.push(sample);
        }
        out
    }
}

impl Drop for WinNvmlMonitor {
    fn drop(&mut self) {
        unsafe {
            if let Some(shutdown) = self.shutdown {
                let _ = shutdown();
            }
            if !self.module.is_null() {
                let _ = FreeLibrary(self.module);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Windows Power Plans (powrprof.dll via Win32::System::Power)
// ---------------------------------------------------------------------------

fn read_power_friendly_name(guid: &windows_sys::core::GUID) -> String {
    let mut size: u32 = 0;
    unsafe {
        let _ = PowerReadFriendlyName(null_mut(), guid, null_mut(), null_mut(), null_mut(), &mut size);
    }
    if size == 0 || size > 4096 {
        return crate::platform::format_windows_guid_parts(guid.data1, guid.data2, guid.data3, guid.data4);
    }
    let mut buf = vec![0u8; size as usize];
    let rc = unsafe {
        PowerReadFriendlyName(
            null_mut(),
            guid,
            null_mut(),
            null_mut(),
            buf.as_mut_ptr(),
            &mut size,
        )
    };
    if rc != ERROR_SUCCESS {
        return crate::platform::format_windows_guid_parts(guid.data1, guid.data2, guid.data3, guid.data4);
    }
    let words = unsafe { std::slice::from_raw_parts(buf.as_ptr().cast::<u16>(), (size as usize) / 2) };
    let name = String::from_utf16_lossy(words)
        .trim_end_matches('\0')
        .trim()
        .to_string();
    if name.is_empty() {
        crate::platform::format_windows_guid_parts(guid.data1, guid.data2, guid.data3, guid.data4)
    } else {
        name
    }
}

pub fn list_power_plans() -> Result<crate::models::PowerPlansSnapshot, AppError> {
    use crate::models::{FocusModeStatus, PowerPlanInfo, PowerPlansSnapshot};

    let mut active_ptr: *mut windows_sys::core::GUID = null_mut();
    let active_guid = if unsafe { PowerGetActiveScheme(null_mut(), &mut active_ptr) } == ERROR_SUCCESS
        && !active_ptr.is_null()
    {
        let g = unsafe { *active_ptr };
        unsafe {
            let _ = LocalFree(active_ptr.cast());
        }
        Some(crate::platform::format_windows_guid_parts(
            g.data1, g.data2, g.data3, g.data4,
        ))
    } else {
        None
    };

    let mut plans = Vec::new();
    let mut idx: u32 = 0;
    loop {
        let mut guid: windows_sys::core::GUID = unsafe { std::mem::zeroed() };
        let mut buf_size = std::mem::size_of::<windows_sys::core::GUID>() as u32;
        let rc = unsafe {
            PowerEnumerate(
                null_mut(),
                null_mut(),
                null_mut(),
                ACCESS_SCHEME,
                idx,
                (&mut guid as *mut windows_sys::core::GUID).cast(),
                &mut buf_size,
            )
        };
        if rc == ERROR_NO_MORE_ITEMS {
            break;
        }
        idx += 1;
        if rc != ERROR_SUCCESS {
            if idx > 64 {
                break;
            }
            continue;
        }
        let guid_str = crate::platform::format_windows_guid_parts(
            guid.data1, guid.data2, guid.data3, guid.data4,
        );
        let name = read_power_friendly_name(&guid);
        let active = active_guid
            .as_deref()
            .map(|a| a.eq_ignore_ascii_case(&guid_str))
            .unwrap_or(false);
        plans.push(PowerPlanInfo {
            guid: guid_str,
            name,
            active,
        });
    }

    Ok(PowerPlansSnapshot {
        supported: true,
        active_guid,
        plans,
        focus_mode: FocusModeStatus {
            active: false,
            manual_active: false,
            matched_process: None,
            active_power_plan_guid: None,
            previous_power_plan_guid: None,
            previous_power_plan_name: None,
            suppressing_alert_notifications: false,
        },
        note: None,
    })
}

pub fn set_active_power_plan(guid_str: &str) -> Result<String, AppError> {
    let (data1, data2, data3, data4) = crate::platform::parse_windows_guid_parts(guid_str)
        .ok_or_else(|| AppError::InvalidInput {
            message: format!("Invalid Windows power plan GUID '{guid_str}'."),
        })?;
    let guid = windows_sys::core::GUID {
        data1,
        data2,
        data3,
        data4,
    };
    let rc = unsafe { PowerSetActiveScheme(null_mut(), &guid) };
    if rc != ERROR_SUCCESS {
        if rc == ERROR_ACCESS_DENIED {
            return Err(AppError::PermissionDenied {
                message: format!("Windows denied permission to switch power plan '{guid_str}' (Error 5: Access Denied)."),
                hint: "Restart Better Task Manager as Administrator to change restricted power schemes.".to_string(),
            });
        }
        return Err(AppError::OsError {
            message: format!("Failed to activate power plan '{guid_str}' (Windows error {rc})."),
            code: Some(rc as i32),
        });
    }
    Ok(format!("Switched power plan to {}.", read_power_friendly_name(&guid)))
}

// ---------------------------------------------------------------------------
// Process Suspend / Resume (ntdll NtSuspendProcess / NtResumeProcess)
// ---------------------------------------------------------------------------

type FnNtProcessOp = unsafe extern "system" fn(HANDLE) -> i32;

pub fn set_process_suspended(pid: u32, suspended: bool) -> Result<ProcessActionResult, AppError> {
    if pid == 0 || pid == 4 || pid == std::process::id() {
        return Err(AppError::PermissionDenied {
            message: format!("Cannot suspend or resume protected PID {pid}."),
            hint: "Kernel processes and Better Task Manager itself are protected.".to_string(),
        });
    }

    let handle = unsafe { OpenProcess(PROCESS_SUSPEND_RESUME, 0, pid) };
    if handle.is_null() {
        let code = unsafe { GetLastError() };
        if code == ERROR_ACCESS_DENIED {
            return Err(AppError::PermissionDenied {
                message: format!(
                    "Windows denied permission to {} PID {pid} (Error 5: Access Denied).",
                    if suspended { "suspend" } else { "resume" }
                ),
                hint: "Run Better Task Manager as Administrator for elevated processes; PPL/system processes remain protected.".to_string(),
            });
        }
        return Err(AppError::OsError {
            message: format!("Failed to open PID {pid} for suspend/resume (Win32 error {code})."),
            code: Some(code as i32),
        });
    }
    let _guard = OwnedHandle(handle);

    let ntdll_w = to_wide_null("ntdll.dll");
    let ntdll = unsafe { GetModuleHandleW(ntdll_w.as_ptr()) };
    if ntdll.is_null() {
        return Err(AppError::OsError {
            message: "Could not locate ntdll.dll.".to_string(),
            code: None,
        });
    }
    let sym = if suspended {
        b"NtSuspendProcess\0".as_ptr()
    } else {
        b"NtResumeProcess\0".as_ptr()
    };
    let proc_addr = unsafe { GetProcAddress(ntdll, sym) }.ok_or_else(|| AppError::OsError {
        message: "Required ntdll suspend/resume routine was unavailable.".to_string(),
        code: None,
    })?;
    let func: FnNtProcessOp = unsafe { std::mem::transmute(proc_addr) };
    let status = unsafe { func(handle) };
    if status != 0 {
        // STATUS_ACCESS_DENIED = 0xC0000022
        if status == 0xC000_0022u32 as i32 {
            return Err(AppError::PermissionDenied {
                message: format!("Windows denied permission to {} PID {pid} (Access Denied).", if suspended { "suspend" } else { "resume" }),
                hint: "Restart Better Task Manager as Administrator for elevated processes.".to_string(),
            });
        }
        return Err(AppError::OsError {
            message: format!("NTSTATUS error 0x{:08X} updating suspend state for PID {pid}.", status as u32),
            code: Some(status),
        });
    }

    Ok(ProcessActionResult {
        pid,
        action: if suspended { "suspend" } else { "resume" }.to_string(),
        message: if suspended {
            format!("Suspended PID {pid}.")
        } else {
            format!("Resumed PID {pid}.")
        },
        new_priority: None,
    })
}

// ---------------------------------------------------------------------------
// File Lock Lookup (Windows Restart Manager API)
// ---------------------------------------------------------------------------

struct OwnedRmSession(u32);
impl Drop for OwnedRmSession {
    fn drop(&mut self) {
        unsafe {
            let _ = RmEndSession(self.0);
        }
    }
}

pub fn find_file_locks(path: &str) -> Result<crate::models::FileLockLookupResult, AppError> {
    use crate::models::{FileLockHolder, FileLockLookupResult};

    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidInput {
            message: "File or folder path cannot be empty.".to_string(),
        });
    }

    let mut session_handle: u32 = 0;
    let mut session_key = [0u16; (CCH_RM_SESSION_KEY as usize) + 1];
    let rc = unsafe { RmStartSession(&mut session_handle, 0, session_key.as_mut_ptr()) };
    if rc != ERROR_SUCCESS {
        return Err(AppError::OsError {
            message: format!("Failed to start Windows Restart Manager session (error {rc})."),
            code: Some(rc as i32),
        });
    }
    let _session = OwnedRmSession(session_handle);

    let file_w = to_wide_null(trimmed);
    let files = [file_w.as_ptr()];
    let reg_rc = unsafe {
        RmRegisterResources(
            session_handle,
            1,
            files.as_ptr(),
            0,
            null_mut(),
            0,
            null_mut(),
        )
    };
    if reg_rc != ERROR_SUCCESS {
        return Err(AppError::OsError {
            message: format!("Restart Manager could not inspect '{trimmed}' (error {reg_rc})."),
            code: Some(reg_rc as i32),
        });
    }

    let mut needed: u32 = 0;
    let mut proc_info_count: u32 = 0;
    let mut reboot_reasons: u32 = 0;
    let first_rc = unsafe {
        RmGetList(
            session_handle,
            &mut needed,
            &mut proc_info_count,
            null_mut(),
            &mut reboot_reasons,
        )
    };

    if first_rc == ERROR_SUCCESS && needed == 0 {
        return Ok(FileLockLookupResult {
            path: trimmed.to_string(),
            supported: true,
            holders: Vec::new(),
            note: Some("No processes reported locking this file via Restart Manager.".to_string()),
        });
    }
    if first_rc != ERROR_MORE_DATA && first_rc != ERROR_SUCCESS {
        return Err(AppError::OsError {
            message: format!("Restart Manager lookup failed (error {first_rc})."),
            code: Some(first_rc as i32),
        });
    }

    let mut infos: Vec<RM_PROCESS_INFO> =
        vec![unsafe { std::mem::zeroed() }; needed as usize];
    proc_info_count = needed;
    let second_rc = unsafe {
        RmGetList(
            session_handle,
            &mut needed,
            &mut proc_info_count,
            infos.as_mut_ptr(),
            &mut reboot_reasons,
        )
    };
    if second_rc != ERROR_SUCCESS {
        return Err(AppError::OsError {
            message: format!("Restart Manager failed retrieving lock list (error {second_rc})."),
            code: Some(second_rc as i32),
        });
    }

    let mut holders = Vec::with_capacity(proc_info_count as usize);
    for info in infos.into_iter().take(proc_info_count as usize) {
        let name = {
            let end = info
                .strAppName
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(info.strAppName.len());
            String::from_utf16_lossy(&info.strAppName[..end])
                .trim()
                .to_string()
        };
        let svc_raw = {
            let end = info
                .strServiceShortName
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(info.strServiceShortName.len());
            String::from_utf16_lossy(&info.strServiceShortName[..end])
                .trim()
                .to_string()
        };
        let app_type = match info.ApplicationType {
            1 => "Main Window",
            2 => "Other Window",
            3 => "Service",
            4 => "Explorer",
            5 => "Console",
            1000 => "Critical",
            _ => "Application",
        }
        .to_string();
        holders.push(FileLockHolder {
            pid: info.Process.dwProcessId,
            name: if name.is_empty() {
                format!("PID {}", info.Process.dwProcessId)
            } else {
                name
            },
            app_type,
            service_name: if svc_raw.is_empty() {
                None
            } else {
                Some(svc_raw)
            },
        });
    }

    Ok(FileLockLookupResult {
        path: trimmed.to_string(),
        supported: true,
        holders,
        note: None,
    })
}

// ---------------------------------------------------------------------------
// Windows Scheduled Tasks Manager (PowerShell env-var safe bridge)
// ---------------------------------------------------------------------------

pub fn list_scheduled_tasks() -> Result<crate::models::ScheduledTasksSnapshot, AppError> {
    use crate::models::{ScheduledTaskEntry, ScheduledTaskState, ScheduledTasksSnapshot};
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let ps_script = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$ErrorActionPreference = 'SilentlyContinue'
$tasks = Get-ScheduledTask | ForEach-Object {
  $info = Get-ScheduledTaskInfo -TaskName $_.TaskName -TaskPath $_.TaskPath -ErrorAction SilentlyContinue
  $acts = ($_.Actions | ForEach-Object {
    if ($_.Execute) { ($_.Execute + ' ' + ($_.Arguments -join ' ')).Trim() }
    elseif ($_.ClassId) { 'COM ' + $_.ClassId }
    else { '' }
  }) -join ' | '
  [pscustomobject]@{
    name = [string]$_.TaskName
    path = [string]$_.TaskPath
    state = [string]$_.State
    author = if ($_.Author) { [string]$_.Author } else { $null }
    description = if ($_.Description) { [string]$_.Description } else { $null }
    actions = [string]$acts
    lastRunTime = if ($info -and $info.LastRunTime -and $info.LastRunTime.Year -gt 1999) { $info.LastRunTime.ToString('o') } else { $null }
    nextRunTime = if ($info -and $info.NextRunTime -and $info.NextRunTime.Year -gt 1999) { $info.NextRunTime.ToString('o') } else { $null }
    lastTaskResult = if ($info) { [int64]$info.LastTaskResult } else { $null }
  }
}
@($tasks) | ConvertTo-Json -Compress -Depth 3
"#;

    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps_script])
        .creation_flags(CREATE_NO_WINDOW)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|err| AppError::OsError {
            message: format!("Failed to query Windows Task Scheduler: {err}"),
            code: err.raw_os_error(),
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(AppError::OsError {
            message: if stderr.is_empty() {
                "Task Scheduler query exited with an error.".to_string()
            } else {
                stderr
            },
            code: output.status.code(),
        });
    }

    let raw_json = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let parsed: Vec<serde_json::Value> = if raw_json.is_empty() {
        Vec::new()
    } else if raw_json.starts_with('[') {
        serde_json::from_str(&raw_json).unwrap_or_default()
    } else {
        serde_json::from_str::<serde_json::Value>(&raw_json)
            .map(|v| vec![v])
            .unwrap_or_default()
    };

    let mut entries = Vec::with_capacity(parsed.len());
    for item in parsed {
        let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
        let path = item.get("path").and_then(|v| v.as_str()).unwrap_or("\\").to_string();
        if name.is_empty() {
            continue;
        }
        let state_str = item.get("state").and_then(|v| v.as_str()).unwrap_or("");
        let state = match state_str.to_ascii_lowercase().as_str() {
            "ready" | "3" => ScheduledTaskState::Ready,
            "running" | "4" => ScheduledTaskState::Running,
            "disabled" | "1" => ScheduledTaskState::Disabled,
            "queued" | "2" => ScheduledTaskState::Queued,
            _ => ScheduledTaskState::Unknown,
        };
        let enabled = !matches!(state, ScheduledTaskState::Disabled);
        let is_microsoft = path.to_ascii_lowercase().starts_with(r"\microsoft\");
        let protected = crate::platform::is_protected_scheduled_task(&path, &name);

        entries.push(ScheduledTaskEntry {
            id: format!("{path}{name}"),
            name,
            path,
            state,
            enabled,
            author: item.get("author").and_then(|v| v.as_str()).map(String::from),
            description: item.get("description").and_then(|v| v.as_str()).map(String::from),
            actions: item.get("actions").and_then(|v| v.as_str()).unwrap_or("").to_string(),
            last_run_time: item.get("lastRunTime").and_then(|v| v.as_str()).map(String::from),
            next_run_time: item.get("nextRunTime").and_then(|v| v.as_str()).map(String::from),
            last_task_result: item.get("lastTaskResult").and_then(|v| v.as_i64()),
            is_microsoft,
            protected,
        });
    }

    entries.sort_by(|a, b| {
        a.is_microsoft
            .cmp(&b.is_microsoft)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    let ready_count = entries.iter().filter(|e| matches!(e.state, ScheduledTaskState::Ready)).count();
    let running_count = entries.iter().filter(|e| matches!(e.state, ScheduledTaskState::Running)).count();
    let disabled_count = entries.iter().filter(|e| matches!(e.state, ScheduledTaskState::Disabled)).count();

    Ok(ScheduledTasksSnapshot {
        supported: true,
        is_elevated: is_elevated(),
        total_count: entries.len(),
        ready_count,
        running_count,
        disabled_count,
        entries,
        note: None,
    })
}

pub fn set_scheduled_task_enabled(
    task_path: &str,
    task_name: &str,
    enabled: bool,
) -> Result<crate::models::ScheduledTaskActionResult, AppError> {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};

    if !enabled && crate::platform::is_protected_scheduled_task(task_path, task_name) {
        return Err(AppError::PermissionDenied {
            message: format!("'{task_name}' is a protected Windows core scheduled task."),
            hint: "Disabling core Defender, Windows Update, servicing, or system restore tasks is blocked to keep Windows stable.".to_string(),
        });
    }

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let ps_script = if enabled {
        "Enable-ScheduledTask -TaskPath $env:BTM_TASK_PATH -TaskName $env:BTM_TASK_NAME -ErrorAction Stop | Out-Null"
    } else {
        "Disable-ScheduledTask -TaskPath $env:BTM_TASK_PATH -TaskName $env:BTM_TASK_NAME -ErrorAction Stop | Out-Null"
    };

    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps_script])
        .env("BTM_TASK_PATH", task_path)
        .env("BTM_TASK_NAME", task_name)
        .creation_flags(CREATE_NO_WINDOW)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|err| AppError::OsError {
            message: format!("Failed to update scheduled task '{task_name}': {err}"),
            code: err.raw_os_error(),
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let lc = stderr.to_ascii_lowercase();
        if lc.contains("access is denied") || lc.contains("access denied") || lc.contains("permission") {
            return Err(AppError::PermissionDenied {
                message: format!("Windows denied permission to modify scheduled task '{task_name}'."),
                hint: "Restart Better Task Manager as Administrator to modify elevated or system scheduled tasks.".to_string(),
            });
        }
        return Err(AppError::OsError {
            message: if stderr.is_empty() {
                format!("Failed to update scheduled task '{task_name}'.")
            } else {
                stderr
            },
            code: output.status.code(),
        });
    }

    Ok(crate::models::ScheduledTaskActionResult {
        path: task_path.to_string(),
        name: task_name.to_string(),
        action: if enabled { "enable" } else { "disable" }.to_string(),
        message: format!(
            "Scheduled task '{task_name}' {}.",
            if enabled { "enabled" } else { "disabled" }
        ),
    })
}

pub fn run_scheduled_task_now(
    task_path: &str,
    task_name: &str,
) -> Result<crate::models::ScheduledTaskActionResult, AppError> {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let ps_script =
        "Start-ScheduledTask -TaskPath $env:BTM_TASK_PATH -TaskName $env:BTM_TASK_NAME -ErrorAction Stop";

    let output = Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps_script])
        .env("BTM_TASK_PATH", task_path)
        .env("BTM_TASK_NAME", task_name)
        .creation_flags(CREATE_NO_WINDOW)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .output()
        .map_err(|err| AppError::OsError {
            message: format!("Failed to start scheduled task '{task_name}': {err}"),
            code: err.raw_os_error(),
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let lc = stderr.to_ascii_lowercase();
        if lc.contains("access is denied") || lc.contains("access denied") || lc.contains("permission") {
            return Err(AppError::PermissionDenied {
                message: format!("Windows denied permission to run scheduled task '{task_name}'."),
                hint: "Restart Better Task Manager as Administrator to trigger elevated scheduled tasks.".to_string(),
            });
        }
        return Err(AppError::OsError {
            message: if stderr.is_empty() {
                format!("Failed to start scheduled task '{task_name}'.")
            } else {
                stderr
            },
            code: output.status.code(),
        });
    }

    Ok(crate::models::ScheduledTaskActionResult {
        path: task_path.to_string(),
        name: task_name.to_string(),
        action: "run".to_string(),
        message: format!("Started scheduled task '{task_name}'."),
    })
}

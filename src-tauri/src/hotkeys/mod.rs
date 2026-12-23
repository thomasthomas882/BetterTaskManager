use std::sync::{Arc, Mutex};

use tauri::AppHandle;

use crate::error::AppError;
use crate::models::HotkeyStatus;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedHotkey {
    pub ctrl: bool,
    pub alt: bool,
    pub shift: bool,
    pub win: bool,
    pub vk: u32,
    pub normalized: String,
}

pub fn parse_hotkey(spec: &str) -> Result<ParsedHotkey, AppError> {
    let mut ctrl = false;
    let mut alt = false;
    let mut shift = false;
    let mut win = false;
    let mut key_token: Option<(u32, String)> = None;

    for raw in spec.split('+') {
        let token = raw.trim();
        if token.is_empty() {
            continue;
        }
        match token.to_ascii_lowercase().as_str() {
            "ctrl" | "control" => ctrl = true,
            "alt" => alt = true,
            "shift" => shift = true,
            "win" | "super" | "meta" | "cmd" => win = true,
            other => {
                if key_token.is_some() {
                    return Err(AppError::InvalidInput {
                        message: format!("Hotkey '{spec}' must contain only one primary key."),
                    });
                }
                let parsed = parse_key_vk(other).ok_or_else(|| AppError::InvalidInput {
                    message: format!("Unsupported hotkey key '{token}' in '{spec}'."),
                })?;
                key_token = Some(parsed);
            }
        }
    }

    if !(ctrl || alt || shift || win) {
        return Err(AppError::InvalidInput {
            message: format!(
                "Hotkey '{spec}' must include at least one modifier (Ctrl, Alt, Shift, or Win)."
            ),
        });
    }

    let Some((vk, key_label)) = key_token else {
        return Err(AppError::InvalidInput {
            message: format!("Hotkey '{spec}' is missing a primary key."),
        });
    };

    let mut parts: Vec<String> = Vec::new();
    if ctrl {
        parts.push("Ctrl".to_string());
    }
    if alt {
        parts.push("Alt".to_string());
    }
    if shift {
        parts.push("Shift".to_string());
    }
    if win {
        parts.push("Win".to_string());
    }
    parts.push(key_label);

    Ok(ParsedHotkey {
        ctrl,
        alt,
        shift,
        win,
        vk,
        normalized: parts.join("+"),
    })
}

fn parse_key_vk(key: &str) -> Option<(u32, String)> {
    if key.len() == 1 {
        let ch = key.as_bytes()[0];
        if ch.is_ascii_alphabetic() {
            let up = ch.to_ascii_uppercase();
            return Some((up as u32, (up as char).to_string()));
        }
        if ch.is_ascii_digit() {
            return Some((ch as u32, (ch as char).to_string()));
        }
    }
    if let Some(num_str) = key.strip_prefix('f') {
        if let Ok(n) = num_str.parse::<u32>() {
            if (1..=12).contains(&n) {
                return Some((0x70 + (n - 1), format!("F{n}")));
            }
        }
    }
    match key {
        "space" => Some((0x20, "Space".to_string())),
        "tab" => Some((0x09, "Tab".to_string())),
        "insert" | "ins" => Some((0x2D, "Insert".to_string())),
        "home" => Some((0x24, "Home".to_string())),
        "end" => Some((0x23, "End".to_string())),
        _ => None,
    }
}

#[derive(Clone)]
struct HotkeyDesired {
    enabled: bool,
    show_main: String,
    toggle_hud: String,
}

pub struct HotkeyManager {
    desired: Arc<Mutex<HotkeyDesired>>,
    status: Arc<Mutex<HotkeyStatus>>,
    #[cfg(target_os = "windows")]
    thread_id: Mutex<Option<u32>>,
}

impl HotkeyManager {
    pub fn new() -> Self {
        let supported = cfg!(target_os = "windows");
        Self {
            desired: Arc::new(Mutex::new(HotkeyDesired {
                enabled: true,
                show_main: "Ctrl+Alt+B".to_string(),
                toggle_hud: "Ctrl+Alt+H".to_string(),
            })),
            status: Arc::new(Mutex::new(HotkeyStatus {
                supported,
                enabled: true,
                show_main: "Ctrl+Alt+B".to_string(),
                toggle_hud: "Ctrl+Alt+H".to_string(),
                show_main_active: false,
                toggle_hud_active: false,
                show_main_error: None,
                toggle_hud_error: None,
            })),
            #[cfg(target_os = "windows")]
            thread_id: Mutex::new(None),
        }
    }

    pub fn status(&self) -> HotkeyStatus {
        self.status.lock().map(|s| s.clone()).unwrap_or(HotkeyStatus {
            supported: cfg!(target_os = "windows"),
            enabled: false,
            show_main: "Ctrl+Alt+B".to_string(),
            toggle_hud: "Ctrl+Alt+H".to_string(),
            show_main_active: false,
            toggle_hud_active: false,
            show_main_error: None,
            toggle_hud_error: None,
        })
    }

    pub fn start(&self, app: AppHandle, enabled: bool, show_main: String, toggle_hud: String) {
        self.store_desired(enabled, &show_main, &toggle_hud);

        #[cfg(target_os = "windows")]
        {
            if self.thread_id.lock().map(|g| g.is_some()).unwrap_or(true) {
                self.signal_reload();
                return;
            }
            let desired = Arc::clone(&self.desired);
            let status = Arc::clone(&self.status);
            let (tid_tx, tid_rx) = std::sync::mpsc::sync_channel::<u32>(1);

            let _ = std::thread::Builder::new()
                .name("btm-hotkeys".to_string())
                .spawn(move || {
                    win::run_hotkey_loop(app, desired, status, tid_tx);
                });

            if let Ok(tid) = tid_rx.recv_timeout(std::time::Duration::from_secs(2)) {
                if let Ok(mut guard) = self.thread_id.lock() {
                    *guard = Some(tid);
                }
            }
        }

        #[cfg(not(target_os = "windows"))]
        {
            let _ = app;
        }
    }

    pub fn apply_settings(&self, enabled: bool, show_main: &str, toggle_hud: &str) {
        self.store_desired(enabled, show_main, toggle_hud);
        #[cfg(target_os = "windows")]
        self.signal_reload();
    }

    fn store_desired(&self, enabled: bool, show_main: &str, toggle_hud: &str) {
        if let Ok(mut d) = self.desired.lock() {
            d.enabled = enabled;
            d.show_main = show_main.trim().to_string();
            d.toggle_hud = toggle_hud.trim().to_string();
        }
        if let Ok(mut s) = self.status.lock() {
            s.enabled = enabled;
            s.show_main = show_main.trim().to_string();
            s.toggle_hud = toggle_hud.trim().to_string();
            if !enabled {
                s.show_main_active = false;
                s.toggle_hud_active = false;
                s.show_main_error = None;
                s.toggle_hud_error = None;
            }
        }
    }

    #[cfg(target_os = "windows")]
    fn signal_reload(&self) {
        if let Ok(guard) = self.thread_id.lock() {
            if let Some(tid) = *guard {
                unsafe {
                    windows_sys::Win32::UI::WindowsAndMessaging::PostThreadMessageW(
                        tid,
                        win::WM_RELOAD_HOTKEYS,
                        0,
                        0,
                    );
                }
            }
        }
    }
}

impl Default for HotkeyManager {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(target_os = "windows")]
mod win {
    use super::*;
    use std::ptr::null_mut;
    use windows_sys::Win32::Foundation::GetLastError;
    use windows_sys::Win32::System::Threading::GetCurrentThreadId;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        RegisterHotKey, UnregisterHotKey, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, MOD_WIN,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetMessageW, MSG, WM_APP, WM_HOTKEY, WM_QUIT,
    };

    const HOTKEY_SHOW_MAIN_ID: i32 = 1;
    const HOTKEY_TOGGLE_HUD_ID: i32 = 2;
    pub const WM_RELOAD_HOTKEYS: u32 = WM_APP + 1;

    fn register_one(id: i32, spec: &str) -> (bool, Option<String>) {
        let parsed = match parse_hotkey(spec) {
            Ok(p) => p,
            Err(err) => return (false, Some(err.to_string())),
        };
        let mut mods = MOD_NOREPEAT;
        if parsed.ctrl {
            mods |= MOD_CONTROL;
        }
        if parsed.alt {
            mods |= MOD_ALT;
        }
        if parsed.shift {
            mods |= MOD_SHIFT;
        }
        if parsed.win {
            mods |= MOD_WIN;
        }
        let ok = unsafe { RegisterHotKey(null_mut(), id, mods, parsed.vk) } != 0;
        if ok {
            (true, None)
        } else {
            let code = unsafe { GetLastError() };
            let msg = if code == 1409 {
                format!("Shortcut '{}' is already in use by another app.", parsed.normalized)
            } else {
                format!("Failed to register '{}' (Windows error {code}).", parsed.normalized)
            };
            (false, Some(msg))
        }
    }

    fn reload_registrations(
        desired: &Arc<Mutex<HotkeyDesired>>,
        status: &Arc<Mutex<HotkeyStatus>>,
    ) {
        unsafe {
            let _ = UnregisterHotKey(null_mut(), HOTKEY_SHOW_MAIN_ID);
            let _ = UnregisterHotKey(null_mut(), HOTKEY_TOGGLE_HUD_ID);
        }

        let cfg = desired.lock().map(|d| d.clone()).unwrap_or(HotkeyDesired {
            enabled: false,
            show_main: "Ctrl+Alt+B".to_string(),
            toggle_hud: "Ctrl+Alt+H".to_string(),
        });

        let (main_ok, main_err, hud_ok, hud_err) = if cfg.enabled {
            let (m_ok, m_err) = register_one(HOTKEY_SHOW_MAIN_ID, &cfg.show_main);
            let (h_ok, h_err) = register_one(HOTKEY_TOGGLE_HUD_ID, &cfg.toggle_hud);
            (m_ok, m_err, h_ok, h_err)
        } else {
            (false, None, false, None)
        };

        if let Ok(mut st) = status.lock() {
            st.supported = true;
            st.enabled = cfg.enabled;
            st.show_main = cfg.show_main;
            st.toggle_hud = cfg.toggle_hud;
            st.show_main_active = main_ok;
            st.toggle_hud_active = hud_ok;
            st.show_main_error = main_err;
            st.toggle_hud_error = hud_err;
        }
    }

    pub fn run_hotkey_loop(
        app: AppHandle,
        desired: Arc<Mutex<HotkeyDesired>>,
        status: Arc<Mutex<HotkeyStatus>>,
        tid_tx: std::sync::mpsc::SyncSender<u32>,
    ) {
        let tid = unsafe { GetCurrentThreadId() };
        let _ = tid_tx.send(tid);
        reload_registrations(&desired, &status);

        let mut msg: MSG = unsafe { std::mem::zeroed() };
        loop {
            let ret = unsafe { GetMessageW(&mut msg, null_mut(), 0, 0) };
            if ret <= 0 || msg.message == WM_QUIT {
                break;
            }
            if msg.message == WM_RELOAD_HOTKEYS {
                reload_registrations(&desired, &status);
            } else if msg.message == WM_HOTKEY {
                match msg.wParam as i32 {
                    HOTKEY_SHOW_MAIN_ID => {
                        crate::tray::focus_main_window(&app);
                    }
                    HOTKEY_TOGGLE_HUD_ID => {
                        let handle = app.clone();
                        tauri::async_runtime::spawn(async move {
                            let _ = crate::commands::window::toggle_mini_hud_inner(&handle).await;
                        });
                    }
                    _ => {}
                }
            }
        }

        unsafe {
            let _ = UnregisterHotKey(null_mut(), HOTKEY_SHOW_MAIN_ID);
            let _ = UnregisterHotKey(null_mut(), HOTKEY_TOGGLE_HUD_ID);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_and_rejects_invalid_hotkeys() {
        let p = parse_hotkey("ctrl + alt + m").expect("ctrl+alt+m");
        assert!(p.ctrl && p.alt && !p.shift && !p.win);
        assert_eq!(p.vk, b'M' as u32);
        assert_eq!(p.normalized, "Ctrl+Alt+M");

        let f = parse_hotkey("Shift+F10").expect("shift+f10");
        assert_eq!(f.vk, 0x79);
        assert_eq!(f.normalized, "Shift+F10");

        let sp = parse_hotkey("Ctrl+Win+Space").expect("ctrl+win+space");
        assert!(sp.ctrl && sp.win);
        assert_eq!(sp.vk, 0x20);

        assert!(parse_hotkey("M").is_err());
        assert!(parse_hotkey("Ctrl+Alt").is_err());
        assert!(parse_hotkey("Ctrl+A+B").is_err());
        assert!(parse_hotkey("Ctrl+UnknownKey").is_err());
    }
}

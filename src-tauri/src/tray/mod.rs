use std::sync::atomic::Ordering;

use tauri::menu::MenuBuilder;
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Manager};

use crate::commands::system::AppState;
use crate::models::TelemetrySnapshot;

pub const TRAY_ID: &str = "main-tray";

pub fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn init_system_tray(app: &App) -> tauri::Result<()> {
    let menu = MenuBuilder::new(app)
        .text("show", "Show Better Task Manager")
        .text("toggle_hud", "Toggle Mini HUD Overlay")
        .separator()
        .text("quit", "Quit Better Task Manager")
        .build()?;

    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .menu(&menu)
        .tooltip("Better Task Manager")
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                focus_main_window(tray.app_handle());
            }
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => {
                focus_main_window(app);
            }
            "toggle_hud" => {
                // Spawn asynchronously so WebviewWindowBuilder never deadlocks on Windows UI thread.
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = crate::commands::window::toggle_mini_hud_inner(&handle).await;
                });
            }
            "quit" => {
                if let Some(state) = app.try_state::<AppState>() {
                    state.allow_exit.store(true, Ordering::Relaxed);
                }
                app.exit(0);
            }
            _ => {}
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    let _tray = builder.build(app)?;
    Ok(())
}

pub fn update_tray_tooltip(app: &AppHandle, snapshot: &TelemetrySnapshot, enabled: bool) {
    let Some(tray) = app.tray_by_id(TRAY_ID) else {
        return;
    };

    if !enabled {
        let _ = tray.set_tooltip(Some("Better Task Manager"));
        return;
    }

    let cpu = snapshot.system.cpu.total_usage_percent;
    let mem_pct = snapshot.system.memory.usage_percent;
    let mem_used_gb = snapshot.system.memory.used_bytes as f64 / 1_073_741_824.0;
    let mem_total_gb = snapshot.system.memory.total_bytes as f64 / 1_073_741_824.0;

    let mut line = format!("CPU {cpu:.1}% | RAM {mem_pct:.1}% ({mem_used_gb:.1}/{mem_total_gb:.1} GB)");
    if let Some(gpu) = snapshot.system.gpus.iter().find(|g| g.usage_percent.is_some() || g.temperature_c.is_some()) {
        if let Some(gpu_pct) = gpu.usage_percent {
            line.push_str(&format!(" | GPU {gpu_pct:.0}%"));
            if let Some(temp_c) = gpu.temperature_c {
                line.push_str(&format!(" · {temp_c:.0}°C"));
            }
        } else if let Some(temp_c) = gpu.temperature_c {
            line.push_str(&format!(" | GPU {temp_c:.0}°C"));
        }
    }

    let mut tooltip = format!("Better Task Manager\n{line}");
    if tooltip.len() > 120 {
        let mut end = 120;
        while !tooltip.is_char_boundary(end) && end > 0 {
            end -= 1;
        }
        tooltip.truncate(end);
    }
    let _ = tray.set_tooltip(Some(&tooltip));
}

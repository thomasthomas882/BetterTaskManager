pub mod alerts;
pub mod commands;
pub mod disk;
pub mod error;
pub mod hotkeys;
pub mod icons;
pub mod models;
pub mod monitor;
pub mod platform;
pub mod power;
pub mod profiles;
pub mod storage;
pub mod tray;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::{Manager, WindowEvent};

use alerts::AlertEngine;
use commands::system::AppState;
use disk::{CleanupManager, DiskScanManager};
use hotkeys::HotkeyManager;
use icons::IconCache;
use monitor::MonitorHandle;
use power::PowerFocusManager;
use profiles::ProfileEngine;
use storage::ConfigStore;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let config = Arc::new(
        ConfigStore::new().expect("Failed to initialize local configuration store"),
    );
    let monitor =
        MonitorHandle::spawn().expect("Failed to initialize system telemetry monitor");
    let disk_scanner = Arc::new(DiskScanManager::new());
    let cleanup = Arc::new(CleanupManager::new());
    let profiles = Arc::new(
        ProfileEngine::new(Arc::clone(&config))
            .expect("Failed to initialize performance profile engine"),
    );
    let alerts = Arc::new(AlertEngine::new(Arc::clone(&config)));
    let hotkeys = Arc::new(HotkeyManager::new());
    let power_focus = Arc::new(PowerFocusManager::new(Arc::clone(&config)));
    let icons = Arc::new(IconCache::new());
    let allow_exit = Arc::new(AtomicBool::new(false));
    let watcher_handle = Arc::clone(&profiles);
    let hotkeys_handle = Arc::clone(&hotkeys);
    let config_handle = Arc::clone(&config);

    let app_state = AppState {
        monitor,
        config,
        disk_scanner,
        cleanup,
        profiles,
        alerts,
        hotkeys,
        power_focus,
        icons,
        allow_exit,
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(app_state)
        .setup(move |app| {
            watcher_handle.start_background_loop();
            if let Err(err) = tray::init_system_tray(app) {
                eprintln!("Warning: could not initialize system tray: {err}");
            }
            if let Ok(cfg) = config_handle.get_config() {
                hotkeys_handle.start(
                    app.handle().clone(),
                    cfg.settings.global_hotkeys_enabled,
                    cfg.settings.hotkey_show_main,
                    cfg.settings.hotkey_toggle_hud,
                );
            }
            if std::env::args().any(|arg| arg == "--minimized") {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.hide();
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let app = window.app_handle();
                    if let Some(state) = app.try_state::<AppState>() {
                        let exiting = state.allow_exit.load(Ordering::Relaxed);
                        let min_to_tray = state
                            .config
                            .get_config()
                            .map(|c| c.settings.minimize_to_tray)
                            .unwrap_or(false);
                        if !exiting && min_to_tray {
                            api.prevent_close();
                            let _ = window.hide();
                            return;
                        }
                    }
                    if let Some(hud) = app.get_webview_window("hud") {
                        let _ = hud.close();
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::system::get_host_info,
            commands::system::get_telemetry_snapshot,
            commands::system::copy_to_clipboard,
            commands::system::get_app_icons,
            commands::process::get_open_ports,
            commands::process::get_process_details,
            commands::process::terminate_process,
            commands::process::terminate_process_tree,
            commands::process::set_process_suspended,
            commands::process::set_process_priority,
            commands::process::set_process_affinity,
            commands::config::get_config,
            commands::config::update_settings,
            commands::config::reset_config,
            commands::disk::start_disk_scan,
            commands::disk::get_disk_scan_progress,
            commands::disk::cancel_disk_scan,
            commands::disk::get_disk_subtree,
            commands::disk::reveal_in_file_manager,
            commands::disk::trash_disk_item,
            commands::disk::save_cleanup_rule,
            commands::disk::delete_cleanup_rule,
            commands::disk::toggle_cleanup_rule,
            commands::disk::preview_cleanup_rule,
            commands::disk::execute_cleanup_rule,
            commands::disk::find_file_locks,
            commands::disk::get_cleanup_presets,
            commands::disk::scan_dev_artifacts,
            commands::profiles::save_performance_profile,
            commands::profiles::delete_performance_profile,
            commands::profiles::toggle_performance_profile,
            commands::profiles::run_performance_profiles_now,
            commands::profiles::get_profile_watcher_status,
            commands::profiles::set_profile_watcher_enabled,
            commands::profiles::clear_profile_enforcement_log,
            commands::startup::get_startup_entries,
            commands::startup::set_startup_entry_enabled,
            commands::services::get_services,
            commands::services::control_service,
            commands::services::set_service_startup_type,
            commands::tasks::get_scheduled_tasks,
            commands::tasks::set_scheduled_task_enabled,
            commands::tasks::run_scheduled_task_now,
            commands::alerts::get_alert_status,
            commands::alerts::save_alert_rule,
            commands::alerts::delete_alert_rule,
            commands::alerts::toggle_alert_rule,
            commands::alerts::set_alerts_enabled,
            commands::alerts::acknowledge_all_alerts,
            commands::alerts::clear_alert_events,
            commands::alerts::test_alert_rule,
            commands::power::get_power_status,
            commands::power::set_power_plan,
            commands::power::save_focus_mode_config,
            commands::power::set_focus_mode_manual,
            commands::power::get_hotkey_status,
            commands::window::toggle_mini_hud,
            commands::window::get_mini_hud_visible,
            commands::window::show_main_window,
            commands::window::set_hud_always_on_top,
            commands::window::restart_as_admin,
            commands::window::open_external_url,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Better Task Manager");
}

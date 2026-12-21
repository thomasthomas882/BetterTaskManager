pub mod commands;
pub mod disk;
pub mod error;
pub mod models;
pub mod monitor;
pub mod platform;
pub mod profiles;
pub mod storage;

use std::sync::Arc;

use commands::system::AppState;
use disk::{CleanupManager, DiskScanManager};
use monitor::MonitorHandle;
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
    let watcher_handle = Arc::clone(&profiles);

    let app_state = AppState {
        monitor,
        config,
        disk_scanner,
        cleanup,
        profiles,
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(app_state)
        .setup(move |_app| {
            watcher_handle.start_background_loop();
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::system::get_host_info,
            commands::system::get_telemetry_snapshot,
            commands::system::copy_to_clipboard,
            commands::process::get_open_ports,
            commands::process::get_process_details,
            commands::process::terminate_process,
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
            commands::profiles::save_performance_profile,
            commands::profiles::delete_performance_profile,
            commands::profiles::toggle_performance_profile,
            commands::profiles::run_performance_profiles_now,
            commands::profiles::get_profile_watcher_status,
            commands::profiles::set_profile_watcher_enabled,
            commands::profiles::clear_profile_enforcement_log,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Better Task Manager");
}

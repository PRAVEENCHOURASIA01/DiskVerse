//! DiskVerse core library.

pub mod access;
pub mod cleanup;
pub mod commands;
pub mod devapi;
pub mod docker;
pub mod model;
pub mod platform;
pub mod scanner;
pub mod state;
pub mod trash_ops;

use std::sync::Arc;
use tauri::Manager;

/// True when the binary was launched with `--dev-api`.
pub fn dev_api_flag<I: IntoIterator<Item = String>>(args: I) -> bool {
    args.into_iter().any(|a| a == "--dev-api")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let core = Arc::new(state::AppCore::default());
    let dev_api = Arc::new(devapi::DevApi::default());
    let start_api = dev_api_flag(std::env::args());

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(core.clone())
        .manage(dev_api.clone())
        .setup(move |app| {
            if start_api {
                let api = app.state::<Arc<devapi::DevApi>>().inner().clone();
                let core = core.clone();
                tauri::async_runtime::spawn(async move {
                    if let Err(e) = api.start(core).await {
                        eprintln!("DiskVerse Dev API failed to start: {e}");
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::start_scan,
            commands::cancel_scan,
            commands::get_scan_summary,
            commands::get_node,
            commands::search_nodes,
            commands::trash_path,
            commands::open_path,
            commands::reveal_path,
            commands::get_cleanup_candidates,
            commands::get_docker_disk_usage,
            commands::docker_prune,
            commands::check_disk_access,
            commands::open_full_disk_access_settings,
            commands::list_drives,
            commands::platform_info,
            commands::dev_api_status,
            commands::set_dev_api,
        ])
        .run(tauri::generate_context!())
        .expect("error while running DiskVerse");
}

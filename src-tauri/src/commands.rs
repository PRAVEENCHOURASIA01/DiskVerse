//! Tauri IPC commands. All filesystem work stays in Rust; the webview only
//! receives metadata.

use crate::access::{self, DiskAccess, DriveInfo};
use crate::cleanup::CleanupCandidate;
use crate::devapi::{DevApi, DevApiStatus};
use crate::docker::{self, DockerUsage};
use crate::model::{NodeView, SearchHit};
use crate::scanner::{self, ScanError, ScanOptions};
use crate::state::{AppCore, ScanSummary};
use crate::trash_ops::{self, TrashOutcome};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_opener::OpenerExt;

type Core<'a> = State<'a, Arc<AppCore>>;

#[tauri::command]
pub fn start_scan(app: AppHandle, core: Core<'_>, path: String) -> Result<(), String> {
    let root = PathBuf::from(&path);
    if !root.is_dir() {
        return Err(format!("{path} is not a readable directory"));
    }
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut g = core.cancel.lock().map_err(|_| "state poisoned")?;
        if let Some(prev) = g.take() {
            prev.store(true, Ordering::Relaxed);
        }
        *g = Some(cancel.clone());
    }
    let core = core.inner().clone();
    std::thread::Builder::new()
        .name("diskverse-scan".into())
        .spawn(move || {
            let emitter = app.clone();
            let result = scanner::scan(&root, &ScanOptions::default(), cancel.clone(), |p| {
                let _ = emitter.emit("scan-progress", p);
            });
            match result {
                Ok(arena) => {
                    if cancel.load(Ordering::Relaxed) {
                        let _ = app.emit("scan-cancelled", ());
                        return;
                    }
                    if let Ok(mut g) = core.arena.write() {
                        *g = Some(arena);
                    }
                    let _ = app.emit("scan-complete", core.summary());
                }
                Err(ScanError::Cancelled) => {
                    let _ = app.emit("scan-cancelled", ());
                }
                Err(e) => {
                    let _ = app.emit("scan-error", e.to_string());
                }
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn cancel_scan(core: Core<'_>) -> bool {
    match core.cancel.lock().ok().and_then(|g| g.clone()) {
        Some(c) => {
            c.store(true, Ordering::Relaxed);
            true
        }
        None => false,
    }
}

#[tauri::command]
pub fn get_scan_summary(core: Core<'_>) -> Option<ScanSummary> {
    core.summary()
}

#[tauri::command]
pub fn get_node(core: Core<'_>, id: u32) -> Result<NodeView, String> {
    core.node_view(id)
}

#[tauri::command]
pub fn search_nodes(core: Core<'_>, query: String) -> Result<Vec<SearchHit>, String> {
    core.search(&query)
}

#[tauri::command]
pub async fn trash_path(core: Core<'_>, path: String) -> Result<TrashOutcome, String> {
    let core = core.inner().clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut g = core.arena.write().map_err(|_| "state poisoned")?;
        let arena = g.as_mut().ok_or("no scan has completed yet")?;
        trash_ops::trash_in_arena(arena, Path::new(&path), trash_ops::os_trash)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn ensure_scanned(core: &AppCore, path: &str) -> Result<(), String> {
    let g = core.arena.read().map_err(|_| "state poisoned")?;
    let a = g.as_ref().ok_or("no scan has completed yet")?;
    a.locate(Path::new(path))
        .map(|_| ())
        .ok_or_else(|| "path is not part of the current scan".into())
}

#[tauri::command]
pub fn open_path(app: AppHandle, core: Core<'_>, path: String) -> Result<(), String> {
    ensure_scanned(&core, &path)?;
    app.opener()
        .open_path(path, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn reveal_path(app: AppHandle, core: Core<'_>, path: String) -> Result<(), String> {
    ensure_scanned(&core, &path)?;
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_cleanup_candidates(core: Core<'_>) -> Result<Vec<CleanupCandidate>, String> {
    let core = core.inner().clone();
    tauri::async_runtime::spawn_blocking(move || core.cleanup_candidates())
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn get_docker_disk_usage() -> DockerUsage {
    docker::get_docker_disk_usage().await
}

#[tauri::command]
pub async fn docker_prune(confirmed: bool) -> Result<String, String> {
    if !confirmed {
        return Err("Docker prune requires explicit confirmation.".into());
    }
    docker::docker_prune().await
}

#[tauri::command]
pub fn check_disk_access() -> DiskAccess {
    access::check_disk_access()
}

#[tauri::command]
pub fn open_full_disk_access_settings(app: AppHandle) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Err("Full Disk Access settings only exist on macOS".into());
    }
    app.opener()
        .open_url(access::MACOS_FDA_SETTINGS_URL, None::<&str>)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_drives() -> Vec<DriveInfo> {
    tauri::async_runtime::spawn_blocking(access::list_drives)
        .await
        .unwrap_or_default()
}

#[derive(Serialize)]
pub struct PlatformInfo {
    pub os: &'static str,
    pub default_quality: &'static str,
    pub home_dir: Option<String>,
}

#[tauri::command]
pub fn platform_info() -> PlatformInfo {
    let os = access::platform_name();
    PlatformInfo {
        os,
        // WebKitGTK is far slower with post-processing.
        default_quality: if os == "linux" { "performance" } else { "high" },
        home_dir: crate::cleanup::home_dir().map(|h| h.to_string_lossy().to_string()),
    }
}

#[tauri::command]
pub fn dev_api_status(api: State<'_, Arc<DevApi>>) -> DevApiStatus {
    api.status()
}

#[tauri::command]
pub async fn set_dev_api(
    api: State<'_, Arc<DevApi>>,
    core: Core<'_>,
    enabled: bool,
) -> Result<DevApiStatus, String> {
    if enabled {
        api.start(core.inner().clone()).await?;
    } else {
        api.stop();
    }
    Ok(api.status())
}

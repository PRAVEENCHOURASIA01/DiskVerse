//! Full Disk Access probe and drive listing.

use serde::Serialize;
use std::path::PathBuf;

pub const MACOS_FDA_SETTINGS_URL: &str =
    "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles";

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AccessStatus {
    Granted,
    Limited,
}

#[derive(Debug, Clone, Serialize)]
pub struct DiskAccess {
    pub platform: &'static str,
    pub status: AccessStatus,
    pub probed_path: Option<String>,
    pub settings_url: Option<&'static str>,
}

pub fn platform_name() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    }
}

fn home() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

/// On macOS, TCC-protected folders are only listable with Full Disk Access.
/// Elsewhere we simply verify the home folder is readable.
pub fn check_disk_access() -> DiskAccess {
    let platform = platform_name();
    let home = home();
    if cfg!(target_os = "macos") {
        let probes: Vec<PathBuf> = home
            .iter()
            .flat_map(|h| {
                [
                    h.join("Library/Safari"),
                    h.join("Library/Mail"),
                    h.join("Library/Application Support/com.apple.TCC"),
                ]
            })
            .collect();
        for p in &probes {
            if !p.exists() {
                continue;
            }
            let granted = std::fs::read_dir(p).is_ok();
            return DiskAccess {
                platform,
                status: if granted { AccessStatus::Granted } else { AccessStatus::Limited },
                probed_path: Some(p.to_string_lossy().to_string()),
                settings_url: if granted { None } else { Some(MACOS_FDA_SETTINGS_URL) },
            };
        }
        return DiskAccess {
            platform,
            status: AccessStatus::Limited,
            probed_path: None,
            settings_url: Some(MACOS_FDA_SETTINGS_URL),
        };
    }
    let ok = home.as_ref().map(|h| std::fs::read_dir(h).is_ok()).unwrap_or(false);
    DiskAccess {
        platform,
        status: if ok { AccessStatus::Granted } else { AccessStatus::Limited },
        probed_path: home.map(|h| h.to_string_lossy().to_string()),
        settings_url: None,
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct DriveInfo {
    pub name: String,
    pub mount_point: String,
    pub file_system: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub removable: bool,
}

pub fn list_drives() -> Vec<DriveInfo> {
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let mut out: Vec<DriveInfo> = disks
        .list()
        .iter()
        .map(|d| DriveInfo {
            name: d.name().to_string_lossy().to_string(),
            mount_point: d.mount_point().to_string_lossy().to_string(),
            file_system: d.file_system().to_string_lossy().to_string(),
            total_bytes: d.total_space(),
            available_bytes: d.available_space(),
            removable: d.is_removable(),
        })
        .filter(|d| {
            // Hide macOS APFS helper volumes that duplicate "/".
            !(d.mount_point.starts_with("/System/Volumes/") || d.mount_point.starts_with("/private/var/vm"))
        })
        .collect();
    out.sort_by(|a, b| a.mount_point.cmp(&b.mount_point));
    out.dedup_by(|a, b| a.mount_point == b.mount_point);
    out
}

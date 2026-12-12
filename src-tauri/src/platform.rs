//! Platform-specific metadata: true on-disk (physical) size, device identity
//! for the same-filesystem guard, and virtual-filesystem exclusions.

use std::collections::HashSet;
use std::fs::Metadata;
use std::io;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

/// Metadata gathered (in parallel) for every walked entry.
#[derive(Debug, Default, Clone)]
pub struct EntryMeta {
    /// False when `symlink_metadata` failed for this entry.
    pub ok: bool,
    pub is_dir: bool,
    pub physical: u64,
    pub logical: u64,
    pub mtime: u64,
    /// Device / volume identity (only meaningful for directories on Windows).
    pub dev: u64,
    pub ino: u64,
    pub nlink: u64,
}

pub fn mtime_secs(md: &Metadata) -> u64 {
    md.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

/// Reads metadata WITHOUT following symlinks.
#[cfg(unix)]
pub fn entry_meta(path: &Path) -> io::Result<EntryMeta> {
    use std::os::unix::fs::MetadataExt;
    let md = std::fs::symlink_metadata(path)?;
    let is_dir = md.is_dir();
    Ok(EntryMeta {
        ok: true,
        is_dir,
        // st_blocks is always in 512-byte units. iCloud "dataless" files and
        // sparse files therefore report their real on-disk footprint (0 B for
        // cloud-only placeholders).
        physical: if is_dir { 0 } else { md.blocks() * 512 },
        logical: if is_dir { 0 } else { md.len() },
        mtime: mtime_secs(&md),
        dev: md.dev(),
        ino: md.ino(),
        nlink: md.nlink(),
    })
}

#[cfg(windows)]
pub const FILE_ATTRIBUTE_OFFLINE: u32 = 0x0000_1000;
#[cfg(windows)]
pub const FILE_ATTRIBUTE_RECALL_ON_OPEN: u32 = 0x0004_0000;
#[cfg(windows)]
pub const FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;

/// True when Windows marks the file as a cloud placeholder (OneDrive etc.).
#[cfg(windows)]
pub fn is_cloud_placeholder(attrs: u32) -> bool {
    attrs
        & (FILE_ATTRIBUTE_OFFLINE | FILE_ATTRIBUTE_RECALL_ON_OPEN | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS)
        != 0
}

#[cfg(windows)]
fn wide(path: &Path) -> Vec<u16> {
    use std::os::windows::ffi::OsStrExt;
    path.as_os_str().encode_wide().chain(std::iter::once(0)).collect()
}

#[cfg(windows)]
fn compressed_size(path: &Path) -> Option<u64> {
    use windows_sys::Win32::Storage::FileSystem::GetCompressedFileSizeW;
    let w = wide(path);
    let mut high: u32 = 0;
    // SAFETY: `w` is a NUL-terminated UTF-16 buffer that outlives the call.
    let low = unsafe { GetCompressedFileSizeW(w.as_ptr(), &mut high) };
    if low == u32::MAX {
        let err = io::Error::last_os_error();
        if err.raw_os_error().unwrap_or(0) != 0 {
            return None;
        }
    }
    Some(((high as u64) << 32) | low as u64)
}

/// Hash of the volume mount path (e.g. `C:\`) the path lives on.
#[cfg(windows)]
pub fn volume_id(path: &Path) -> u64 {
    use std::hash::{Hash, Hasher};
    use windows_sys::Win32::Storage::FileSystem::GetVolumePathNameW;
    let w = wide(path);
    let mut buf = vec![0u16; 1024];
    // SAFETY: both buffers are valid for the given lengths.
    let ok = unsafe { GetVolumePathNameW(w.as_ptr(), buf.as_mut_ptr(), buf.len() as u32) };
    let vol = if ok != 0 {
        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..end]).to_lowercase()
    } else {
        String::new()
    };
    let mut h = std::collections::hash_map::DefaultHasher::new();
    vol.hash(&mut h);
    h.finish()
}

#[cfg(windows)]
pub fn entry_meta(path: &Path) -> io::Result<EntryMeta> {
    use std::os::windows::fs::MetadataExt;
    let md = std::fs::symlink_metadata(path)?;
    let is_dir = md.is_dir();
    let physical = if is_dir {
        0
    } else if is_cloud_placeholder(md.file_attributes()) {
        0
    } else {
        compressed_size(path).unwrap_or_else(|| md.len())
    };
    Ok(EntryMeta {
        ok: true,
        is_dir,
        physical,
        logical: if is_dir { 0 } else { md.len() },
        mtime: mtime_secs(&md),
        dev: if is_dir { volume_id(path) } else { 0 },
        ino: 0,
        // Hard-link counts need an open handle on Windows; dedup is Unix-only.
        nlink: 1,
    })
}

#[cfg(not(any(unix, windows)))]
pub fn entry_meta(path: &Path) -> io::Result<EntryMeta> {
    let md = std::fs::symlink_metadata(path)?;
    Ok(EntryMeta {
        ok: true,
        is_dir: md.is_dir(),
        physical: md.len(),
        logical: md.len(),
        mtime: mtime_secs(&md),
        dev: 0,
        ino: 0,
        nlink: 1,
    })
}

/// Virtual / system paths that are never walked.
pub fn default_exclusions() -> Vec<PathBuf> {
    #[cfg(target_os = "linux")]
    {
        ["/proc", "/sys", "/dev", "/run"]
            .iter()
            .map(PathBuf::from)
            .collect()
    }
    #[cfg(target_os = "macos")]
    {
        // /System/Volumes/Data is the firmlinked twin of "/" (would double
        // count); /dev is a devfs.
        ["/System/Volumes/Data", "/dev"]
            .iter()
            .map(PathBuf::from)
            .collect()
    }
    #[cfg(not(any(target_os = "linux", target_os = "macos")))]
    {
        Vec::new()
    }
}

/// Devices the walk may enter. Normally just the root's device. On macOS,
/// "/" is the sealed System volume while /Users, /Applications … are
/// firmlinks into the Data volume of the same APFS group, so both are allowed.
pub fn allowed_devices(root: &Path, root_dev: u64) -> HashSet<u64> {
    let mut set = HashSet::from([root_dev]);
    #[cfg(target_os = "macos")]
    if root == Path::new("/") {
        if let Ok(m) = entry_meta(Path::new("/System/Volumes/Data")) {
            set.insert(m.dev);
        }
    }
    let _ = root;
    set
}

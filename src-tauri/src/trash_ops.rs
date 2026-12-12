//! Ancestor-safe trashing: only items that belong to the current scan can be
//! trashed, and every ancestor's totals are updated afterwards.

use crate::model::{Arena, Located};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct TrashOutcome {
    pub path: String,
    pub freed_physical_bytes: u64,
    pub freed_logical_bytes: u64,
    pub removed_files: u64,
    pub removed_dirs: u64,
    pub parent_id: Option<u32>,
}

/// Validates `path` against the arena, runs `deleter`, then subtracts the
/// item from its node and every ancestor up to the root.
pub fn trash_in_arena<F>(arena: &mut Arena, path: &Path, deleter: F) -> Result<TrashOutcome, String>
where
    F: FnOnce(&Path) -> Result<(), String>,
{
    let loc = arena
        .locate(path)
        .ok_or_else(|| format!("{} is not part of the current scan", path.display()))?;
    if loc == Located::Dir(Arena::ROOT) {
        return Err("Refusing to trash the scan root.".into());
    }
    if std::fs::symlink_metadata(path).is_err() {
        return Err(format!("{} no longer exists on disk", path.display()));
    }
    deleter(path)?;
    let r = arena.apply_removal(&loc)?;
    Ok(TrashOutcome {
        path: path.to_string_lossy().to_string(),
        freed_physical_bytes: r.freed_physical_bytes,
        freed_logical_bytes: r.freed_logical_bytes,
        removed_files: r.removed_files,
        removed_dirs: r.removed_dirs,
        parent_id: r.parent_id,
    })
}

/// Moves `path` to the OS-native Trash / Recycle Bin.
pub fn os_trash(path: &Path) -> Result<(), String> {
    trash::delete(path).map_err(|e| {
        format!(
            "Could not move \"{}\" to the Trash. The volume may not support a \
             Trash/Recycle Bin (network shares, FAT32/exFAT drives) or the item \
             is protected. Nothing was deleted. Details: {e}",
            path.display()
        )
    })
}

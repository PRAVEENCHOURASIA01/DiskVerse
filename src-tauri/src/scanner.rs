//! Parallel `jwalk` scanner that builds the [`Arena`].

use crate::model::{Arena, FileCategory, FileEntry};
use crate::platform::{self, EntryMeta};
use jwalk::WalkDirGeneric;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone)]
pub struct ScanOptions {
    pub exclusions: Vec<PathBuf>,
    /// Never cross into another filesystem / volume.
    pub same_device: bool,
    pub progress_interval: Duration,
}

impl Default for ScanOptions {
    fn default() -> Self {
        ScanOptions {
            exclusions: platform::default_exclusions(),
            same_device: true,
            progress_interval: Duration::from_millis(100),
        }
    }
}

#[derive(Debug, Clone, Serialize, Default, PartialEq)]
pub struct ScanProgress {
    pub files_scanned: u64,
    pub dirs_scanned: u64,
    pub bytes_scanned: u64,
    pub unreadable_dirs: u64,
    pub current_path: String,
    pub done: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ScanError {
    Cancelled,
    Io(String),
}

impl std::fmt::Display for ScanError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            ScanError::Cancelled => write!(f, "scan cancelled"),
            ScanError::Io(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for ScanError {}

type Client = ((), EntryMeta);

pub fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn is_unreadable(err: &jwalk::Error) -> bool {
    err.io_error()
        .map(|e| e.kind() == std::io::ErrorKind::PermissionDenied)
        .unwrap_or(true)
}

/// Walks `root` and returns the finished arena.
///
/// * symlinks are never followed nor counted,
/// * directories on another device are skipped (mount guard),
/// * `opts.exclusions` are skipped entirely,
/// * files with `nlink > 1` are counted once per `(dev, ino)`.
pub fn scan(
    root: &Path,
    opts: &ScanOptions,
    cancel: Arc<AtomicBool>,
    mut on_progress: impl FnMut(&ScanProgress),
) -> Result<Arena, ScanError> {
    let root = root
        .canonicalize()
        .map_err(|e| ScanError::Io(format!("cannot open {}: {e}", root.display())))?;
    let root_meta = platform::entry_meta(&root).map_err(|e| ScanError::Io(e.to_string()))?;
    if !root_meta.is_dir {
        return Err(ScanError::Io(format!("{} is not a directory", root.display())));
    }
    let allowed = Arc::new(platform::allowed_devices(&root, root_meta.dev));
    let exclusions = Arc::new(opts.exclusions.clone());
    let same_device = opts.same_device;
    let cancel_walk = cancel.clone();

    let walker = WalkDirGeneric::<Client>::new(&root)
        .follow_links(false)
        .skip_hidden(false)
        .sort(false)
        .process_read_dir(move |_depth, dir_path, _state, children| {
            if cancel_walk.load(Ordering::Relaxed) {
                children.clear();
                return;
            }
            children.retain_mut(|res| {
                let Ok(entry) = res else { return true };
                // Symlinks are neither followed nor counted.
                if entry.file_type.is_symlink() {
                    return false;
                }
                let path = dir_path.join(&entry.file_name);
                if exclusions.iter().any(|x| x == &path) {
                    return false;
                }
                match platform::entry_meta(&path) {
                    Ok(meta) => {
                        if meta.is_dir && same_device && !allowed.contains(&meta.dev) {
                            return false;
                        }
                        entry.client_state = meta;
                    }
                    Err(_) => entry.client_state = EntryMeta::default(),
                }
                true
            });
        });

    let mut arena = Arena::new(root.clone());
    arena.nodes[0].last_modified = root_meta.mtime;
    let mut dir_ids: HashMap<PathBuf, u32> = HashMap::new();
    dir_ids.insert(root.clone(), Arena::ROOT);
    let mut hardlinks: HashSet<(u64, u64)> = HashSet::new();
    let mut progress = ScanProgress::default();
    let mut last_emit = Instant::now();

    for item in walker {
        if cancel.load(Ordering::Relaxed) {
            return Err(ScanError::Cancelled);
        }
        let entry = match item {
            Ok(e) => e,
            Err(e) => {
                if is_unreadable(&e) {
                    progress.unreadable_dirs += 1;
                }
                continue;
            }
        };
        if entry.depth == 0 {
            if entry.read_children_error.is_some() {
                progress.unreadable_dirs += 1;
            }
            continue;
        }
        let Some(&parent_id) = dir_ids.get(entry.parent_path.as_ref()) else {
            continue;
        };
        let meta = &entry.client_state;
        let name = entry.file_name.to_string_lossy();

        if entry.file_type.is_dir() {
            let id = arena.add_dir(parent_id, &name, meta.mtime);
            dir_ids.insert(entry.parent_path.join(&entry.file_name), id);
            progress.dirs_scanned += 1;
            if let Some(err) = &entry.read_children_error {
                if is_unreadable(err) {
                    progress.unreadable_dirs += 1;
                }
            }
        } else {
            let (physical, logical) = if meta.nlink > 1 {
                if hardlinks.insert((meta.dev, meta.ino)) {
                    (meta.physical, meta.logical)
                } else {
                    (0, 0)
                }
            } else {
                (meta.physical, meta.logical)
            };
            arena.add_file(
                parent_id,
                FileEntry {
                    category: FileCategory::from_file_name(&name),
                    name: name.into_owned(),
                    physical_bytes: physical,
                    logical_bytes: logical,
                    last_modified: meta.mtime,
                },
            );
            progress.files_scanned += 1;
            progress.bytes_scanned += physical;
        }

        if last_emit.elapsed() >= opts.progress_interval {
            progress.current_path = entry.parent_path.to_string_lossy().to_string();
            on_progress(&progress);
            last_emit = Instant::now();
        }
    }

    if cancel.load(Ordering::Relaxed) {
        return Err(ScanError::Cancelled);
    }
    drop(dir_ids);
    arena.unreadable_dirs = progress.unreadable_dirs;
    arena.hardlinks_tracked = hardlinks.len();
    arena.scanned_at = now_secs();
    arena.finalize();

    progress.done = true;
    progress.current_path = root.to_string_lossy().to_string();
    on_progress(&progress);
    Ok(arena)
}

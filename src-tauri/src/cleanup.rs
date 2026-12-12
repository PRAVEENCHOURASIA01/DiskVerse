//! Marker-verified smart cleanup candidates. Nothing is ever preselected.

use crate::model::Arena;
use serde::Serialize;
use std::path::Path;

pub const PROJECT_MARKERS: &[&str] = &[
    "package.json",
    "Cargo.toml",
    "pom.xml",
    "build.gradle",
    "pyproject.toml",
    "CMakeLists.txt",
];

pub const SOURCE_EXTENSIONS: &[&str] = &["ts", "tsx", "rs", "py", "java", "cpp"];

/// Upper bound on entries inspected when proving a build dir has no sources.
/// If exceeded we are conservative and do NOT flag the folder.
pub const MAX_SOURCE_PROBE_ENTRIES: usize = 50_000;

pub const STALE_DOWNLOADS_MIN_BYTES: u64 = 500 * 1024 * 1024;
pub const STALE_DOWNLOADS_MIN_AGE_SECS: u64 = 90 * 24 * 60 * 60;

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CleanupKind {
    NodeModules,
    RustTarget,
    PythonVenv,
    PyCache,
    Gradle,
    XcodeDerivedData,
    StaleDownloads,
    BuildOutput,
}

#[derive(Debug, Clone, Serialize)]
pub struct CleanupCandidate {
    pub node_id: u32,
    pub path: String,
    pub kind: CleanupKind,
    pub reason: String,
    pub physical_bytes: u64,
    pub last_modified: u64,
    /// Always false: the user must opt in item by item.
    pub selected: bool,
}

pub fn has_project_marker(dir: &Path) -> bool {
    PROJECT_MARKERS.iter().any(|m| dir.join(m).is_file())
}

fn is_source_file(name: &str) -> bool {
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() => {
            let ext = ext.to_ascii_lowercase();
            SOURCE_EXTENSIONS.contains(&ext.as_str())
        }
        _ => false,
    }
}

/// `Some(true)` if any uncompiled source file is found, `Some(false)` if the
/// tree was fully inspected and is clean, `None` if it was too big to prove.
pub fn contains_source_files(dir: &Path, max_entries: usize) -> Option<bool> {
    let mut seen = 0usize;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        let rd = std::fs::read_dir(&d).ok()?;
        for e in rd {
            let e = e.ok()?;
            seen += 1;
            if seen > max_entries {
                return None;
            }
            let ft = e.file_type().ok()?;
            if ft.is_symlink() {
                continue;
            }
            if ft.is_dir() {
                stack.push(e.path());
            } else if is_source_file(&e.file_name().to_string_lossy()) {
                return Some(true);
            }
        }
    }
    Some(false)
}

/// Strict rule: `build`/`dist` is only flagged when its parent holds a
/// project marker AND the folder holds no uncompiled source files.
pub fn is_safe_build_output(dir: &Path) -> bool {
    let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or("");
    if name != "build" && name != "dist" {
        return false;
    }
    let Some(parent) = dir.parent() else { return false };
    has_project_marker(parent) && contains_source_files(dir, MAX_SOURCE_PROBE_ENTRIES) == Some(false)
}

fn classify(
    arena: &Arena,
    id: u32,
    path: &Path,
    now: u64,
    home: Option<&Path>,
) -> Option<(CleanupKind, String)> {
    let name = arena.name(id);
    let parent = path.parent()?;
    let n = arena.node(id)?;
    match name {
        "node_modules" if parent.join("package.json").is_file() => Some((
            CleanupKind::NodeModules,
            "npm/yarn/pnpm dependencies next to package.json; restore with `npm install`".into(),
        )),
        "target" if parent.join("Cargo.toml").is_file() => Some((
            CleanupKind::RustTarget,
            "Rust build artifacts next to Cargo.toml; rebuilt by `cargo build`".into(),
        )),
        ".venv" | "venv" if path.join("pyvenv.cfg").is_file() => Some((
            CleanupKind::PythonVenv,
            "Python virtual environment (pyvenv.cfg present); recreate with `python -m venv`".into(),
        )),
        "__pycache__" => Some((
            CleanupKind::PyCache,
            "Python bytecode cache; regenerated automatically".into(),
        )),
        ".gradle"
            if ["build.gradle", "build.gradle.kts", "settings.gradle", "settings.gradle.kts"]
                .iter()
                .any(|m| parent.join(m).is_file()) =>
        {
            Some((
                CleanupKind::Gradle,
                "Project-level Gradle cache; rebuilt on next Gradle run".into(),
            ))
        }
        "DerivedData"
            if parent.file_name().is_some_and(|p| p == "Xcode")
                && parent
                    .parent()
                    .and_then(|g| g.file_name())
                    .is_some_and(|g| g == "Developer") =>
        {
            Some((
                CleanupKind::XcodeDerivedData,
                "Xcode DerivedData build cache; Xcode rebuilds it".into(),
            ))
        }
        "Downloads"
            if home.is_some_and(|h| parent == h)
                && n.total_physical_bytes > STALE_DOWNLOADS_MIN_BYTES
                && now.saturating_sub(n.last_modified) > STALE_DOWNLOADS_MIN_AGE_SECS =>
        {
            Some((
                CleanupKind::StaleDownloads,
                "Downloads folder over 500 MB with nothing modified in 90+ days — review before trashing".into(),
            ))
        }
        "build" | "dist" if is_safe_build_output(path) => Some((
            CleanupKind::BuildOutput,
            "Build output next to a project marker, containing no source files".into(),
        )),
        _ => None,
    }
}

/// Walks the arena (not the disk) and returns candidates, largest first.
/// Descendants of a flagged folder are not reported separately.
pub fn find_candidates(arena: &Arena, now: u64, home: Option<&Path>) -> Vec<CleanupCandidate> {
    let mut out = Vec::new();
    let mut stack = vec![Arena::ROOT];
    while let Some(id) = stack.pop() {
        let Some(node) = arena.node(id) else { continue };
        if id != Arena::ROOT {
            let path = arena.path_of(id);
            if let Some((kind, reason)) = classify(arena, id, &path, now, home) {
                if node.total_physical_bytes > 0 {
                    out.push(CleanupCandidate {
                        node_id: id,
                        path: path.to_string_lossy().to_string(),
                        kind,
                        reason,
                        physical_bytes: node.total_physical_bytes,
                        last_modified: node.last_modified,
                        selected: false,
                    });
                }
                continue;
            }
        }
        stack.extend(node.children_ids.iter().copied());
    }
    out.sort_by_key(|c| std::cmp::Reverse(c.physical_bytes));
    out
}

pub fn home_dir() -> Option<std::path::PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(std::path::PathBuf::from)
        .and_then(|p| p.canonicalize().ok().or(Some(p)))
}

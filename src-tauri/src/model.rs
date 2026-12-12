//! Flat, memory-lean directory arena.
//!
//! Directories live in a `Vec<DirNode>` indexed by `u32`. Folder names are
//! interned once. Individual file paths are never stored: each directory keeps
//! at most [`TOP_FILES_CAP`] files larger than [`TOP_FILE_MIN_BYTES`], and every
//! other file is folded into `other_files_bytes`.

use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

pub const TOP_FILES_CAP: usize = 20;
pub const TOP_FILE_MIN_BYTES: u64 = 1024 * 1024;
/// How many grandchildren ("moons") are attached to each of the first planets.
pub const MAX_MOONS: usize = 12;
/// Children of the active node that get moons attached in a view.
pub const MAX_PLANETS: usize = 40;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum FileCategory {
    Code,
    Media,
    Image,
    Archive,
    Document,
    #[default]
    Other,
}

impl FileCategory {
    pub const COUNT: usize = 6;
    pub const ALL: [FileCategory; 6] = [
        FileCategory::Code,
        FileCategory::Media,
        FileCategory::Image,
        FileCategory::Archive,
        FileCategory::Document,
        FileCategory::Other,
    ];

    pub fn index(self) -> usize {
        self as usize
    }

    pub fn from_file_name(name: &str) -> Self {
        let ext = match name.rsplit_once('.') {
            Some((stem, ext)) if !stem.is_empty() => ext.to_ascii_lowercase(),
            _ => return FileCategory::Other,
        };
        match ext.as_str() {
            "rs" | "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "py" | "java" | "kt" | "c"
            | "cc" | "cpp" | "h" | "hpp" | "go" | "rb" | "php" | "swift" | "cs" | "scala"
            | "sh" | "json" | "toml" | "yaml" | "yml" | "html" | "css" | "scss" | "vue"
            | "svelte" | "lua" | "dart" | "sql" | "m" | "mm" | "wasm" | "map" => {
                FileCategory::Code
            }
            "mp4" | "mov" | "mkv" | "avi" | "webm" | "m4v" | "wmv" | "mp3" | "wav" | "flac"
            | "aac" | "ogg" | "m4a" | "aiff" => FileCategory::Media,
            "png" | "jpg" | "jpeg" | "gif" | "webp" | "heic" | "heif" | "tif" | "tiff" | "bmp"
            | "svg" | "raw" | "cr2" | "nef" | "arw" | "dng" | "psd" | "ico" | "avif" => {
                FileCategory::Image
            }
            "zip" | "tar" | "gz" | "tgz" | "bz2" | "xz" | "7z" | "rar" | "dmg" | "iso" | "pkg"
            | "zst" | "jar" | "war" | "deb" | "rpm" | "msi" | "apk" | "ipa" | "img" | "vmdk"
            | "qcow2" => FileCategory::Archive,
            "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "txt" | "md" | "rtf"
            | "odt" | "csv" | "pages" | "numbers" | "key" | "epub" => FileCategory::Document,
            _ => FileCategory::Other,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct FileEntry {
    pub name: String,
    pub physical_bytes: u64,
    pub logical_bytes: u64,
    pub last_modified: u64,
    pub category: FileCategory,
}

#[derive(Debug, Clone, Serialize)]
pub struct DirNode {
    pub id: u32,
    pub parent_id: Option<u32>,
    pub name_id: u32,
    pub total_physical_bytes: u64,
    pub total_logical_bytes: u64,
    pub file_count: u64,
    pub dir_count: u64,
    pub last_modified: u64,
    pub dominant_category: FileCategory,
    pub children_ids: Vec<u32>,
    pub top_files: Vec<FileEntry>,
    pub other_files_bytes: u64,
    #[serde(skip)]
    pub category_bytes: [u64; FileCategory::COUNT],
    #[serde(skip)]
    pub removed: bool,
}

impl DirNode {
    fn new(id: u32, parent_id: Option<u32>, name_id: u32, mtime: u64) -> Self {
        DirNode {
            id,
            parent_id,
            name_id,
            total_physical_bytes: 0,
            total_logical_bytes: 0,
            file_count: 0,
            dir_count: 0,
            last_modified: mtime,
            dominant_category: FileCategory::Other,
            children_ids: Vec::new(),
            top_files: Vec::new(),
            other_files_bytes: 0,
            category_bytes: [0; FileCategory::COUNT],
            removed: false,
        }
    }

    fn recompute_dominant(&mut self) {
        let mut best = FileCategory::Other;
        let mut best_bytes = 0u64;
        for cat in FileCategory::ALL {
            let b = self.category_bytes[cat.index()];
            if b > best_bytes {
                best = cat;
                best_bytes = b;
            }
        }
        self.dominant_category = best;
    }
}

/// String interner: each distinct folder name is stored exactly once.
#[derive(Default, Debug)]
pub struct Interner {
    map: HashMap<Arc<str>, u32>,
    strings: Vec<Arc<str>>,
}

impl Interner {
    pub fn intern(&mut self, s: &str) -> u32 {
        if let Some(&id) = self.map.get(s) {
            return id;
        }
        let id = self.strings.len() as u32;
        let arc: Arc<str> = Arc::from(s);
        self.strings.push(arc.clone());
        self.map.insert(arc, id);
        id
    }

    pub fn get(&self, id: u32) -> &str {
        &self.strings[id as usize]
    }

    pub fn len(&self) -> usize {
        self.strings.len()
    }

    pub fn is_empty(&self) -> bool {
        self.strings.is_empty()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Located {
    Dir(u32),
    File { dir: u32, name: String },
}

#[derive(Debug, Clone, Serialize, Default, PartialEq, Eq)]
pub struct Removal {
    pub freed_physical_bytes: u64,
    pub freed_logical_bytes: u64,
    pub removed_files: u64,
    pub removed_dirs: u64,
    pub parent_id: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct NodeSummary {
    pub id: u32,
    pub name: String,
    pub physical_bytes: u64,
    pub logical_bytes: u64,
    pub file_count: u64,
    pub dir_count: u64,
    pub last_modified: u64,
    pub dominant_category: FileCategory,
    pub child_count: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct ChildView {
    #[serde(flatten)]
    pub summary: NodeSummary,
    /// Up to 12 largest grandchildren; only filled for the first 40 children.
    pub moons: Vec<NodeSummary>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Crumb {
    pub id: u32,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct NodeView {
    #[serde(flatten)]
    pub summary: NodeSummary,
    pub parent_id: Option<u32>,
    pub path: String,
    pub ancestors: Vec<Crumb>,
    pub children: Vec<ChildView>,
    pub top_files: Vec<FileEntry>,
    pub other_files_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum HitKind {
    Dir,
    File,
}

#[derive(Debug, Clone, Serialize)]
pub struct SearchHit {
    pub kind: HitKind,
    /// The directory itself, or the directory containing the file.
    pub node_id: u32,
    pub name: String,
    pub path: String,
    pub physical_bytes: u64,
}

#[derive(Debug)]
pub struct Arena {
    pub nodes: Vec<DirNode>,
    pub names: Interner,
    pub root_path: PathBuf,
    pub unreadable_dirs: u64,
    pub hardlinks_tracked: usize,
    pub scanned_at: u64,
}

impl Arena {
    pub fn new(root_path: PathBuf) -> Self {
        let mut names = Interner::default();
        let root_name = root_path.to_string_lossy().to_string();
        let name_id = names.intern(&root_name);
        Arena {
            nodes: vec![DirNode::new(0, None, name_id, 0)],
            names,
            root_path,
            unreadable_dirs: 0,
            hardlinks_tracked: 0,
            scanned_at: 0,
        }
    }

    pub const ROOT: u32 = 0;

    pub fn len(&self) -> usize {
        self.nodes.len()
    }

    pub fn is_empty(&self) -> bool {
        self.nodes.is_empty()
    }

    pub fn add_dir(&mut self, parent: u32, name: &str, mtime: u64) -> u32 {
        let id = self.nodes.len() as u32;
        let name_id = self.names.intern(name);
        self.nodes.push(DirNode::new(id, Some(parent), name_id, mtime));
        self.nodes[parent as usize].children_ids.push(id);
        id
    }

    /// Records a file directly inside `dir` (not yet aggregated to ancestors).
    pub fn add_file(&mut self, dir: u32, entry: FileEntry) {
        let n = &mut self.nodes[dir as usize];
        n.total_physical_bytes += entry.physical_bytes;
        n.total_logical_bytes += entry.logical_bytes;
        n.file_count += 1;
        n.last_modified = n.last_modified.max(entry.last_modified);
        n.category_bytes[entry.category.index()] += entry.physical_bytes;

        if entry.physical_bytes <= TOP_FILE_MIN_BYTES {
            n.other_files_bytes += entry.physical_bytes;
            return;
        }
        let pos = n
            .top_files
            .partition_point(|f| f.physical_bytes >= entry.physical_bytes);
        if pos >= TOP_FILES_CAP {
            n.other_files_bytes += entry.physical_bytes;
            return;
        }
        n.top_files.insert(pos, entry);
        if n.top_files.len() > TOP_FILES_CAP {
            let evicted = n.top_files.pop().expect("len > cap");
            n.other_files_bytes += evicted.physical_bytes;
        }
    }

    /// Rolls every node's own totals up into its ancestors and sorts children
    /// by physical size (descending). Children always have larger ids than
    /// their parents, so one reverse pass suffices.
    pub fn finalize(&mut self) {
        for id in (1..self.nodes.len()).rev() {
            let (parent, phys, logical, files, dirs, mtime, cats) = {
                let c = &self.nodes[id];
                (
                    c.parent_id.expect("non-root has parent"),
                    c.total_physical_bytes,
                    c.total_logical_bytes,
                    c.file_count,
                    c.dir_count,
                    c.last_modified,
                    c.category_bytes,
                )
            };
            let p = &mut self.nodes[parent as usize];
            p.total_physical_bytes += phys;
            p.total_logical_bytes += logical;
            p.file_count += files;
            p.dir_count += dirs + 1;
            p.last_modified = p.last_modified.max(mtime);
            for i in 0..FileCategory::COUNT {
                p.category_bytes[i] += cats[i];
            }
        }
        let sizes: Vec<u64> = self.nodes.iter().map(|n| n.total_physical_bytes).collect();
        for n in &mut self.nodes {
            n.recompute_dominant();
            n.children_ids
                .sort_by(|a, b| sizes[*b as usize].cmp(&sizes[*a as usize]));
        }
    }

    pub fn node(&self, id: u32) -> Option<&DirNode> {
        self.nodes.get(id as usize).filter(|n| !n.removed)
    }

    pub fn name(&self, id: u32) -> &str {
        self.names.get(self.nodes[id as usize].name_id)
    }

    pub fn path_of(&self, id: u32) -> PathBuf {
        let mut parts = Vec::new();
        let mut cur = id;
        while let Some(parent) = self.nodes[cur as usize].parent_id {
            parts.push(self.name(cur));
            cur = parent;
        }
        let mut p = self.root_path.clone();
        for part in parts.iter().rev() {
            p.push(part);
        }
        p
    }

    fn child_named(&self, dir: u32, name: &str) -> Option<u32> {
        self.nodes[dir as usize]
            .children_ids
            .iter()
            .copied()
            .find(|&c| !self.nodes[c as usize].removed && self.name(c) == name)
    }

    /// Resolves an absolute path to a node (or a tracked top file) of this
    /// scan. Anything outside the scanned tree, or containing `..`, is rejected.
    pub fn locate(&self, path: &Path) -> Option<Located> {
        let rel = path.strip_prefix(&self.root_path).ok()?;
        let mut parts = Vec::new();
        for c in rel.components() {
            match c {
                Component::Normal(s) => parts.push(s.to_str()?),
                Component::CurDir => {}
                _ => return None,
            }
        }
        let mut cur = Self::ROOT;
        let n = parts.len();
        for (i, part) in parts.iter().enumerate() {
            if let Some(child) = self.child_named(cur, part) {
                cur = child;
                continue;
            }
            if i == n - 1
                && self.nodes[cur as usize]
                    .top_files
                    .iter()
                    .any(|f| f.name == *part)
            {
                return Some(Located::File {
                    dir: cur,
                    name: (*part).to_string(),
                });
            }
            return None;
        }
        Some(Located::Dir(cur))
    }

    /// Subtracts the given amounts from `start` and every ancestor above it.
    fn subtract_up(
        &mut self,
        start: u32,
        phys: u64,
        logical: u64,
        files: u64,
        dirs: u64,
        cats: &[u64; FileCategory::COUNT],
    ) {
        let mut cur = Some(start);
        while let Some(id) = cur {
            let n = &mut self.nodes[id as usize];
            n.total_physical_bytes = n.total_physical_bytes.saturating_sub(phys);
            n.total_logical_bytes = n.total_logical_bytes.saturating_sub(logical);
            n.file_count = n.file_count.saturating_sub(files);
            n.dir_count = n.dir_count.saturating_sub(dirs);
            for i in 0..FileCategory::COUNT {
                n.category_bytes[i] = n.category_bytes[i].saturating_sub(cats[i]);
            }
            n.recompute_dominant();
            cur = n.parent_id;
            // Keep the parent's children ordered after this node shrank.
            if let Some(p) = cur {
                let mut kids = std::mem::take(&mut self.nodes[p as usize].children_ids);
                kids.sort_by(|a, b| {
                    self.nodes[*b as usize]
                        .total_physical_bytes
                        .cmp(&self.nodes[*a as usize].total_physical_bytes)
                });
                self.nodes[p as usize].children_ids = kids;
            }
        }
    }

    /// Removes a directory subtree after it was trashed on disk, updating the
    /// node's parent chain all the way to the root.
    pub fn remove_dir(&mut self, id: u32) -> Result<Removal, String> {
        let node = self.node(id).ok_or("unknown or already removed node")?;
        let parent = node.parent_id.ok_or("refusing to remove the scan root")?;
        let removal = Removal {
            freed_physical_bytes: node.total_physical_bytes,
            freed_logical_bytes: node.total_logical_bytes,
            removed_files: node.file_count,
            removed_dirs: node.dir_count + 1,
            parent_id: Some(parent),
        };
        let cats = node.category_bytes;

        let mut stack = vec![id];
        while let Some(cur) = stack.pop() {
            let n = &mut self.nodes[cur as usize];
            n.removed = true;
            stack.extend(n.children_ids.iter().copied());
        }
        self.nodes[parent as usize].children_ids.retain(|&c| c != id);
        self.subtract_up(
            parent,
            removal.freed_physical_bytes,
            removal.freed_logical_bytes,
            removal.removed_files,
            removal.removed_dirs,
            &cats,
        );
        Ok(removal)
    }

    /// Removes one tracked top file from `dir` and all ancestors' totals.
    pub fn remove_file(&mut self, dir: u32, name: &str) -> Result<Removal, String> {
        let node = self.node(dir).ok_or("unknown directory")?;
        let idx = node
            .top_files
            .iter()
            .position(|f| f.name == name)
            .ok_or("file is not tracked by this scan")?;
        let file = self.nodes[dir as usize].top_files.remove(idx);
        let mut cats = [0u64; FileCategory::COUNT];
        cats[file.category.index()] = file.physical_bytes;
        self.subtract_up(dir, file.physical_bytes, file.logical_bytes, 1, 0, &cats);
        Ok(Removal {
            freed_physical_bytes: file.physical_bytes,
            freed_logical_bytes: file.logical_bytes,
            removed_files: 1,
            removed_dirs: 0,
            parent_id: Some(dir),
        })
    }

    pub fn apply_removal(&mut self, loc: &Located) -> Result<Removal, String> {
        match loc {
            Located::Dir(id) => self.remove_dir(*id),
            Located::File { dir, name } => self.remove_file(*dir, name),
        }
    }

    pub fn summary(&self, id: u32) -> NodeSummary {
        let n = &self.nodes[id as usize];
        NodeSummary {
            id,
            name: self.name(id).to_string(),
            physical_bytes: n.total_physical_bytes,
            logical_bytes: n.total_logical_bytes,
            file_count: n.file_count,
            dir_count: n.dir_count,
            last_modified: n.last_modified,
            dominant_category: n.dominant_category,
            child_count: n.children_ids.len(),
        }
    }

    pub fn view(&self, id: u32) -> Option<NodeView> {
        let n = self.node(id)?;
        let mut ancestors = Vec::new();
        let mut cur = n.parent_id;
        while let Some(a) = cur {
            ancestors.push(Crumb {
                id: a,
                name: self.name(a).to_string(),
            });
            cur = self.nodes[a as usize].parent_id;
        }
        ancestors.reverse();
        let children = n
            .children_ids
            .iter()
            .enumerate()
            .map(|(i, &c)| ChildView {
                summary: self.summary(c),
                moons: if i < MAX_PLANETS {
                    self.nodes[c as usize]
                        .children_ids
                        .iter()
                        .take(MAX_MOONS)
                        .map(|&g| self.summary(g))
                        .collect()
                } else {
                    Vec::new()
                },
            })
            .collect();
        Some(NodeView {
            summary: self.summary(id),
            parent_id: n.parent_id,
            path: self.path_of(id).to_string_lossy().to_string(),
            ancestors,
            children,
            top_files: n.top_files.clone(),
            other_files_bytes: n.other_files_bytes,
        })
    }

    /// Case-insensitive substring search over folder names and tracked
    /// (>1 MB) files, largest first.
    pub fn search(&self, query: &str, limit: usize) -> Vec<SearchHit> {
        let q = query.trim().to_lowercase();
        if q.is_empty() {
            return Vec::new();
        }
        let mut hits: Vec<(HitKind, u32, String, u64)> = Vec::new();
        for n in self.nodes.iter().filter(|n| !n.removed) {
            let name = self.names.get(n.name_id);
            if n.parent_id.is_some() && name.to_lowercase().contains(&q) {
                hits.push((HitKind::Dir, n.id, name.to_string(), n.total_physical_bytes));
            }
            for f in &n.top_files {
                if f.name.to_lowercase().contains(&q) {
                    hits.push((HitKind::File, n.id, f.name.clone(), f.physical_bytes));
                }
            }
        }
        hits.sort_by_key(|h| std::cmp::Reverse(h.3));
        hits.truncate(limit);
        hits.into_iter()
            .map(|(kind, node_id, name, physical_bytes)| {
                let mut path = self.path_of(node_id);
                if matches!(kind, HitKind::File) {
                    path.push(&name);
                }
                SearchHit {
                    kind,
                    node_id,
                    name,
                    path: path.to_string_lossy().to_string(),
                    physical_bytes,
                }
            })
            .collect()
    }
}

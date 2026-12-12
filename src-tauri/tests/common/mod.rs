#![allow(dead_code)]
use diskverse_lib::model::Arena;
use diskverse_lib::scanner::{self, ScanOptions};
use std::fs;
use std::io::Write;
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::sync::Arc;

/// Writes `len` real (non-sparse) bytes so st_blocks reflects the size.
pub fn write_bytes(path: &Path, len: usize) {
    if let Some(p) = path.parent() {
        fs::create_dir_all(p).unwrap();
    }
    let mut f = fs::File::create(path).unwrap();
    let chunk = vec![0xA5u8; 64 * 1024];
    let mut left = len;
    while left > 0 {
        let n = left.min(chunk.len());
        f.write_all(&chunk[..n]).unwrap();
        left -= n;
    }
    f.sync_all().unwrap();
}

#[cfg(unix)]
pub fn physical(path: &Path) -> u64 {
    use std::os::unix::fs::MetadataExt;
    fs::symlink_metadata(path).unwrap().blocks() * 512
}

pub fn opts() -> ScanOptions {
    ScanOptions {
        exclusions: vec![],
        ..ScanOptions::default()
    }
}

pub fn scan(root: &Path) -> Arena {
    scanner::scan(root, &opts(), Arc::new(AtomicBool::new(false)), |_| {}).unwrap()
}

pub fn find_child(arena: &Arena, parent: u32, name: &str) -> Option<u32> {
    arena.nodes[parent as usize]
        .children_ids
        .iter()
        .copied()
        .find(|&c| arena.name(c) == name && arena.node(c).is_some())
}

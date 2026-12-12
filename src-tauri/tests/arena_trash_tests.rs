mod common;
use common::*;
use diskverse_lib::model::{Arena, FileCategory, FileEntry, Located};
use diskverse_lib::trash_ops::trash_in_arena;
use std::path::PathBuf;

fn file(name: &str, bytes: u64) -> FileEntry {
    FileEntry {
        name: name.into(),
        physical_bytes: bytes,
        logical_bytes: bytes,
        last_modified: 1,
        category: FileCategory::from_file_name(name),
    }
}

/// root ─ a ─ b ─ c   (each level holds one 5 MB file)
fn chain() -> (Arena, u32, u32, u32) {
    let mut ar = Arena::new(PathBuf::from("/scan"));
    let a = ar.add_dir(0, "a", 0);
    let b = ar.add_dir(a, "b", 0);
    let c = ar.add_dir(b, "c", 0);
    for (d, n) in [(0, "r.pdf"), (a, "a.mp4"), (b, "b.zip"), (c, "c.zip")] {
        ar.add_file(d, file(n, 5_000_000));
    }
    ar.finalize();
    (ar, a, b, c)
}

#[test]
fn removing_a_dir_subtracts_from_every_ancestor() {
    let (mut ar, a, b, c) = chain();
    assert_eq!(ar.nodes[0].total_physical_bytes, 20_000_000);
    assert_eq!(ar.nodes[0].dir_count, 3);
    assert_eq!(ar.nodes[0].dominant_category, FileCategory::Archive);

    let r = ar.remove_dir(b).unwrap();
    assert_eq!(r.freed_physical_bytes, 10_000_000);
    assert_eq!(r.removed_dirs, 2);
    assert_eq!(r.removed_files, 2);
    assert_eq!(ar.nodes[a as usize].total_physical_bytes, 5_000_000);
    assert_eq!(ar.nodes[a as usize].dir_count, 0);
    assert_eq!(ar.nodes[0].total_physical_bytes, 10_000_000);
    assert_eq!(ar.nodes[0].total_logical_bytes, 10_000_000);
    assert_eq!(ar.nodes[0].file_count, 2);
    assert_eq!(ar.nodes[0].dir_count, 1);
    assert_eq!(ar.nodes[0].dominant_category, FileCategory::Media);
    assert!(ar.node(b).is_none() && ar.node(c).is_none());
    assert!(ar.nodes[a as usize].children_ids.is_empty());
    assert!(ar.remove_dir(0).is_err(), "root can never be removed");
}

#[test]
fn removing_a_top_file_subtracts_from_every_ancestor() {
    let (mut ar, a, b, _c) = chain();
    let r = ar.remove_file(b, "b.zip").unwrap();
    assert_eq!(r.freed_physical_bytes, 5_000_000);
    assert_eq!(ar.nodes[b as usize].total_physical_bytes, 5_000_000);
    assert_eq!(ar.nodes[a as usize].total_physical_bytes, 10_000_000);
    assert_eq!(ar.nodes[0].total_physical_bytes, 15_000_000);
    assert_eq!(ar.nodes[0].file_count, 3);
    assert!(ar.remove_file(b, "b.zip").is_err());
}

#[test]
fn locate_rejects_paths_outside_scan_and_parent_traversal() {
    let (ar, a, b, _) = chain();
    assert_eq!(ar.locate(&PathBuf::from("/scan/a/b")), Some(Located::Dir(b)));
    assert_eq!(
        ar.locate(&PathBuf::from("/scan/a/a.mp4")),
        Some(Located::File { dir: a, name: "a.mp4".into() })
    );
    assert_eq!(ar.locate(&PathBuf::from("/etc/passwd")), None);
    assert_eq!(ar.locate(&PathBuf::from("/scan/a/../a")), None);
    assert_eq!(ar.locate(&PathBuf::from("/scan/a/missing")), None);
}

#[test]
fn trash_on_disk_then_updates_ancestors() {
    let root = tempfile::tempdir().unwrap();
    write_bytes(&root.path().join("proj/node_modules/pkg/index.bin"), 2 * 1024 * 1024);
    write_bytes(&root.path().join("proj/main.bin"), 300_000);
    let mut arena = scan(root.path());
    let before = arena.nodes[0].total_physical_bytes;
    let proj = find_child(&arena, 0, "proj").unwrap();
    let nm = find_child(&arena, proj, "node_modules").unwrap();
    let nm_bytes = arena.nodes[nm as usize].total_physical_bytes;
    let target = arena.path_of(nm);

    let out = trash_in_arena(&mut arena, &target, |p| {
        std::fs::remove_dir_all(p).map_err(|e| e.to_string())
    })
    .unwrap();
    assert!(!target.exists());
    assert_eq!(out.freed_physical_bytes, nm_bytes);
    assert_eq!(arena.nodes[0].total_physical_bytes, before - nm_bytes);
    assert_eq!(
        arena.nodes[proj as usize].total_physical_bytes,
        arena.nodes[0].total_physical_bytes
    );
}

#[test]
fn trash_refuses_root_unknown_paths_and_keeps_arena_on_os_error() {
    let root = tempfile::tempdir().unwrap();
    write_bytes(&root.path().join("d/a.bin"), 2 * 1024 * 1024);
    let mut arena = scan(root.path());
    let rp = arena.root_path.clone();
    let called = std::cell::Cell::new(false);
    assert!(trash_in_arena(&mut arena, &rp, |_| { called.set(true); Ok(()) }).is_err());
    assert!(trash_in_arena(&mut arena, &PathBuf::from("/tmp/elsewhere"), |_| { called.set(true); Ok(()) }).is_err());
    assert!(!called.get(), "deleter must not run for rejected paths");

    let before = arena.nodes[0].total_physical_bytes;
    let err = trash_in_arena(&mut arena, &rp.join("d"), |_| Err("no recycle bin on FAT32".into())).unwrap_err();
    assert!(err.contains("FAT32"));
    assert_eq!(arena.nodes[0].total_physical_bytes, before, "failed trash must not change totals");
}

#[test]
fn search_finds_dirs_and_big_files() {
    let (ar, _, _, _) = chain();
    let hits = ar.search("B", 10);
    let names: Vec<_> = hits.iter().map(|h| h.name.as_str()).collect();
    assert!(names.contains(&"b"));
    assert!(names.contains(&"b.zip"));
    assert!(ar.search("   ", 10).is_empty());
}

#[test]
fn view_exposes_moons_and_ancestors() {
    let (ar, a, b, _) = chain();
    let v = ar.view(b).unwrap();
    assert_eq!(v.ancestors.iter().map(|c| c.id).collect::<Vec<_>>(), vec![0, a]);
    let root = ar.view(0).unwrap();
    assert_eq!(root.children[0].moons[0].id, b);
}

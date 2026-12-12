mod common;
use common::*;
use diskverse_lib::model::{TOP_FILES_CAP, TOP_FILE_MIN_BYTES};
use diskverse_lib::scanner::{self, ScanError, ScanOptions};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use std::time::Duration;

const MB: usize = 1024 * 1024;

#[cfg(unix)]
#[test]
fn symlinks_are_never_followed_or_counted() {
    let outside = tempfile::tempdir().unwrap();
    write_bytes(&outside.path().join("huge.bin"), 8 * MB);

    let root = tempfile::tempdir().unwrap();
    let real = root.path().join("real.bin");
    write_bytes(&real, 2 * MB);
    std::os::unix::fs::symlink(outside.path(), root.path().join("dir_link")).unwrap();
    std::os::unix::fs::symlink(&real, root.path().join("file_link")).unwrap();

    let arena = scan(root.path());
    let r = &arena.nodes[0];
    assert_eq!(r.total_physical_bytes, physical(&real));
    assert_eq!(r.file_count, 1, "symlinked file must not be counted");
    assert_eq!(r.dir_count, 0, "symlinked dir must not become a node");
    assert!(find_child(&arena, 0, "dir_link").is_none());
    assert!(r.top_files.iter().all(|f| f.name != "file_link"));
}

#[cfg(unix)]
#[test]
fn hard_links_are_counted_once_and_only_nlink_gt_1_is_tracked() {
    let root = tempfile::tempdir().unwrap();
    let a = root.path().join("one/data.bin");
    write_bytes(&a, 3 * MB);
    std::fs::create_dir_all(root.path().join("two")).unwrap();
    std::fs::hard_link(&a, root.path().join("two/data-link.bin")).unwrap();
    // single-link files: must not enter the dedup set at all
    for i in 0..3 {
        write_bytes(&root.path().join(format!("single{i}.bin")), 64 * 1024);
    }

    let arena = scan(root.path());
    let singles: u64 = (0..3)
        .map(|i| physical(&root.path().join(format!("single{i}.bin"))))
        .sum();
    let r = &arena.nodes[0];
    assert_eq!(r.total_physical_bytes, physical(&a) + singles);
    assert_eq!(r.file_count, 5);
    assert_eq!(arena.hardlinks_tracked, 1, "only the nlink>1 inode is tracked");
}

#[test]
fn top_files_are_capped_at_20_files_over_1mb_sorted_desc() {
    let root = tempfile::tempdir().unwrap();
    for i in 0..25 {
        write_bytes(&root.path().join(format!("big{i:02}.bin")), MB + (i + 1) * 8192);
    }
    write_bytes(&root.path().join("exactly-1mb.bin"), MB);
    for i in 0..5 {
        write_bytes(&root.path().join(format!("small{i}.txt")), 10_000);
    }

    let arena = scan(root.path());
    let r = &arena.nodes[0];
    assert_eq!(r.file_count, 31);
    assert_eq!(r.top_files.len(), TOP_FILES_CAP);
    assert!(r.top_files.iter().all(|f| f.physical_bytes > TOP_FILE_MIN_BYTES));
    assert!(r.top_files.windows(2).all(|w| w[0].physical_bytes >= w[1].physical_bytes));
    assert_eq!(r.top_files[0].name, "big24.bin");
    assert!(r.top_files.iter().all(|f| f.name != "exactly-1mb.bin"));
    let top_sum: u64 = r.top_files.iter().map(|f| f.physical_bytes).sum();
    assert_eq!(top_sum + r.other_files_bytes, r.total_physical_bytes);
}

#[test]
fn ancestors_aggregate_and_children_sort_by_size() {
    let root = tempfile::tempdir().unwrap();
    write_bytes(&root.path().join("small/a.bin"), 100_000);
    write_bytes(&root.path().join("large/deep/b.bin"), 2 * MB);
    let arena = scan(root.path());
    let r = &arena.nodes[0];
    assert_eq!(r.dir_count, 3);
    assert_eq!(r.file_count, 2);
    assert_eq!(arena.name(r.children_ids[0]), "large");
    let large = find_child(&arena, 0, "large").unwrap();
    let deep = find_child(&arena, large, "deep").unwrap();
    assert_eq!(
        arena.nodes[large as usize].total_physical_bytes,
        arena.nodes[deep as usize].total_physical_bytes
    );
}

#[test]
fn exclusions_are_skipped() {
    let root = tempfile::tempdir().unwrap();
    write_bytes(&root.path().join("keep/a.bin"), 50_000);
    write_bytes(&root.path().join("proc/b.bin"), 50_000);
    let canon = root.path().canonicalize().unwrap();
    let opts = ScanOptions {
        exclusions: vec![canon.join("proc")],
        ..ScanOptions::default()
    };
    let arena = scanner::scan(root.path(), &opts, Arc::new(AtomicBool::new(false)), |_| {}).unwrap();
    assert!(find_child(&arena, 0, "proc").is_none());
    assert!(find_child(&arena, 0, "keep").is_some());
    assert_eq!(arena.nodes[0].file_count, 1);
}

#[test]
fn cancellation_aborts_scan() {
    let root = tempfile::tempdir().unwrap();
    write_bytes(&root.path().join("x/a.bin"), 1000);
    let err = scanner::scan(root.path(), &opts(), Arc::new(AtomicBool::new(true)), |_| {}).unwrap_err();
    assert_eq!(err, ScanError::Cancelled);
}

#[test]
fn progress_reports_final_done_event() {
    let root = tempfile::tempdir().unwrap();
    write_bytes(&root.path().join("x/a.bin"), 1000);
    let mut events = Vec::new();
    let opts = ScanOptions {
        exclusions: vec![],
        progress_interval: Duration::from_millis(0),
        ..ScanOptions::default()
    };
    scanner::scan(root.path(), &opts, Arc::new(AtomicBool::new(false)), |p| events.push(p.clone())).unwrap();
    let last = events.last().unwrap();
    assert!(last.done);
    assert_eq!(last.files_scanned, 1);
    assert_eq!(last.dirs_scanned, 1);
}

#[cfg(unix)]
#[test]
fn unreadable_directories_are_counted() {
    use std::os::unix::fs::PermissionsExt;
    if unsafe_is_root() {
        return; // root ignores permissions
    }
    let root = tempfile::tempdir().unwrap();
    let locked = root.path().join("locked");
    write_bytes(&locked.join("secret.bin"), 1000);
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();
    let arena = scan(root.path());
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();
    assert_eq!(arena.unreadable_dirs, 1);
}

#[cfg(unix)]
fn unsafe_is_root() -> bool {
    std::env::var("USER").map(|u| u == "root").unwrap_or(false)
}

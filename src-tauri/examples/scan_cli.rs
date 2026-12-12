//! Headless scan for benchmarking: `cargo run --release --example scan_cli -- <path>`
use diskverse_lib::scanner::{scan, ScanOptions};
use std::sync::{atomic::AtomicBool, Arc};

fn main() {
    let root = std::env::args().nth(1).unwrap_or_else(|| ".".into());
    let t = std::time::Instant::now();
    let arena = scan(root.as_ref(), &ScanOptions::default(), Arc::new(AtomicBool::new(false)), |_| {})
        .expect("scan failed");
    let r = &arena.nodes[0];
    println!(
        "{} | {:.2} GB physical, {:.2} GB logical | {} files, {} dirs | {} unreadable | {} hardlinked inodes | {} names interned | {:.2?}",
        arena.root_path.display(),
        r.total_physical_bytes as f64 / 1e9,
        r.total_logical_bytes as f64 / 1e9,
        r.file_count,
        r.dir_count,
        arena.unreadable_dirs,
        arena.hardlinks_tracked,
        arena.names.len(),
        t.elapsed()
    );
    for &c in r.children_ids.iter().take(5) {
        println!("  {:>10.2} MB  {}", arena.nodes[c as usize].total_physical_bytes as f64 / 1e6, arena.name(c));
    }
}

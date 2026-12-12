mod common;
use common::*;
use diskverse_lib::cleanup::{find_candidates, is_safe_build_output, CleanupKind};
use std::fs;

fn touch(p: &std::path::Path) {
    write_bytes(p, 4096);
}

#[test]
fn dist_with_marker_and_no_sources_is_safe() {
    let t = tempfile::tempdir().unwrap();
    touch(&t.path().join("package.json"));
    touch(&t.path().join("dist/bundle.js"));
    touch(&t.path().join("dist/assets/app.css"));
    assert!(is_safe_build_output(&t.path().join("dist")));
}

#[test]
fn build_without_project_marker_is_never_flagged() {
    let t = tempfile::tempdir().unwrap();
    touch(&t.path().join("build/output.o"));
    assert!(!is_safe_build_output(&t.path().join("build")));
}

#[test]
fn build_containing_source_files_is_never_flagged() {
    for (marker, src) in [
        ("Cargo.toml", "build/gen/lib.rs"),
        ("package.json", "dist/types/index.ts"),
        ("pyproject.toml", "build/lib/mod.py"),
        ("pom.xml", "build/Main.java"),
        ("CMakeLists.txt", "build/main.cpp"),
        ("build.gradle", "build/App.tsx"),
    ] {
        let t = tempfile::tempdir().unwrap();
        touch(&t.path().join(marker));
        touch(&t.path().join(src));
        let dir = t.path().join(src.split('/').next().unwrap());
        assert!(!is_safe_build_output(&dir), "{marker} + {src} must not be flagged");
    }
}

#[test]
fn only_build_and_dist_names_qualify() {
    let t = tempfile::tempdir().unwrap();
    touch(&t.path().join("package.json"));
    touch(&t.path().join("out/x.js"));
    assert!(!is_safe_build_output(&t.path().join("out")));
}

#[test]
fn candidates_are_marker_verified_and_never_preselected() {
    let t = tempfile::tempdir().unwrap();
    let p = t.path();
    // verified
    touch(&p.join("web/package.json"));
    write_bytes(&p.join("web/node_modules/react/index.js"), 200_000);
    write_bytes(&p.join("web/node_modules/react/node_modules/x/y.js"), 1000);
    touch(&p.join("crate/Cargo.toml"));
    write_bytes(&p.join("crate/target/debug/app"), 300_000);
    touch(&p.join("py/.venv/pyvenv.cfg"));
    touch(&p.join("py/pkg/__pycache__/m.cpython-312.pyc"));
    touch(&p.join("web/dist/app.js"));
    // NOT verified
    write_bytes(&p.join("loose/node_modules/a.js"), 5000);
    write_bytes(&p.join("notes/target/thing.txt"), 5000);
    touch(&p.join("fake/venv/readme.txt"));
    touch(&p.join("crate/build/build.rs"));

    let arena = scan(p);
    let c = find_candidates(&arena, diskverse_lib::scanner::now_secs(), None);
    let kinds: Vec<_> = c.iter().map(|c| (c.kind, c.path.clone())).collect();
    let has = |k: CleanupKind, suffix: &str| kinds.iter().any(|(kk, path)| *kk == k && path.ends_with(suffix));

    assert!(has(CleanupKind::NodeModules, "web/node_modules"));
    assert!(has(CleanupKind::RustTarget, "crate/target"));
    assert!(has(CleanupKind::PythonVenv, "py/.venv"));
    assert!(has(CleanupKind::PyCache, "pkg/__pycache__"));
    assert!(has(CleanupKind::BuildOutput, "web/dist"));
    assert!(!kinds.iter().any(|(_, path)| path.contains("loose")));
    assert!(!kinds.iter().any(|(_, path)| path.contains("notes")));
    assert!(!kinds.iter().any(|(_, path)| path.contains("fake")));
    assert!(!kinds.iter().any(|(_, path)| path.ends_with("crate/build")));
    assert_eq!(
        kinds.iter().filter(|(k, _)| *k == CleanupKind::NodeModules).count(),
        1,
        "nested node_modules are not reported separately"
    );
    assert!(c.iter().all(|c| !c.selected), "zero items preselected");
    assert!(c.windows(2).all(|w| w[0].physical_bytes >= w[1].physical_bytes));
    let _ = fs::metadata(p);
}

#[test]
fn stale_downloads_need_size_and_age() {
    let t = tempfile::tempdir().unwrap();
    let home = t.path().canonicalize().unwrap();
    write_bytes(&home.join("Downloads/a.bin"), 1024 * 1024);
    let arena = scan(&home);
    let now = diskverse_lib::scanner::now_secs();
    // too small (< 500 MB) even far in the future
    let c = find_candidates(&arena, now + 400 * 86_400, Some(&home));
    assert!(c.iter().all(|c| c.kind != CleanupKind::StaleDownloads));
}

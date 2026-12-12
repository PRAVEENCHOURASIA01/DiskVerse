//! Shared application core, used by both Tauri commands and the Dev API.

use crate::cleanup::{self, CleanupCandidate};
use crate::model::{Arena, NodeView, SearchHit};
use crate::scanner::now_secs;
use serde::Serialize;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex, RwLock};

pub const SEARCH_LIMIT: usize = 200;

#[derive(Default)]
pub struct AppCore {
    pub arena: RwLock<Option<Arena>>,
    pub cancel: Mutex<Option<Arc<AtomicBool>>>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ScanSummary {
    pub root_id: u32,
    pub root_path: String,
    pub total_physical_bytes: u64,
    pub total_logical_bytes: u64,
    pub file_count: u64,
    pub dir_count: u64,
    pub unreadable_dirs: u64,
    pub scanned_at: u64,
}

impl AppCore {
    pub fn summary(&self) -> Option<ScanSummary> {
        let g = self.arena.read().ok()?;
        let a = g.as_ref()?;
        let r = &a.nodes[0];
        Some(ScanSummary {
            root_id: 0,
            root_path: a.root_path.to_string_lossy().to_string(),
            total_physical_bytes: r.total_physical_bytes,
            total_logical_bytes: r.total_logical_bytes,
            file_count: r.file_count,
            dir_count: r.dir_count,
            unreadable_dirs: a.unreadable_dirs,
            scanned_at: a.scanned_at,
        })
    }

    pub fn node_view(&self, id: u32) -> Result<NodeView, String> {
        let g = self.arena.read().map_err(|_| "state poisoned")?;
        let a = g.as_ref().ok_or("no scan has completed yet")?;
        a.view(id).ok_or_else(|| format!("node {id} not found"))
    }

    pub fn search(&self, q: &str) -> Result<Vec<SearchHit>, String> {
        let g = self.arena.read().map_err(|_| "state poisoned")?;
        let a = g.as_ref().ok_or("no scan has completed yet")?;
        Ok(a.search(q, SEARCH_LIMIT))
    }

    pub fn cleanup_candidates(&self) -> Result<Vec<CleanupCandidate>, String> {
        let g = self.arena.read().map_err(|_| "state poisoned")?;
        let a = g.as_ref().ok_or("no scan has completed yet")?;
        Ok(cleanup::find_candidates(a, now_secs(), cleanup::home_dir().as_deref()))
    }
}

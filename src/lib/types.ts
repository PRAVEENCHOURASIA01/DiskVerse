export type FileCategory = "code" | "media" | "image" | "archive" | "document" | "other";

export interface FileEntry {
  name: string;
  physical_bytes: number;
  logical_bytes: number;
  last_modified: number;
  category: FileCategory;
}

export interface NodeSummary {
  id: number;
  name: string;
  physical_bytes: number;
  logical_bytes: number;
  file_count: number;
  dir_count: number;
  last_modified: number;
  dominant_category: FileCategory;
  child_count: number;
}

export interface ChildView extends NodeSummary {
  moons: NodeSummary[];
}

export interface NodeView extends NodeSummary {
  parent_id: number | null;
  path: string;
  ancestors: { id: number; name: string }[];
  children: ChildView[];
  top_files: FileEntry[];
  other_files_bytes: number;
}

export interface ScanProgress {
  files_scanned: number;
  dirs_scanned: number;
  bytes_scanned: number;
  unreadable_dirs: number;
  current_path: string;
  done: boolean;
}

export interface ScanSummary {
  root_id: number;
  root_path: string;
  total_physical_bytes: number;
  total_logical_bytes: number;
  file_count: number;
  dir_count: number;
  unreadable_dirs: number;
  scanned_at: number;
}

export interface SearchHit {
  kind: "dir" | "file";
  node_id: number;
  name: string;
  path: string;
  physical_bytes: number;
}

export type CleanupKind =
  | "node_modules"
  | "rust_target"
  | "python_venv"
  | "py_cache"
  | "gradle"
  | "xcode_derived_data"
  | "stale_downloads"
  | "build_output";

export interface CleanupCandidate {
  node_id: number;
  path: string;
  kind: CleanupKind;
  reason: string;
  physical_bytes: number;
  last_modified: number;
  selected: boolean;
}

export interface DockerDfItem {
  kind: string;
  total_count: number;
  active: number;
  size_bytes: number;
  reclaimable_bytes: number;
  reclaimable_percent: number | null;
}

export interface DockerUsage {
  available: boolean;
  items: DockerDfItem[];
  total_reclaimable_bytes: number;
  error: string | null;
}

export interface DiskAccess {
  platform: "macos" | "windows" | "linux";
  status: "granted" | "limited";
  probed_path: string | null;
  settings_url: string | null;
}

export interface DriveInfo {
  name: string;
  mount_point: string;
  file_system: string;
  total_bytes: number;
  available_bytes: number;
  removable: boolean;
}

export interface TrashOutcome {
  path: string;
  freed_physical_bytes: number;
  freed_logical_bytes: number;
  removed_files: number;
  removed_dirs: number;
  parent_id: number | null;
}

export interface PlatformInfo {
  os: "macos" | "windows" | "linux";
  default_quality: "high" | "performance";
  home_dir: string | null;
}

export interface DevApiStatus {
  running: boolean;
  base_url: string;
  token: string;
  error: string | null;
}

export type Lens = "size" | "age" | "type";
export type Quality = "high" | "performance";

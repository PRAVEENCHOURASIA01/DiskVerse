import type {
  CleanupCandidate,
  DevApiStatus,
  DiskAccess,
  DockerUsage,
  DriveInfo,
  NodeView,
  PlatformInfo,
  ScanProgress,
  ScanSummary,
  SearchHit,
  TrashOutcome,
} from "./types";
import { mockBackend } from "./mock";

/** True inside the Tauri webview; false in a plain browser (UI preview). */
export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

type Handler<T> = (payload: T) => void;

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri) return mockBackend.invoke<T>(cmd, args);
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

async function on<T>(event: string, handler: Handler<T>): Promise<() => void> {
  if (!isTauri) return mockBackend.listen(event, handler as Handler<unknown>);
  const { listen } = await import("@tauri-apps/api/event");
  return listen<T>(event, (e) => handler(e.payload));
}

export const api = {
  startScan: (path: string) => call<void>("start_scan", { path }),
  cancelScan: () => call<boolean>("cancel_scan"),
  getScanSummary: () => call<ScanSummary | null>("get_scan_summary"),
  getNode: (id: number) => call<NodeView>("get_node", { id }),
  searchNodes: (query: string) => call<SearchHit[]>("search_nodes", { query }),
  trashPath: (path: string) => call<TrashOutcome>("trash_path", { path }),
  openPath: (path: string) => call<void>("open_path", { path }),
  revealPath: (path: string) => call<void>("reveal_path", { path }),
  getCleanupCandidates: () => call<CleanupCandidate[]>("get_cleanup_candidates"),
  getDockerDiskUsage: () => call<DockerUsage>("get_docker_disk_usage"),
  dockerPrune: () => call<string>("docker_prune", { confirmed: true }),
  checkDiskAccess: () => call<DiskAccess>("check_disk_access"),
  openFullDiskAccessSettings: () => call<void>("open_full_disk_access_settings"),
  listDrives: () => call<DriveInfo[]>("list_drives"),
  platformInfo: () => call<PlatformInfo>("platform_info"),
  devApiStatus: () => call<DevApiStatus>("dev_api_status"),
  setDevApi: (enabled: boolean) => call<DevApiStatus>("set_dev_api", { enabled }),

  onScanProgress: (h: Handler<ScanProgress>) => on("scan-progress", h),
  onScanComplete: (h: Handler<ScanSummary | null>) => on("scan-complete", h),
  onScanError: (h: Handler<string>) => on("scan-error", h),
  onScanCancelled: (h: Handler<null>) => on("scan-cancelled", h),
};

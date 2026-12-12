import { create } from "zustand";
import { api } from "./api";
import type {
  DiskAccess,
  Lens,
  NodeView,
  PlatformInfo,
  Quality,
  ScanProgress,
  ScanSummary,
} from "./types";

export type Phase = "idle" | "scanning" | "ready";

export interface Toast {
  id: number;
  kind: "info" | "error" | "success";
  text: string;
}

export interface WarpRequest {
  /** Target node that becomes the new central star. */
  toId: number;
  /** World position of the planet we fly into (null = straight jump). */
  from: [number, number, number] | null;
  /** Optional top file to highlight after warping. */
  file?: string;
}

export interface TrashRequest {
  name: string;
  path: string;
  bytes: number;
}

interface State {
  phase: Phase;
  platform: PlatformInfo | null;
  access: DiskAccess | null;
  progress: ScanProgress | null;
  summary: ScanSummary | null;
  scanError: string | null;

  view: NodeView | null;
  hoveredId: number | null;
  selectedId: number | null;
  hoveredFile: string | null;
  selectedFile: string | null;
  warp: WarpRequest | null;

  lens: Lens;
  quality: Quality;
  /** Space toggles a full orbital freeze. */
  paused: boolean;
  /** Incremented to ask the camera to fly back to the system overview. */
  homeTick: number;
  /** Marker-verified cleanup total for the HUD pill (null = unknown / loading). */
  reclaimable: { bytes: number; count: number } | null;
  trashRequest: TrashRequest | null;
  drawerOpen: boolean;
  drawerFilter: "all" | "cluster";
  searchOpen: boolean;
  cleanupOpen: boolean;
  settingsOpen: boolean;
  toasts: Toast[];

  init: () => Promise<void>;
  startScan: (path: string) => Promise<void>;
  cancelScan: () => Promise<void>;
  navigate: (id: number, file?: string) => Promise<void>;
  requestWarp: (w: WarpRequest) => void;
  completeWarp: () => Promise<void>;
  refresh: () => Promise<void>;
  setHovered: (id: number | null) => void;
  setSelected: (id: number | null) => void;
  setHoveredFile: (name: string | null) => void;
  setSelectedFile: (name: string | null) => void;
  setLens: (l: Lens) => void;
  setQuality: (q: Quality) => void;
  setDrawerOpen: (open: boolean) => void;
  togglePaused: () => void;
  goHome: () => void;
  loadReclaimable: () => Promise<void>;
  newScan: () => void;
  set: (p: Partial<State>) => void;
  toast: (kind: Toast["kind"], text: string) => void;
}

let toastId = 0;
let initialized = false;
const QUALITY_KEY = "diskverse.quality";
const DRAWER_KEY = "diskverse.drawer";

export const useStore = create<State>((set, get) => ({
  phase: "idle",
  platform: null,
  access: null,
  progress: null,
  summary: null,
  scanError: null,
  view: null,
  hoveredId: null,
  selectedId: null,
  hoveredFile: null,
  selectedFile: null,
  warp: null,
  lens: "size",
  quality: "performance",
  paused: false,
  homeTick: 0,
  reclaimable: null,
  trashRequest: null,
  // The companion table starts collapsed so the universe gets the viewport; remembered per user.
  drawerOpen: typeof localStorage !== "undefined" && localStorage.getItem(DRAWER_KEY) === "open",
  drawerFilter: "all",
  searchOpen: false,
  cleanupOpen: false,
  settingsOpen: false,
  toasts: [],

  init: async () => {
    // StrictMode mounts effects twice in dev; listeners must register once.
    if (initialized) return;
    initialized = true;
    const [platform, access] = await Promise.all([api.platformInfo(), api.checkDiskAccess()]);
    const saved = localStorage.getItem(QUALITY_KEY) as Quality | null;
    set({ platform, access, quality: saved ?? platform.default_quality });

    await api.onScanProgress((p) => set({ progress: p }));
    await api.onScanComplete(async (s) => {
      set({ summary: s, phase: "ready" });
      if (s) await get().navigate(s.root_id);
      void get().loadReclaimable();
      if (s && s.unreadable_dirs > 0)
        get().toast("info", `${s.unreadable_dirs} folders could not be read (permission denied).`);
    });
    await api.onScanError((e) => {
      set({ phase: "idle", scanError: e });
      get().toast("error", e);
    });
    await api.onScanCancelled(() => set({ phase: get().view ? "ready" : "idle", progress: null }));
  },

  startScan: async (path) => {
    set({ phase: "scanning", progress: null, scanError: null });
    try {
      await api.startScan(path);
    } catch (e) {
      set({ phase: "idle", scanError: String(e) });
      get().toast("error", String(e));
    }
  },

  cancelScan: async () => {
    await api.cancelScan();
  },

  navigate: async (id, file) => {
    try {
      const view = await api.getNode(id);
      set({
        view,
        hoveredId: null,
        selectedId: null,
        hoveredFile: null,
        selectedFile: file ?? null,
        drawerFilter: "all",
      });
    } catch (e) {
      get().toast("error", String(e));
    }
  },

  requestWarp: (w) => set({ warp: w }),
  completeWarp: async () => {
    const w = get().warp;
    if (!w) return;
    await get().navigate(w.toId, w.file);
    set({ warp: null });
  },

  refresh: async () => {
    const v = get().view;
    if (v) {
      try {
        set({ view: await api.getNode(v.id) });
      } catch {
        if (v.parent_id !== null) await get().navigate(v.parent_id);
      }
    }
    void get().loadReclaimable();
  },

  setHovered: (id) => get().hoveredId !== id && set({ hoveredId: id }),
  setSelected: (id) => set({ selectedId: id }),
  setHoveredFile: (name) => get().hoveredFile !== name && set({ hoveredFile: name }),
  setSelectedFile: (name) => set({ selectedFile: name }),
  setLens: (lens) => set({ lens }),
  setQuality: (quality) => {
    localStorage.setItem(QUALITY_KEY, quality);
    set({ quality });
  },
  setDrawerOpen: (open) => {
    localStorage.setItem(DRAWER_KEY, open ? "open" : "closed");
    set({ drawerOpen: open });
  },
  togglePaused: () => set({ paused: !get().paused }),
  goHome: () => set({ selectedId: null, selectedFile: null, homeTick: get().homeTick + 1 }),
  loadReclaimable: async () => {
    try {
      const items = await api.getCleanupCandidates();
      set({ reclaimable: { bytes: items.reduce((s, i) => s + i.physical_bytes, 0), count: items.length } });
    } catch {
      set({ reclaimable: null });
    }
  },
  newScan: () =>
    set({ view: null, phase: "idle", progress: null, hoveredId: null, selectedId: null, hoveredFile: null, selectedFile: null, warp: null }),
  set: (p) => set(p),
  toast: (kind, text) => {
    const id = ++toastId;
    set({ toasts: [...get().toasts, { id, kind, text }] });
    setTimeout(() => set({ toasts: get().toasts.filter((t) => t.id !== id) }), 6000);
  },
}));

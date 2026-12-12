/**
 * In-browser stand-in for the Rust backend, used only when the UI is opened
 * outside Tauri (e.g. `npm run dev` in a normal browser) so the interface can
 * be previewed. The desktop app never uses it.
 */
import type {
  ChildView,
  FileCategory,
  FileEntry,
  NodeSummary,
  NodeView,
  SearchHit,
} from "./types";

interface MNode {
  id: number;
  parent: number | null;
  name: string;
  own: number;
  total: number;
  files: number;
  dirs: number;
  mtime: number;
  cat: FileCategory;
  children: number[];
  top: FileEntry[];
  other: number;
}

const CATS: FileCategory[] = ["code", "media", "image", "archive", "document", "other"];
const NAMES = [
  "Projects", "Library", "Movies", "Photos", "Music", "Downloads", "Documents", "Desktop",
  "node_modules", "target", "Caches", "Archive", "build", "assets", "src", "vendor", "Backups",
  "Xcode", "DerivedData", "Containers", "Steam", "VirtualBox VMs", "datasets", "renders",
];

let seed = 42;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

const nodes: MNode[] = [];
function build(parent: number | null, name: string, depth: number, scale: number): number {
  const id = nodes.length;
  const now = Date.now() / 1000;
  const n: MNode = {
    id, parent, name, own: 0, total: 0, files: 0, dirs: 0,
    mtime: now - rnd() ** 2 * 3 * 365 * 86400,
    cat: CATS[Math.floor(rnd() * CATS.length)], children: [], top: [], other: 0,
  };
  nodes.push(n);
  const fileCount = Math.floor(rnd() * 30);
  for (let i = 0; i < fileCount; i++) {
    const b = Math.floor(rnd() ** 3 * scale * 0.2);
    const ext = ["mp4", "zip", "png", "rs", "pdf", "bin"][Math.floor(rnd() * 6)];
    if (b > 1e6 && n.top.length < 20) {
      n.top.push({
        name: `file-${id}-${i}.${ext}`, physical_bytes: b, logical_bytes: b,
        last_modified: n.mtime, category: CATS[["rs", "mp4", "png", "zip", "pdf", "bin"].indexOf(ext)],
      });
    } else n.other += b;
    n.own += b;
    n.files++;
  }
  n.top.sort((a, b) => b.physical_bytes - a.physical_bytes);
  if (depth > 0) {
    const kids = depth === 3 ? 55 : Math.floor(rnd() * 14) + 2;
    for (let i = 0; i < kids; i++) {
      const nm = NAMES[Math.floor(rnd() * NAMES.length)] + (i > 8 ? `-${i}` : "");
      n.children.push(build(id, nm, depth - 1, scale * (0.15 + rnd() ** 2)));
    }
  }
  n.total = n.own + n.children.reduce((s, c) => s + nodes[c].total, 0);
  n.files += n.children.reduce((s, c) => s + nodes[c].files, 0);
  n.dirs = n.children.reduce((s, c) => s + nodes[c].dirs + 1, 0);
  n.children.sort((a, b) => nodes[b].total - nodes[a].total);
  return id;
}

const pathOf = (id: number): string => {
  const parts: string[] = [];
  for (let c: number | null = id; c !== null && c !== 0; c = nodes[c].parent) parts.push(nodes[c].name);
  return ["/Users/demo", ...parts.reverse()].join("/");
};

const summary = (id: number): NodeSummary => {
  const n = nodes[id];
  return {
    id, name: n.name, physical_bytes: n.total, logical_bytes: n.total, file_count: n.files,
    dir_count: n.dirs, last_modified: n.mtime, dominant_category: n.cat, child_count: n.children.length,
  };
};

const view = (id: number): NodeView => {
  const n = nodes[id];
  const ancestors: { id: number; name: string }[] = [];
  for (let c = n.parent; c !== null; c = nodes[c].parent) ancestors.unshift({ id: c, name: nodes[c].name });
  const children: ChildView[] = n.children.map((c, i) => ({
    ...summary(c),
    moons: i < 40 ? nodes[c].children.slice(0, 12).map(summary) : [],
  }));
  return { ...summary(id), parent_id: n.parent, path: pathOf(id), ancestors, children, top_files: n.top, other_files_bytes: n.other };
};

const listeners = new Map<string, Set<(p: unknown) => void>>();
const emit = (e: string, p: unknown) => listeners.get(e)?.forEach((h) => h(p));
let scanned = false;
let devApi = false;

function removeSubtree(id: number) {
  const n = nodes[id];
  if (n.parent === null) return;
  const p = nodes[n.parent];
  p.children = p.children.filter((c) => c !== id);
  for (let a: number | null = n.parent; a !== null; a = nodes[a].parent) {
    nodes[a].total -= n.total;
    nodes[a].files -= n.files;
    nodes[a].dirs -= n.dirs + 1;
  }
}

export const mockBackend = {
  listen(event: string, h: (p: unknown) => void) {
    if (!listeners.has(event)) listeners.set(event, new Set());
    listeners.get(event)!.add(h);
    return Promise.resolve(() => listeners.get(event)?.delete(h));
  },
  async invoke<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
    const r = (v: unknown) => v as T;
    switch (cmd) {
      case "platform_info":
        return r({ os: "macos", default_quality: "high", home_dir: "/Users/demo" });
      case "check_disk_access":
        return r({ platform: "macos", status: "granted", probed_path: "~/Library/Safari", settings_url: null });
      case "list_drives":
        return r([
          { name: "Macintosh HD", mount_point: "/", file_system: "apfs", total_bytes: 994e9, available_bytes: 312e9, removable: false },
          { name: "Backup", mount_point: "/Volumes/Backup", file_system: "exfat", total_bytes: 2e12, available_bytes: 1.4e12, removable: true },
        ]);
      case "start_scan": {
        if (!nodes.length) build(null, "/Users/demo", 3, 2.5e10);
        let step = 0;
        const t = setInterval(() => {
          step++;
          const f = step / 12;
          emit("scan-progress", {
            files_scanned: Math.floor(nodes[0].files * f), dirs_scanned: Math.floor(nodes[0].dirs * f),
            bytes_scanned: Math.floor(nodes[0].total * f), unreadable_dirs: Math.floor(3 * f),
            current_path: pathOf(Math.floor(rnd() * nodes.length)), done: step >= 12,
          });
          if (step >= 12) {
            clearInterval(t);
            scanned = true;
            emit("scan-complete", {
              root_id: 0, root_path: "/Users/demo", total_physical_bytes: nodes[0].total,
              total_logical_bytes: nodes[0].total, file_count: nodes[0].files, dir_count: nodes[0].dirs,
              unreadable_dirs: 3, scanned_at: Date.now() / 1000,
            });
          }
        }, 120);
        return r(undefined);
      }
      case "cancel_scan":
        return r(true);
      case "get_scan_summary":
        return r(null);
      case "get_node":
        if (!scanned) throw "no scan has completed yet";
        return r(view(args.id as number));
      case "search_nodes": {
        const q = String(args.query).toLowerCase();
        const hits: SearchHit[] = [];
        for (const n of nodes) {
          if (n.parent !== null && n.name.toLowerCase().includes(q))
            hits.push({ kind: "dir", node_id: n.id, name: n.name, path: pathOf(n.id), physical_bytes: n.total });
          for (const f of n.top)
            if (f.name.toLowerCase().includes(q))
              hits.push({ kind: "file", node_id: n.id, name: f.name, path: `${pathOf(n.id)}/${f.name}`, physical_bytes: f.physical_bytes });
        }
        return r(hits.sort((a, b) => b.physical_bytes - a.physical_bytes).slice(0, 200));
      }
      case "get_cleanup_candidates":
        return r(
          nodes
            .filter((n) => ["node_modules", "target", "DerivedData"].some((k) => n.name.startsWith(k)))
            .slice(0, 14)
            .map((n) => ({
              node_id: n.id, path: pathOf(n.id),
              kind: n.name.startsWith("node") ? "node_modules" : n.name.startsWith("target") ? "rust_target" : "xcode_derived_data",
              reason: "Demo data (browser preview)", physical_bytes: n.total, last_modified: n.mtime, selected: false,
            }))
            .sort((a, b) => b.physical_bytes - a.physical_bytes),
        );
      case "get_docker_disk_usage":
        return r({
          available: true, total_reclaimable_bytes: 4.85e9, error: null,
          items: [
            { kind: "Images", total_count: 14, active: 3, size_bytes: 9.2e9, reclaimable_bytes: 4.1e9, reclaimable_percent: 44 },
            { kind: "Containers", total_count: 5, active: 2, size_bytes: 2.1e8, reclaimable_bytes: 1.5e8, reclaimable_percent: 71 },
            { kind: "Local Volumes", total_count: 4, active: 2, size_bytes: 1.3e9, reclaimable_bytes: 0, reclaimable_percent: 0 },
            { kind: "Build Cache", total_count: 61, active: 0, size_bytes: 6e8, reclaimable_bytes: 6e8, reclaimable_percent: null },
          ],
        });
      case "docker_prune":
        return r("Total reclaimed space: 4.85GB (demo)");
      case "trash_path": {
        const path = String(args.path);
        const n = nodes.find((x) => pathOf(x.id) === path);
        if (!n) throw "path is not part of the current scan";
        const freed = n.total;
        removeSubtree(n.id);
        return r({ path, freed_physical_bytes: freed, freed_logical_bytes: freed, removed_files: n.files, removed_dirs: n.dirs + 1, parent_id: n.parent });
      }
      case "open_path":
      case "reveal_path":
      case "open_full_disk_access_settings":
        return r(undefined);
      case "dev_api_status":
      case "set_dev_api":
        if (cmd === "set_dev_api") devApi = Boolean(args.enabled);
        return r({ running: devApi, base_url: "http://127.0.0.1:7420", token: "demo".padEnd(64, "0"), error: null });
      default:
        throw `mock: unknown command ${cmd}`;
    }
  },
};

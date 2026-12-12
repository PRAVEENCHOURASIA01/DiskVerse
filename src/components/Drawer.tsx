import { ArrowDown, ArrowUp, ChevronRight, ExternalLink, File, Folder, FolderOpen, Layers, PanelRightOpen, Trash2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../lib/api";
import { MAX_PLANETS, colorFor } from "../lib/cosmos";
import { formatAge, formatBytes, formatDate, joinPath } from "../lib/format";
import { useStore } from "../lib/store";

type SortKey = "name" | "size" | "modified";

interface Row {
  key: string;
  kind: "dir" | "file" | "other";
  id: number | null;
  name: string;
  bytes: number;
  modified: number;
  color: string;
  path: string | null;
}

export const DRAWER_WIDTH = "min(420px, 34vw)";

export default function Drawer() {
  const view = useStore((s) => s.view)!;
  const open = useStore((s) => s.drawerOpen);
  const filter = useStore((s) => s.drawerFilter);
  const lens = useStore((s) => s.lens);
  const hoveredId = useStore((s) => s.hoveredId);
  const selectedId = useStore((s) => s.selectedId);
  const hoveredFile = useStore((s) => s.hoveredFile);
  const selectedFile = useStore((s) => s.selectedFile);
  const { set, setDrawerOpen, setHovered, setSelected, setHoveredFile, setSelectedFile, requestWarp, toast } = useStore.getState();

  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "size", desc: true });
  const rowRefs = useRef(new Map<string, HTMLDivElement>());

  const maxBytes = view.children[0]?.physical_bytes ?? 1;
  const rows = useMemo<Row[]>(() => {
    const kids = filter === "cluster" ? view.children.slice(MAX_PLANETS) : view.children;
    const out: Row[] = kids.map((c) => ({
      key: `d${c.id}`,
      kind: "dir",
      id: c.id,
      name: c.name,
      bytes: c.physical_bytes,
      modified: c.last_modified,
      color: colorFor(lens, c, maxBytes),
      path: joinPath(view.path, c.name),
    }));
    if (filter === "all") {
      for (const f of view.top_files)
        out.push({
          key: `f${f.name}`,
          kind: "file",
          id: null,
          name: f.name,
          bytes: f.physical_bytes,
          modified: f.last_modified,
          color: colorFor(lens, { ...f, dominant_category: f.category }, maxBytes),
          path: joinPath(view.path, f.name),
        });
      if (view.other_files_bytes > 0)
        out.push({ key: "other", kind: "other", id: null, name: "Other files (≤ 1 MB or beyond top 20)", bytes: view.other_files_bytes, modified: 0, color: "#475569", path: null });
    }
    const dir = sort.desc ? -1 : 1;
    out.sort((a, b) => {
      if (a.kind === "other") return 1;
      if (b.kind === "other") return -1;
      if (sort.key === "name") return dir * a.name.localeCompare(b.name);
      if (sort.key === "modified") return dir * (a.modified - b.modified);
      return dir * (a.bytes - b.bytes);
    });
    return out;
  }, [view, filter, lens, sort, maxBytes]);

  // 3D → table: keep the selected row in view.
  useEffect(() => {
    const key = selectedId !== null ? `d${selectedId}` : selectedFile ? `f${selectedFile}` : null;
    if (key) rowRefs.current.get(key)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [selectedId, selectedFile]);

  const total = Math.max(1, view.physical_bytes);

  const header = (key: SortKey, label: string, cls = "") => (
    <button
      className={`micro flex items-center gap-0.5 transition hover:text-slate-200 ${sort.key === key ? "text-slate-200" : ""} ${cls}`}
      onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key !== "name" }))}
    >
      {label}
      {sort.key === key && (sort.desc ? <ArrowDown size={10} /> : <ArrowUp size={10} />)}
    </button>
  );

  const grid = "grid grid-cols-[minmax(0,1fr)_64px_84px_64px] items-center gap-2";

  return (
    <>
      {!open && (
        <button
          className="glass pointer-events-auto absolute right-3 top-1/2 z-20 flex -translate-y-1/2 flex-col items-center gap-2 px-1.5 py-3 text-slate-400 transition hover:text-white"
          onClick={() => setDrawerOpen(true)}
          title="Show folder index (T)"
          aria-label="Show table"
        >
          <PanelRightOpen size={14} />
          <span className="micro [writing-mode:vertical-rl]">Index · {view.children.length + view.top_files.length}</span>
          <kbd>T</kbd>
        </button>
      )}
      <aside
        className="glass absolute bottom-3 right-3 top-[60px] z-20 flex flex-col overflow-hidden"
        style={{
          width: DRAWER_WIDTH,
          transform: open ? "none" : `translateX(calc(100% + 24px))`,
          opacity: open ? 1 : 0,
          transition: "transform 260ms cubic-bezier(0.2,0.8,0.2,1), opacity 200ms",
        }}
        aria-hidden={!open}
      >
        <div className="flex items-center gap-2 px-3 pb-2 pt-2.5">
          <div className="min-w-0 flex-1">
            <div className="micro">{filter === "cluster" ? "Smaller folders" : "Folder index"}</div>
            <div className="mt-0.5 truncate text-[12px] font-medium text-slate-100">{view.name}</div>
            <div className="num truncate text-[10px] text-slate-500" title={view.path}>{view.path}</div>
          </div>
          {filter === "cluster" && (
            <button className="btn-outline shrink-0" onClick={() => set({ drawerFilter: "all" })}>
              <Layers size={12} /> All
            </button>
          )}
          <button className="btn-icon shrink-0" onClick={() => setDrawerOpen(false)} title="Hide (T)" aria-label="Hide table">
            <ChevronRight size={14} />
          </button>
        </div>
        <div className="hairline-x" />
        <div className={`${grid} px-3 py-1.5`}>
          {header("name", "Name")}
          {header("size", "Size", "justify-end")}
          <span className="micro pl-2">Share</span>
          {header("modified", "Mod.", "justify-end")}
        </div>
        <div className="hairline-x" />
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto py-1" role="table">
          {rows.map((r) => {
            const selected = (r.kind === "dir" && r.id === selectedId) || (r.kind === "file" && r.name === selectedFile);
            const hot = (r.kind === "dir" && r.id === hoveredId) || (r.kind === "file" && r.name === hoveredFile);
            const pct = (r.bytes / total) * 100;
            return (
              <div
                key={r.key}
                role="row"
                ref={(el) => {
                  if (el) rowRefs.current.set(r.key, el);
                  else rowRefs.current.delete(r.key);
                }}
                className={`group relative mx-1 cursor-default rounded-md px-2 py-[5px] transition-colors duration-100 ${grid} ${
                  selected ? "bg-sky-400/[0.1] shadow-[inset_0_0_0_1px_rgb(125_211_252/0.28)]" : hot ? "bg-white/[0.05]" : "hover:bg-white/[0.035]"
                }`}
                onMouseEnter={() => (r.kind === "dir" ? setHovered(r.id) : r.kind === "file" && setHoveredFile(r.name))}
                onMouseLeave={() => (r.kind === "dir" ? setHovered(null) : setHoveredFile(null))}
                onClick={() => (r.kind === "dir" ? setSelected(r.id === selectedId ? null : r.id) : r.kind === "file" && setSelectedFile(r.name))}
                onDoubleClick={() => r.kind === "dir" && r.id !== null && requestWarp({ toId: r.id, from: null })}
              >
                {selected && <span className="absolute inset-y-1 left-0 w-[2px] rounded-full bg-sky-300" />}
                <div className="flex min-w-0 items-center gap-1.5">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: r.color, boxShadow: `0 0 6px ${r.color}` }} />
                  {r.kind === "dir" ? <Folder size={12} className="shrink-0 text-slate-500" /> : <File size={12} className="shrink-0 text-slate-600" />}
                  <span className={`truncate text-[12px] ${r.kind === "other" ? "italic text-slate-500" : "text-slate-200"}`} title={r.name}>
                    {r.name}
                  </span>
                </div>
                <span className="num text-right text-[11px] text-slate-200">{formatBytes(r.bytes)}</span>
                <div className="flex items-center gap-1.5">
                  <div className="capacity flex-1">
                    <span style={{ width: `${Math.max(pct, 0.6)}%`, background: r.color, boxShadow: `0 0 8px ${r.color}` }} />
                  </div>
                  <span className="num w-8 text-right text-[10px] text-slate-500">{pct < 1 ? pct.toFixed(1) : pct.toFixed(0)}%</span>
                </div>
                <div className="relative h-5">
                  <span className="num absolute inset-0 flex items-center justify-end text-[10px] text-slate-500 transition-opacity group-hover:opacity-0" title={formatDate(r.modified)}>
                    {formatAge(r.modified)}
                  </span>
                  {r.path && (
                    <div className="absolute inset-y-0 right-0 flex items-center gap-px opacity-0 transition-opacity group-hover:opacity-100">
                      <IconBtn title="Open" onClick={() => api.openPath(r.path!).catch((e) => toast("error", String(e)))}>
                        <ExternalLink size={11} />
                      </IconBtn>
                      <IconBtn title="Reveal in file manager" onClick={() => api.revealPath(r.path!).catch((e) => toast("error", String(e)))}>
                        <FolderOpen size={11} />
                      </IconBtn>
                      <IconBtn title="Move to Trash" danger onClick={() => set({ trashRequest: { name: r.name, path: r.path!, bytes: r.bytes } })}>
                        <Trash2 size={11} />
                      </IconBtn>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          {rows.length === 0 && <div className="py-10 text-center text-[12px] text-slate-500">This folder is empty.</div>}
        </div>
        <div className="hairline-x" />
        <div className="flex items-center justify-between px-3 py-1.5 text-[10px] text-slate-500">
          <span className="num">{view.children.length} folders · {view.top_files.length} major files</span>
          <span>Double-click to warp</span>
        </div>
      </aside>
    </>
  );
}

function IconBtn({ children, title, onClick, danger }: { children: React.ReactNode; title: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      title={title}
      aria-label={title}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={`flex h-5 w-5 items-center justify-center rounded text-slate-400 transition ${danger ? "hover:bg-rose-500/20 hover:text-rose-300" : "hover:bg-white/10 hover:text-white"}`}
    >
      {children}
    </button>
  );
}

import { ChevronDown, ChevronRight, FolderSearch, Gauge, HardDrive, Home, RefreshCw, Search, Settings, Sparkles, Usb } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { formatBytes } from "../lib/format";
import { useStore } from "../lib/store";
import type { DriveInfo, Lens } from "../lib/types";
import PrivacyBadge from "./PrivacyBadge";

const LENSES: { id: Lens; label: string; hint: string }[] = [
  { id: "size", label: "Size", hint: "Colour by footprint" },
  { id: "age", label: "Age", hint: "Colour by last modified" },
  { id: "type", label: "Type", hint: "Biome by dominant file type" },
];

export function Logo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="3.2" fill="url(#lg)" />
      <ellipse cx="12" cy="12" rx="10" ry="4.2" stroke="rgb(125 211 252 / 0.7)" strokeWidth="1" transform="rotate(-18 12 12)" />
      <circle cx="20.6" cy="9.1" r="1.3" fill="#7dd3fc" />
      <defs>
        <radialGradient id="lg">
          <stop offset="0" stopColor="#fff6d6" />
          <stop offset="1" stopColor="#f59e0b" />
        </radialGradient>
      </defs>
    </svg>
  );
}

function DriveSwitcher() {
  const summary = useStore((s) => s.summary);
  const platform = useStore((s) => s.platform);
  const phase = useStore((s) => s.phase);
  const { startScan, newScan } = useStore.getState();
  const [open, setOpen] = useState(false);
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    api.listDrives().then(setDrives).catch(() => setDrives([]));
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [open]);

  const root = summary?.root_path ?? "";
  const label = root === "/" ? "Root volume" : root.split(/[\\/]/).filter(Boolean).pop() ?? root;
  const go = (path: string) => {
    setOpen(false);
    void startScan(path);
  };

  return (
    <div ref={ref} className="relative">
      <button
        className="flex h-7 items-center gap-1.5 rounded-md border border-white/[0.06] bg-white/[0.03] px-2 text-[11px] text-slate-200 transition hover:border-white/15"
        onClick={() => setOpen((o) => !o)}
        disabled={phase === "scanning"}
        title={root}
      >
        <HardDrive size={12} className="text-slate-400" />
        <span className="max-w-[120px] truncate">{label}</span>
        <ChevronDown size={11} className="text-slate-500" />
      </button>
      {open && (
        <div className="glass glass-strong rise-in absolute left-0 top-9 z-50 w-72 p-1.5">
          <div className="micro px-2 pb-1 pt-1">Scan target</div>
          {platform?.home_dir && (
            <MenuItem icon={<Home size={13} />} title="Home folder" sub={platform.home_dir} onClick={() => go(platform.home_dir!)} />
          )}
          {drives.map((d) => {
            const used = d.total_bytes - d.available_bytes;
            return (
              <MenuItem
                key={d.mount_point}
                icon={d.removable ? <Usb size={13} /> : <HardDrive size={13} />}
                title={d.name || d.mount_point}
                sub={`${d.mount_point} · ${d.file_system}`}
                right={`${formatBytes(used)} / ${formatBytes(d.total_bytes)}`}
                fill={used / Math.max(1, d.total_bytes)}
                onClick={() => go(d.mount_point)}
              />
            );
          })}
          <div className="hairline-x my-1" />
          <MenuItem
            icon={<FolderSearch size={13} />}
            title="Choose another folder…"
            onClick={() => {
              setOpen(false);
              newScan();
            }}
          />
        </div>
      )}
    </div>
  );
}

function MenuItem({ icon, title, sub, right, fill, onClick }: { icon: React.ReactNode; title: string; sub?: string; right?: string; fill?: number; onClick: () => void }) {
  return (
    <button onClick={onClick} className="flex w-full items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition hover:bg-white/[0.06]">
      <span className="mt-0.5 text-slate-400">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[12px] text-slate-100">{title}</span>
          {right && <span className="num shrink-0 text-[10px] text-slate-500">{right}</span>}
        </span>
        {fill !== undefined && (
          <span className="capacity mt-1 block">
            <span style={{ width: `${fill * 100}%`, background: "linear-gradient(90deg,#38bdf8,#7dd3fc)" }} />
          </span>
        )}
        {sub && <span className="num mt-0.5 block truncate text-[10px] text-slate-500">{sub}</span>}
      </span>
    </button>
  );
}

function Breadcrumbs() {
  const view = useStore((s) => s.view)!;
  const navigate = useStore((s) => s.navigate);
  // Collapse the middle of deep paths: first … last two.
  const anc = view.ancestors;
  const shown = anc.length > 3 ? [anc[0], null, ...anc.slice(-2)] : anc;
  return (
    <nav className="flex min-w-0 items-center text-[11px] text-slate-400" aria-label="Breadcrumbs">
      {shown.map((a, i) =>
        a === null ? (
          <span key={`gap${i}`} className="flex items-center">
            <span className="px-1 text-slate-600" title={anc.slice(1, -2).map((x) => x.name).join(" / ")}>…</span>
            <ChevronRight size={11} className="shrink-0 text-slate-600" />
          </span>
        ) : (
          <span key={a.id} className="flex min-w-0 items-center">
            <button className="max-w-[120px] truncate rounded px-1 py-0.5 transition hover:bg-white/[0.06] hover:text-white" onClick={() => navigate(a.id)}>
              {a.name}
            </button>
            <ChevronRight size={11} className="shrink-0 text-slate-600" />
          </span>
        ),
      )}
      <span className="max-w-[200px] truncate px-1 font-medium text-white">{view.name}</span>
    </nav>
  );
}

function ReclaimPill() {
  const r = useStore((s) => s.reclaimable);
  const set = useStore((s) => s.set);
  return (
    <button
      onClick={() => set({ cleanupOpen: true })}
      className="group flex h-7 items-center gap-2 rounded-md border border-amber-300/20 bg-amber-400/[0.06] pl-2 pr-2.5 transition hover:border-amber-300/45 hover:bg-amber-400/[0.12]"
      title="Smart Cleanup: marker-verified caches and build output"
    >
      <Sparkles size={12} className="text-amber-300" />
      <span className="micro hidden text-amber-200/70 xl:inline">Reclaimable</span>
      <span className="num text-[11px] text-amber-100">{r ? formatBytes(r.bytes) : "—"}</span>
    </button>
  );
}

export default function TopHud() {
  const view = useStore((s) => s.view)!;
  const lens = useStore((s) => s.lens);
  const quality = useStore((s) => s.quality);
  const summary = useStore((s) => s.summary);
  const phase = useStore((s) => s.phase);
  const { setLens, setQuality, set, startScan } = useStore.getState();
  const isMac = navigator.userAgent.includes("Mac");

  return (
    <header className="pointer-events-none absolute inset-x-3 top-3 z-30 flex items-center justify-between gap-3">
      <div className="glass pointer-events-auto flex h-10 min-w-0 items-center gap-2 pl-2.5 pr-2">
        <Logo />
        <span className="hidden text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-200 lg:inline">DiskVerse</span>
        <span className="vrule" />
        <DriveSwitcher />
        <span className="vrule" />
        <Breadcrumbs />
        <span className="num ml-1 shrink-0 rounded border border-white/[0.06] px-1.5 py-0.5 text-[10px] text-slate-300">{formatBytes(view.physical_bytes)}</span>
      </div>

      <div className="pointer-events-auto absolute left-1/2 hidden -translate-x-1/2 md:block">
        <div className="glass flex h-10 items-center px-1.5">
          <div className="segmented" role="radiogroup" aria-label="Visual lens">
            {LENSES.map((l) => (
              <button key={l.id} role="radio" aria-checked={lens === l.id} title={l.hint} onClick={() => setLens(l.id)}>
                {l.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="glass pointer-events-auto flex h-10 shrink-0 items-center gap-1 px-1.5">
        <PrivacyBadge />
        <ReclaimPill />
        <span className="vrule mx-0.5" />
        <div className="segmented" role="radiogroup" aria-label="Graphics quality">
          <button role="radio" aria-checked={quality === "high"} onClick={() => setQuality("high")} title="Cinematic shaders, bloom, ACES tone mapping">
            <span className="flex items-center gap-1"><Sparkles size={10} />High</span>
          </button>
          <button role="radio" aria-checked={quality === "performance"} onClick={() => setQuality("performance")} title="Lighter shaders, no post-processing (integrated GPUs)">
            <span className="flex items-center gap-1"><Gauge size={10} />Perf</span>
          </button>
        </div>
        <span className="vrule mx-0.5" />
        <button className="btn" onClick={() => set({ searchOpen: true })} title="Search folders & major files (>1 MB)" aria-label="Search">
          <Search size={13} />
          <kbd>{isMac ? "⌘K" : "Ctrl K"}</kbd>
        </button>
        <button className="btn-icon" disabled={phase === "scanning" || !summary} title="Rescan" aria-label="Rescan" onClick={() => summary && startScan(summary.root_path)}>
          <RefreshCw size={13} />
        </button>
        <button className="btn-icon" onClick={() => set({ settingsOpen: true })} title="Developer settings" aria-label="Developer settings">
          <Settings size={13} />
        </button>
      </div>
    </header>
  );
}

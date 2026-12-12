import { CircleHelp, LocateFixed, Pause, Play } from "lucide-react";
import { useState } from "react";
import { CATEGORY_COLORS, CATEGORY_LABELS } from "../lib/cosmos";
import { formatBytes, formatCount } from "../lib/format";
import { useStore } from "../lib/store";
import type { FileCategory } from "../lib/types";

function Swatch({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: color, boxShadow: `0 0 6px ${color}` }} />
      <span className="text-[10px] text-slate-300">{label}</span>
    </span>
  );
}

const SWATCHES: Record<string, { color: string; label: string }[]> = {
  size: [
    { color: "#5eead4", label: "Small" },
    { color: "#818cf8", label: "Medium" },
    { color: "#ffb020", label: "> 1 GB" },
    { color: "#ff3b5c", label: "> 10 GB" },
  ],
  age: [
    { color: "#dbeafe", label: "< 7 d" },
    { color: "#fbbf24", label: "< 6 mo" },
    { color: "#d97706", label: "6–12 mo" },
    { color: "#8b0f1f", label: "> 1 yr" },
  ],
  type: (Object.keys(CATEGORY_COLORS) as FileCategory[]).map((c) => ({ color: CATEGORY_COLORS[c], label: CATEGORY_LABELS[c].split(" ")[0] })),
};

/** Bottom-left telemetry strip: lens key, orbital state, scan totals, help. */
export default function Legend() {
  const lens = useStore((s) => s.lens);
  const summary = useStore((s) => s.summary);
  const paused = useStore((s) => s.paused);
  const damped = useStore((s) => s.hoveredId !== null || s.hoveredFile !== null);
  const togglePaused = useStore((s) => s.togglePaused);
  const goHome = useStore((s) => s.goHome);
  const [help, setHelp] = useState(false);

  const state = paused ? "Paused" : damped ? "Damped ×0.04" : "Nominal ×1.00";

  return (
    <div className="pointer-events-auto absolute bottom-3 left-3 z-20 flex flex-col items-start gap-2">
      {help && (
        <div className="glass rise-in w-[320px] space-y-1.5 p-3 text-[11px] leading-snug text-slate-400">
          <div className="micro text-slate-300">Reading the system</div>
          <p>☀ Star = current folder · ● Planets = subfolders (top 40) · ◦ Moons = their subfolders · ◆ Asteroids = files &gt; 1 MB</p>
          <p>Planet area scales proportionally to disk size (smallest items clamped for visibility).</p>
          <p>Orbits are Keplerian: inner worlds move faster. Hovering anything slows time so it is easy to click.</p>
          <p>Scroll zooms toward the pointer. Click a planet to lock the camera onto it and follow its orbit.</p>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 text-[10px]">
            <span><kbd>Dbl-click</kbd> warp in</span>
            <span><kbd>⌫</kbd> go up</span>
            <span><kbd>Space</kbd> pause orbits</span>
            <span><kbd>T</kbd> toggle index</span>
            <span><kbd>⌘K</kbd> search</span>
            <span><kbd>Esc</kbd> deselect</span>
            <span><kbd>Click</kbd> lock onto planet</span>
            <span><kbd>H</kbd> overview</span>
          </div>
          {summary && summary.unreadable_dirs > 0 && (
            <p className="text-amber-300/90">{formatCount(summary.unreadable_dirs)} folders were unreadable and are not counted.</p>
          )}
        </div>
      )}
      <div className="glass flex h-9 items-center gap-3 pl-2 pr-1.5">
        <button
          className="flex h-6 items-center gap-1.5 rounded px-1.5 transition hover:bg-white/[0.06]"
          onClick={togglePaused}
          title="Pause / resume orbits (Space)"
        >
          {paused ? <Play size={11} className="text-amber-300" /> : <Pause size={11} className="text-slate-400" />}
          <span className="micro text-[9px] text-slate-500">Orbits</span>
          <span className={`num text-[10px] ${paused ? "text-amber-300" : damped ? "text-sky-300" : "text-emerald-300/90"}`}>{state}</span>
        </button>
        <button className="btn-icon h-6 w-6" onClick={goHome} title="Back to system overview (H)" aria-label="Back to system overview">
          <LocateFixed size={12} />
        </button>
        <span className="vrule" />
        <span className="micro text-[9px] text-slate-500">{lens}</span>
        <div className="flex items-center gap-2.5">
          {SWATCHES[lens].map((s) => (
            <Swatch key={s.label} {...s} />
          ))}
        </div>
        {summary && (
          <>
            <span className="vrule" />
            <span className="num hidden text-[10px] text-slate-400 lg:inline">
              {formatCount(summary.file_count)} files · {formatBytes(summary.total_physical_bytes)}
            </span>
          </>
        )}
        <button className={`btn-icon h-6 w-6 ${help ? "bg-white/[0.08] text-white" : ""}`} onClick={() => setHelp((h) => !h)} title="Legend & shortcuts" aria-label="Legend & shortcuts">
          <CircleHelp size={13} />
        </button>
      </div>
    </div>
  );
}

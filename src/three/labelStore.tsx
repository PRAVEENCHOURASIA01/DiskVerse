/** DOM side of the 3D labels (kept free of three.js so it ships in the main bundle cheaply). */
import { create } from "zustand";

export interface LabelSpec {
  key: string;
  title: string;
  sub?: string;
  accent?: boolean;
}

interface LabelState {
  labels: Record<string, LabelSpec>;
  put: (l: LabelSpec) => void;
  drop: (key: string) => void;
}

export const useLabels = create<LabelState>((set) => ({
  labels: {},
  put: (l) => set((s) => ({ labels: { ...s.labels, [l.key]: l } })),
  drop: (key) =>
    set((s) => {
      const next = { ...s.labels };
      delete next[key];
      return { labels: next };
    }),
}));

export const labelElements = new Map<string, HTMLDivElement>();

export function LabelOverlay() {
  const labels = useLabels((s) => s.labels);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {Object.values(labels).map((l) => (
        <div
          key={l.key}
          ref={(el) => {
            if (el) labelElements.set(l.key, el);
            else labelElements.delete(l.key);
          }}
          style={{ visibility: "hidden", position: "absolute", left: 0, top: 0, zIndex: l.accent ? 2 : 1 }}
          className="flex flex-col items-center"
        >
          <div
            className={`whitespace-nowrap rounded-[5px] border px-1.5 py-[3px] leading-tight backdrop-blur-md ${
              l.accent ? "border-sky-300/45 bg-[#07131fcc] text-white shadow-[0_0_16px_-4px_rgb(56_189_248/0.6)]" : "border-white/[0.08] bg-[#07090ebf] text-slate-200"
            }`}
          >
            <div className="max-w-[200px] truncate text-[11px] font-medium">{l.title}</div>
            {l.sub && <div className="font-mono text-[9.5px] tabular-nums text-slate-400">{l.sub}</div>}
          </div>
          <div className={`h-2.5 w-px ${l.accent ? "bg-sky-300/60" : "bg-white/20"}`} />
        </div>
      ))}
    </div>
  );
}

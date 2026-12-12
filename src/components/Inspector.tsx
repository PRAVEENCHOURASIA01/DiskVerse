import { ExternalLink, FolderOpen, Orbit as OrbitIcon, Trash2, X } from "lucide-react";
import { useMemo } from "react";
import { api } from "../lib/api";
import { CATEGORY_LABELS, layoutPlanets, orbitalPeriod } from "../lib/cosmos";
import { formatAge, formatBytes, formatCount, formatDate, joinPath } from "../lib/format";
import { useStore } from "../lib/store";

function Readout({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="min-w-0">
      <div className="micro text-[9px] text-slate-500">{label}</div>
      <div className={`num truncate text-[12px] ${accent ? "text-sky-200" : "text-slate-100"}`}>{value}</div>
    </div>
  );
}

/** Floating telemetry card for the selected planet (folder) or asteroid (file). */
export default function Inspector() {
  const view = useStore((s) => s.view)!;
  const selectedId = useStore((s) => s.selectedId);
  const selectedFile = useStore((s) => s.selectedFile);
  const { setSelected, setSelectedFile, requestWarp, set, toast } = useStore.getState();
  const layout = useMemo(() => layoutPlanets(view.children), [view.children]);

  const dir = selectedId !== null ? view.children.find((c) => c.id === selectedId) : undefined;
  const file = !dir && selectedFile ? view.top_files.find((f) => f.name === selectedFile) : undefined;
  if (!dir && !file) return null;

  const total = Math.max(1, view.physical_bytes);
  const name = dir?.name ?? file!.name;
  const path = joinPath(view.path, name);
  const physical = dir?.physical_bytes ?? file!.physical_bytes;
  const logical = dir?.logical_bytes ?? file!.logical_bytes;
  const share = (physical / total) * 100;
  const modified = dir?.last_modified ?? file!.last_modified;
  const category = dir?.dominant_category ?? file!.category;
  const planet = dir ? layout.planets.find((p) => p.child.id === dir.id) : undefined;
  const close = () => (dir ? setSelected(null) : setSelectedFile(null));

  return (
    <div className="glass reticle rise-in pointer-events-auto absolute left-3 top-[60px] z-20 w-[290px] p-3" key={name}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="micro flex items-center gap-1.5 text-sky-300/80">
            <span className="live-dot text-sky-300" style={{ background: "currentColor" }} />
            {dir ? "Planet · folder" : "Asteroid · file"}
          </div>
          <div className="mt-1 truncate text-[14px] font-semibold text-white" title={name}>{name}</div>
          <div className="num truncate text-[10px] text-slate-500" title={path}>{path}</div>
        </div>
        <button className="btn-icon -mr-1 -mt-1 shrink-0" onClick={close} aria-label="Close inspector">
          <X size={13} />
        </button>
      </div>

      <div className="mt-3 flex items-end justify-between">
        <div>
          <div className="micro text-[9px] text-slate-500">Physical on disk</div>
          <div className="num text-[22px] leading-none text-white">{formatBytes(physical, 2)}</div>
        </div>
        <div className="text-right">
          <div className="micro text-[9px] text-slate-500">Share</div>
          <div className="num text-[15px] leading-none text-sky-200">{share < 1 ? share.toFixed(2) : share.toFixed(1)}%</div>
        </div>
      </div>
      <div className="capacity mt-2">
        <span style={{ width: `${Math.max(share, 0.5)}%`, background: "linear-gradient(90deg,#38bdf8,#7dd3fc)", boxShadow: "0 0 10px #38bdf8" }} />
      </div>

      <div className="mt-3 grid grid-cols-3 gap-x-3 gap-y-2.5">
        <Readout label="Logical" value={formatBytes(logical)} />
        {dir ? (
          <>
            <Readout label="Files" value={formatCount(dir.file_count)} />
            <Readout label="Folders" value={formatCount(dir.dir_count)} />
          </>
        ) : (
          <>
            <Readout label="Saved" value={logical > physical ? formatBytes(logical - physical) : "—"} />
            <Readout label="Kind" value={CATEGORY_LABELS[category].split(" ")[0]} />
          </>
        )}
        <Readout label="Modified" value={formatAge(modified)} />
        <Readout label="Date" value={formatDate(modified)} />
        {dir && <Readout label="Biome" value={CATEGORY_LABELS[category].split(" ")[0]} />}
      </div>

      {planet && (
        <>
          <div className="hairline-x my-3" />
          <div className="micro mb-1.5 flex items-center gap-1 text-[9px] text-slate-500">
            <OrbitIcon size={10} /> Orbital elements
          </div>
          <div className="grid grid-cols-4 gap-x-2">
            <Readout label="a" value={planet.orbit.a.toFixed(1)} accent />
            <Readout label="e" value={planet.orbit.e.toFixed(3)} accent />
            <Readout label="i" value={`${((planet.orbit.inc * 180) / Math.PI).toFixed(1)}°`} accent />
            <Readout label="T" value={`${orbitalPeriod(planet.orbit).toFixed(0)}s`} accent />
          </div>
        </>
      )}

      <div className="hairline-x my-3" />
      <div className="flex items-center gap-1">
        {dir && (dir.child_count > 0 || dir.file_count > 0) && (
          <button className="btn-primary h-7 flex-1 justify-center text-[11px]" onClick={() => requestWarp({ toId: dir.id, from: null })}>
            Warp in
          </button>
        )}
        <button className="btn-outline" onClick={() => api.openPath(path).catch((e) => toast("error", String(e)))} title="Open">
          <ExternalLink size={12} /> Open
        </button>
        <button className="btn-outline" onClick={() => api.revealPath(path).catch((e) => toast("error", String(e)))} title="Reveal in file manager">
          <FolderOpen size={12} />
        </button>
        <button
          className="btn-outline hover:!border-rose-400/50 hover:!text-rose-200"
          onClick={() => set({ trashRequest: { name, path, bytes: physical } })}
          title="Move to Trash"
          aria-label="Move to Trash"
        >
          <Trash2 size={12} />
        </button>
      </div>
    </div>
  );
}

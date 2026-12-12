import { X } from "lucide-react";
import { formatBytes, formatCount } from "../lib/format";
import { useStore } from "../lib/store";

export default function ScanProgressBar() {
  const p = useStore((s) => s.progress);
  return (
    <div className="glass absolute left-1/2 top-[60px] z-30 flex h-8 -translate-x-1/2 items-center gap-3 px-3 text-[11px] text-slate-300">
      <span className="live-dot bg-sky-300 text-sky-300" />
      <span className="micro text-sky-300/90">Scanning</span>
      <span className="num">{formatCount(p?.files_scanned ?? 0)} files · {formatBytes(p?.bytes_scanned ?? 0)}</span>
      {(p?.unreadable_dirs ?? 0) > 0 && <span className="num text-amber-300">{p!.unreadable_dirs} unreadable</span>}
      <button className="btn-icon h-6 w-6" aria-label="Cancel scan" onClick={() => useStore.getState().cancelScan()}>
        <X size={12} />
      </button>
    </div>
  );
}

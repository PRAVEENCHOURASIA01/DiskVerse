import { ArrowRight, FolderSearch, HardDrive, Home, Usb, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { formatBytes, formatCount } from "../lib/format";
import { useStore } from "../lib/store";
import type { DriveInfo } from "../lib/types";
import PrivacyBadge from "./PrivacyBadge";
import { Logo } from "./TopHud";

/** Pure-CSS deep-space backdrop (no WebGL before a scan exists). */
function Backdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <div className="absolute inset-0 bg-[#04060c]" />
      <div
        className="absolute -inset-[20%] opacity-90"
        style={{
          background:
            "radial-gradient(ellipse 60% 14% at 50% 52%, rgba(42,28,20,0.9), transparent 70%)," +
            "radial-gradient(ellipse 80% 26% at 45% 50%, rgba(11,19,43,0.95), transparent 72%)," +
            "radial-gradient(ellipse 40% 30% at 72% 40%, rgba(16,42,58,0.55), transparent 70%)," +
            "radial-gradient(ellipse 30% 20% at 22% 62%, rgba(16,42,58,0.4), transparent 70%)",
          transform: "rotate(-14deg)",
        }}
      />
      <div
        className="absolute inset-0 opacity-70"
        style={{
          backgroundImage:
            "radial-gradient(1px 1px at 12% 22%, #cad7ff, transparent)," +
            "radial-gradient(1px 1px at 72% 14%, #fff4ea, transparent)," +
            "radial-gradient(1.5px 1.5px at 33% 78%, #ffd2a1, transparent)," +
            "radial-gradient(1px 1px at 86% 66%, #cad7ff, transparent)," +
            "radial-gradient(1px 1px at 56% 34%, #fff4ea, transparent)," +
            "radial-gradient(1px 1px at 8% 84%, #fff4ea, transparent)," +
            "radial-gradient(1.5px 1.5px at 92% 30%, #fff4ea, transparent)," +
            "radial-gradient(1px 1px at 44% 8%, #ffd2a1, transparent)",
          backgroundSize: "420px 420px",
        }}
      />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_40%,#02030a_100%)]" />
    </div>
  );
}

export default function ScanScreen() {
  const phase = useStore((s) => s.phase);
  const progress = useStore((s) => s.progress);
  const platform = useStore((s) => s.platform);
  const scanError = useStore((s) => s.scanError);
  const { startScan, cancelScan } = useStore.getState();
  const [drives, setDrives] = useState<DriveInfo[]>([]);
  const [custom, setCustom] = useState("");

  useEffect(() => {
    api.listDrives().then(setDrives).catch(() => setDrives([]));
  }, []);

  const scanning = phase === "scanning";

  return (
    <div className="relative flex h-full items-center justify-center p-6">
      <Backdrop />
      <div className="absolute right-4 top-4 z-10">
        <div className="glass flex h-10 items-center px-1.5">
          <PrivacyBadge />
        </div>
      </div>
      <div className="relative z-10 w-full max-w-[520px]">
        <div className="mb-7 flex flex-col items-center text-center">
          <div className={scanning ? "animate-spin [animation-duration:6s]" : ""}>
            <Logo size={46} />
          </div>
          <div className="mt-4 text-[11px] font-semibold uppercase tracking-[0.34em] text-slate-300">DiskVerse</div>
          <p className="mt-2 text-[13px] text-slate-400">Your storage as a living solar system. Offline. Metadata only.</p>
        </div>

        {scanning ? (
          <div className="glass reticle p-5">
            <div className="mb-3 flex items-center justify-between">
              <span className="micro flex items-center gap-2 text-sky-300/90">
                <span className="live-dot bg-sky-300 text-sky-300" /> Mapping the cosmos…
              </span>
              <button className="btn-outline" onClick={() => cancelScan()}>
                <X size={12} /> Cancel
              </button>
            </div>
            <div className="relative mb-4 h-[3px] overflow-hidden rounded-full bg-white/[0.05]">
              <div className="scan-sweep absolute inset-y-0 w-1/3 rounded-full bg-gradient-to-r from-transparent via-sky-300 to-transparent" />
            </div>
            <div className="grid grid-cols-4 gap-px overflow-hidden rounded-lg border border-white/[0.06] bg-white/[0.06]">
              <Stat label="Files" value={formatCount(progress?.files_scanned ?? 0)} />
              <Stat label="Folders" value={formatCount(progress?.dirs_scanned ?? 0)} />
              <Stat label="On disk" value={formatBytes(progress?.bytes_scanned ?? 0)} />
              <Stat label="Unreadable" value={formatCount(progress?.unreadable_dirs ?? 0)} warn={(progress?.unreadable_dirs ?? 0) > 0} />
            </div>
            <p className="num mt-4 truncate text-[10px] text-slate-500" title={progress?.current_path}>
              {progress?.current_path || "Starting…"}
            </p>
          </div>
        ) : (
          <div className="glass space-y-4 p-4">
            {platform?.home_dir && (
              <button className="btn-primary h-10 w-full justify-center text-[13px]" onClick={() => startScan(platform.home_dir!)}>
                <Home size={15} /> Scan my Home folder
              </button>
            )}
            {drives.length > 0 && (
              <div>
                <div className="micro mb-2">Drives</div>
                <div className="space-y-1.5">
                  {drives.map((d) => {
                    const used = d.total_bytes - d.available_bytes;
                    return (
                      <button
                        key={d.mount_point}
                        onClick={() => startScan(d.mount_point)}
                        className="group flex w-full items-center gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2.5 text-left transition hover:border-sky-300/35 hover:bg-sky-300/[0.04]"
                      >
                        {d.removable ? <Usb size={15} className="text-slate-500" /> : <HardDrive size={15} className="text-slate-500" />}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-3">
                            <span className="truncate text-[12px] font-medium text-slate-100">{d.name || d.mount_point}</span>
                            <span className="num text-[11px] text-slate-400">
                              {formatBytes(used)} <span className="text-slate-600">/</span> {formatBytes(d.total_bytes)}
                            </span>
                          </div>
                          <div className="capacity mt-1.5">
                            <span style={{ width: `${(used / Math.max(1, d.total_bytes)) * 100}%`, background: "linear-gradient(90deg,#38bdf8,#7dd3fc)", boxShadow: "0 0 8px #38bdf8" }} />
                          </div>
                          <div className="num mt-1 text-[10px] text-slate-500">{d.mount_point} · {d.file_system}</div>
                        </div>
                        <ArrowRight size={13} className="text-slate-600 transition group-hover:translate-x-0.5 group-hover:text-sky-300" />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (custom.trim()) startScan(custom.trim());
              }}
            >
              <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="/path/to/folder" className="field min-w-0 flex-1" />
              <button className="btn-outline h-8" type="submit">
                <FolderSearch size={13} /> Scan folder
              </button>
            </form>
            {scanError && <p className="text-[11px] text-rose-400">{scanError}</p>}
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="bg-[#07090e] px-2 py-2.5 text-center">
      <div className={`num text-[14px] ${warn ? "text-amber-300" : "text-white"}`}>{value}</div>
      <div className="micro mt-0.5 text-[9px] text-slate-500">{label}</div>
    </div>
  );
}

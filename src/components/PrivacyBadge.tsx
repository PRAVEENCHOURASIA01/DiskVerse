import { ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "../lib/api";
import { useStore } from "../lib/store";

function Tip({ children }: { children: React.ReactNode }) {
  return (
    <div className="glass glass-strong pointer-events-none absolute right-0 top-9 z-50 w-72 p-3 text-[11px] leading-relaxed text-slate-300 opacity-0 transition duration-150 group-hover:opacity-100">
      {children}
    </div>
  );
}

export default function PrivacyBadge() {
  const access = useStore((s) => s.access);
  const toast = useStore((s) => s.toast);
  if (!access) return null;

  if (access.status === "granted") {
    return (
      <div className="group relative">
        <div className="flex h-7 items-center gap-1.5 rounded-md border border-emerald-300/20 bg-emerald-400/[0.06] px-2 text-emerald-200">
          <ShieldCheck size={12} />
          <span className="micro hidden text-emerald-200/80 xl:inline">{access.platform === "macos" ? "Full disk" : "Read access"}</span>
          <span className="text-[10px] text-emerald-300/70">· metadata only</span>
        </div>
        <Tip>
          DiskVerse runs <b className="text-white">100% offline</b>. It reads only file <b className="text-white">names, sizes and timestamps</b>, never file contents, and sends nothing anywhere.
        </Tip>
      </div>
    );
  }

  const isMac = access.platform === "macos";
  return (
    <div className="group relative flex h-7 items-center gap-1.5 rounded-md border border-amber-300/25 bg-amber-400/[0.06] pl-2 pr-0.5 text-amber-200">
      <ShieldAlert size={12} />
      <span className="micro text-amber-200/80">Limited</span>
      {isMac && (
        <button
          className="ml-0.5 h-6 rounded border border-amber-300/40 bg-amber-300/15 px-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-amber-100 transition hover:bg-amber-300/25"
          onClick={() => api.openFullDiskAccessSettings().catch((e) => toast("error", String(e)))}
        >
          Grant Access
        </button>
      )}
      <Tip>
        {isMac
          ? "Without Full Disk Access, macOS hides protected folders (Mail, Safari, some Library data). Their sizes are counted as unreadable. Grant access in System Settings → Privacy & Security → Full Disk Access, then restart DiskVerse."
          : "Some folders could not be read with your current permissions; they are reported as unreadable."}{" "}
        DiskVerse only ever reads metadata, never file contents.
      </Tip>
    </div>
  );
}

import { Check, Copy, Gauge, Sparkles, Terminal } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useStore } from "../lib/store";
import type { DevApiStatus } from "../lib/types";
import { Modal } from "./Modal";

export default function DevSettings() {
  const open = useStore((s) => s.settingsOpen);
  const quality = useStore((s) => s.quality);
  const { set, setQuality, toast } = useStore.getState();
  const [status, setStatus] = useState<DevApiStatus | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    if (open) api.devApiStatus().then(setStatus).catch(() => setStatus(null));
    else setRevealed(false);
  }, [open]);

  const toggle = async () => {
    try {
      setStatus(await api.setDevApi(!status?.running));
    } catch (e) {
      toast("error", String(e));
    }
  };

  const copy = async (label: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 1500);
  };

  const curl = status ? `curl -H "Authorization: Bearer ${status.token}" ${status.base_url}/api/health` : "";

  return (
    <Modal open={open} onClose={() => set({ settingsOpen: false })} title="Settings" width="max-w-xl">
      <div className="space-y-5 p-4 text-xs">
        <section>
          <h4 className="micro mb-2 text-slate-200">Graphics quality</h4>
          <div className="grid grid-cols-2 gap-2">
            {(["high", "performance"] as const).map((q) => (
              <button
                key={q}
                onClick={() => setQuality(q)}
                className={`rounded-lg border p-3 text-left transition ${quality === q ? "border-sky-300/50 bg-sky-400/[0.08] shadow-[0_0_18px_-6px_rgb(56_189_248/0.6)]" : "border-white/[0.08] hover:bg-white/[0.04]"}`}
              >
                <div className="flex items-center gap-1.5 font-medium">
                  {q === "high" ? <Sparkles size={13} /> : <Gauge size={13} />} {q === "high" ? "High" : "Performance"}
                </div>
                <div className="mt-1 text-[11px] text-slate-400">{q === "high" ? "Full-detail shaders, bloom, ACES filmic tone mapping" : "Lighter shaders, no post-processing (default on Linux)"}</div>
              </button>
            ))}
          </div>
        </section>

        <section className="border-t border-white/[0.06] pt-4">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="micro flex items-center gap-1.5 text-slate-200"><Terminal size={12} /> Local Dev REST API</h4>
              <p className="mt-0.5 text-[11px] text-slate-500">Read-only. Binds 127.0.0.1:7420 only; requires a bearer token; rejects browser (Origin) requests.</p>
            </div>
            <button
              role="switch"
              aria-checked={status?.running ?? false}
              onClick={toggle}
              className={`relative h-5 w-9 shrink-0 rounded-full border transition ${status?.running ? "border-emerald-300/50 bg-emerald-400/30 shadow-[0_0_14px_-3px_rgb(52_211_153/0.7)]" : "border-white/10 bg-white/[0.06]"}`}
            >
              <span className={`absolute top-[1px] h-4 w-4 rounded-full bg-white transition-all ${status?.running ? "left-[17px]" : "left-[1px] opacity-70"}`} />
            </button>
          </div>
          {status?.error && <p className="mt-2 text-rose-400">{status.error}</p>}
          {status?.running && (
            <div className="mt-3 space-y-2">
              <Field label="Base URL" value={status.base_url} onCopy={() => copy("url", status.base_url)} copied={copied === "url"} />
              <Field
                label="Bearer token (this session only)"
                value={revealed ? status.token : "•".repeat(32)}
                onCopy={() => copy("token", status.token)}
                copied={copied === "token"}
                extra={<button className="btn h-6 px-1.5 text-[10px]" onClick={() => setRevealed((r) => !r)}>{revealed ? "Hide" : "Show"}</button>}
              />
              <Field label="Try it" value={revealed ? curl : curl.replace(status.token, "<token>")} onCopy={() => copy("curl", curl)} copied={copied === "curl"} />
              <p className="text-[11px] text-slate-500">Import <code>postman/DiskVerse.postman_collection.json</code> and set <code>bearerToken</code>. Endpoints: /api/health, /api/drives, /api/node/:id, /api/search?q=, /api/cleanup.</p>
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}

function Field({ label, value, onCopy, copied, extra }: { label: string; value: string; onCopy: () => void; copied: boolean; extra?: React.ReactNode }) {
  return (
    <div>
      <div className="micro mb-1 text-[9px] text-slate-500">{label}</div>
      <div className="flex items-center gap-1 rounded-md border border-white/[0.08] bg-black/40 py-1 pl-2 pr-1">
        <code className="num min-w-0 flex-1 select-text truncate text-[11px] text-slate-200">{value}</code>
        {extra}
        <button className="btn-icon h-6 w-6" onClick={onCopy} aria-label={`Copy ${label}`}>
          {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
        </button>
      </div>
    </div>
  );
}

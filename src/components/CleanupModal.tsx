import { Container, Loader2, Sparkles } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../lib/api";
import { formatAge, formatBytes } from "../lib/format";
import { useStore } from "../lib/store";
import type { CleanupCandidate, CleanupKind, DockerUsage } from "../lib/types";
import { ConfirmDialog, Modal } from "./Modal";

const KIND_LABEL: Record<CleanupKind, string> = {
  node_modules: "node_modules",
  rust_target: "Rust target",
  python_venv: "Python venv",
  py_cache: "__pycache__",
  gradle: "Gradle cache",
  xcode_derived_data: "Xcode DerivedData",
  stale_downloads: "Stale Downloads",
  build_output: "build / dist",
};

export default function CleanupModal() {
  const open = useStore((s) => s.cleanupOpen);
  const { set, refresh, toast } = useStore.getState();
  const [items, setItems] = useState<CleanupCandidate[] | null>(null);
  const [docker, setDocker] = useState<DockerUsage | null>(null);
  // Zero items preselected, always.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<"trash" | "docker" | null>(null);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);

  const load = () => {
    setItems(null);
    setDocker(null);
    setSelected(new Set());
    setLog([]);
    api.getCleanupCandidates().then(setItems).catch((e) => {
      setItems([]);
      toast("error", String(e));
    });
    api.getDockerDiskUsage().then(setDocker).catch(() => setDocker({ available: false, items: [], total_reclaimable_bytes: 0, error: "unavailable" }));
  };

  useEffect(() => {
    if (open) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const selectedBytes = useMemo(
    () => (items ?? []).filter((i) => selected.has(i.path)).reduce((s, i) => s + i.physical_bytes, 0),
    [items, selected],
  );

  const toggle = (p: string) =>
    setSelected((s) => {
      const n = new Set(s);
      if (n.has(p)) n.delete(p);
      else n.add(p);
      return n;
    });

  const runTrash = async () => {
    setBusy(true);
    const out: string[] = [];
    let freed = 0;
    for (const item of (items ?? []).filter((i) => selected.has(i.path))) {
      try {
        const r = await api.trashPath(item.path);
        freed += r.freed_physical_bytes;
        out.push(`✓ ${item.path}`);
      } catch (e) {
        out.push(`✗ ${item.path}: ${e}`);
      }
    }
    setLog(out);
    setBusy(false);
    setConfirm(null);
    toast(freed > 0 ? "success" : "error", `Moved to Trash · freed ${formatBytes(freed)}`);
    await refresh();
    api.getCleanupCandidates().then(setItems).catch(() => {});
    setSelected(new Set());
  };

  const runPrune = async () => {
    setBusy(true);
    try {
      const msg = await api.dockerPrune();
      setLog([msg.trim() || "Docker prune finished."]);
      toast("success", "Docker prune finished");
      setDocker(await api.getDockerDiskUsage());
    } catch (e) {
      toast("error", String(e));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };

  const chosen = (items ?? []).filter((i) => selected.has(i.path));

  return (
    <>
      <Modal open={open} onClose={() => set({ cleanupOpen: false })} title={<span className="flex items-center gap-2"><Sparkles size={14} className="text-amber-300" /> Smart Cleanup</span>} width="max-w-3xl">
        <div className="space-y-5 p-4">
          <section>
            <div className="mb-2 flex items-end justify-between">
              <div>
                <h4 className="micro text-slate-200">Developer caches & build output</h4>
                <p className="mt-1 text-[11px] text-slate-500">Each item is verified by a project marker. Nothing is preselected; items go to the OS Trash.</p>
              </div>
              {items && items.length > 0 && (
                <button className="btn-outline" onClick={() => setSelected(selected.size ? new Set() : new Set(items.map((i) => i.path)))}>
                  {selected.size ? "Clear selection" : "Select all"}
                </button>
              )}
            </div>
            {!items ? (
              <div className="flex items-center gap-2 py-6 text-xs text-slate-400"><Loader2 size={14} className="animate-spin" /> Looking for safe-to-remove folders…</div>
            ) : items.length === 0 ? (
              <div className="rounded-lg bg-white/[0.03] py-6 text-center text-xs text-slate-500">No marker-verified cleanup candidates in this scan.</div>
            ) : (
              <div className="divide-y divide-white/[0.05] overflow-hidden rounded-lg border border-white/[0.07]">
                {items.map((i) => (
                  <label key={i.path} className="flex cursor-pointer items-start gap-3 px-3 py-2 transition hover:bg-white/[0.03] has-[:checked]:bg-sky-400/[0.06]">
                    <input type="checkbox" className="mt-0.5 accent-sky-400" checked={selected.has(i.path)} onChange={() => toggle(i.path)} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="micro shrink-0 rounded border border-white/[0.08] px-1.5 py-0.5 text-[9px] text-slate-300">{KIND_LABEL[i.kind]}</span>
                        <span className="num truncate text-[11px] text-slate-200" title={i.path}>{i.path}</span>
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-500">{i.reason} · modified {formatAge(i.last_modified)}</div>
                    </div>
                    <span className="num shrink-0 text-[12px] text-slate-100">{formatBytes(i.physical_bytes)}</span>
                  </label>
                ))}
              </div>
            )}
            <div className="mt-3 flex items-center justify-end gap-3">
              <span className="num text-[11px] text-slate-400">{selected.size} selected · {formatBytes(selectedBytes)}</span>
              <button className="btn-danger" disabled={selected.size === 0 || busy} onClick={() => setConfirm("trash")}>
                Move {selected.size || ""} to Trash
              </button>
            </div>
          </section>

          <section className="border-t border-white/[0.06] pt-4">
            <h4 className="micro flex items-center gap-1.5 text-slate-200"><Container size={13} className="text-sky-300" /> Docker</h4>
            {!docker ? (
              <div className="flex items-center gap-2 py-3 text-xs text-slate-400"><Loader2 size={14} className="animate-spin" /> Asking Docker…</div>
            ) : !docker.available ? (
              <p className="py-2 text-[11px] text-slate-500">Docker not detected ({docker.error ?? "CLI or daemon unavailable"}).</p>
            ) : (
              <>
                <table className="mt-2 w-full text-left text-[12px]">
                  <thead className="micro text-[9px] text-slate-500">
                    <tr><th className="py-1">Type</th><th>Total</th><th>Active</th><th>Size</th><th className="text-right">Reclaimable</th></tr>
                  </thead>
                  <tbody>
                    {docker.items.map((d) => (
                      <tr key={d.kind} className="num border-t border-white/[0.05]">
                        <td className="py-1.5">{d.kind}</td>
                        <td>{d.total_count}</td>
                        <td>{d.active}</td>
                        <td className="font-mono">{formatBytes(d.size_bytes)}</td>
                        <td className="text-right font-mono text-amber-200">
                          {formatBytes(d.reclaimable_bytes)}
                          {d.reclaimable_percent !== null && <span className="text-slate-500"> ({d.reclaimable_percent}%)</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="mt-3 flex items-center justify-between">
                  <span className="text-[11px] text-slate-500">DiskVerse never prunes automatically. Volumes are never touched.</span>
                  <button className="btn-outline" disabled={busy || docker.total_reclaimable_bytes === 0} onClick={() => setConfirm("docker")}>
                    Prune Docker ({formatBytes(docker.total_reclaimable_bytes)})…
                  </button>
                </div>
              </>
            )}
          </section>

          {log.length > 0 && (
            <pre className="num scroll-thin max-h-32 overflow-auto rounded-lg border border-white/[0.06] bg-black/40 p-2 text-[10px] text-slate-400">{log.join("\n")}</pre>
          )}
        </div>
      </Modal>
      <ConfirmDialog
        open={confirm === "trash"}
        title={`Move ${chosen.length} item${chosen.length === 1 ? "" : "s"} to Trash?`}
        body={
          <>
            About <b className="text-white">{formatBytes(selectedBytes)}</b> will move to your OS Trash / Recycle Bin, where you can restore it.
            <ul className="num scroll-thin mt-2 max-h-32 overflow-auto text-[10px] text-slate-400">
              {chosen.map((c) => <li key={c.path} className="truncate">{c.path}</li>)}
            </ul>
          </>
        }
        confirmLabel="Move to Trash"
        danger
        busy={busy}
        onConfirm={runTrash}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === "docker"}
        title="Run docker system prune?"
        body={
          <>
            This runs <code className="rounded bg-black/40 px-1">docker system prune -f</code>, which permanently removes stopped containers, unused networks, dangling images and build cache (about{" "}
            <b className="text-white">{formatBytes(docker?.total_reclaimable_bytes ?? 0)}</b> reclaimable). Volumes are kept. This cannot be undone from the Trash.
          </>
        }
        confirmLabel="Prune Docker"
        danger
        busy={busy}
        onConfirm={runPrune}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}

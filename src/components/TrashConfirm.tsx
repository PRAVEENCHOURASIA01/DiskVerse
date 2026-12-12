import { useState } from "react";
import { api } from "../lib/api";
import { formatBytes } from "../lib/format";
import { useStore } from "../lib/store";
import { ConfirmDialog } from "./Modal";

/** Single confirmation flow for every "Move to Trash" trigger (drawer rows, inspector). */
export default function TrashConfirm() {
  const req = useStore((s) => s.trashRequest);
  const { set, refresh, toast } = useStore.getState();
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (!req) return;
    setBusy(true);
    try {
      const out = await api.trashPath(req.path);
      toast("success", `Moved "${req.name}" to Trash · freed ${formatBytes(out.freed_physical_bytes)}`);
      set({ selectedId: null, selectedFile: null });
      await refresh();
    } catch (e) {
      toast("error", String(e));
    } finally {
      setBusy(false);
      set({ trashRequest: null });
    }
  };

  return (
    <ConfirmDialog
      open={req !== null}
      title={`Move "${req?.name}" to Trash?`}
      body={
        <>
          <span className="num block truncate text-[11px] text-slate-400" title={req?.path}>{req?.path}</span>
          <span className="mt-2 block">
            This frees about <b className="num text-white">{formatBytes(req?.bytes ?? 0)}</b>. It goes to your OS Trash / Recycle Bin, so you can restore it.
          </span>
        </>
      }
      confirmLabel="Move to Trash"
      danger
      busy={busy}
      onConfirm={run}
      onCancel={() => set({ trashRequest: null })}
    />
  );
}

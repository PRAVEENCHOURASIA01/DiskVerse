import type { ReactNode } from "react";
import { X } from "lucide-react";

export function Modal({ open, onClose, title, children, width = "max-w-2xl" }: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  width?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02030699] p-6 backdrop-blur-[3px]" onMouseDown={onClose}>
      <div className={`glass glass-strong rise-in flex max-h-[85vh] w-full ${width} flex-col`} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="flex items-center justify-between px-4 py-3">
          <div className="text-[13px] font-semibold text-white">{title}</div>
          <button className="btn-icon" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>
        <div className="hairline-x" />
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title, body, confirmLabel, danger, busy, onConfirm, onCancel }: {
  open: boolean;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#020306b3] p-6 backdrop-blur-[3px]" onMouseDown={onCancel}>
      <div className="glass glass-strong reticle rise-in w-full max-w-md p-5" onMouseDown={(e) => e.stopPropagation()} role="alertdialog" aria-modal>
        <div className={`micro mb-1 ${danger ? "text-rose-300/80" : "text-sky-300/80"}`}>{danger ? "Confirm action" : "Confirm"}</div>
        <h3 className="mb-2 text-[14px] font-semibold text-white">{title}</h3>
        <div className="mb-5 text-[12px] leading-relaxed text-slate-300">{body}</div>
        <div className="flex justify-end gap-2">
          <button className="btn-outline h-8 px-3" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className={danger ? "btn-danger" : "btn-primary"} onClick={onConfirm} disabled={busy} autoFocus>
            {busy ? "Working…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

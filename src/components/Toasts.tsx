import { useStore } from "../lib/store";

export default function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[100] flex -translate-x-1/2 flex-col items-center gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`glass rise-in pointer-events-auto max-w-lg px-3 py-2 text-[12px] ${
            t.kind === "error"
              ? "!border-rose-400/35 text-rose-200"
              : t.kind === "success"
                ? "!border-emerald-400/30 text-emerald-200"
                : "text-slate-200"
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

import { File, Folder, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { formatBytes } from "../lib/format";
import { useStore } from "../lib/store";
import type { SearchHit } from "../lib/types";

export default function SearchPalette() {
  const open = useStore((s) => s.searchOpen);
  const { set, requestWarp } = useStore.getState();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setQ("");
      setHits([]);
      setIdx(0);
    }
  }, [open]);

  useEffect(() => {
    if (!q.trim()) {
      setHits([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api.searchNodes(q).then((h) => {
        if (live) {
          setHits(h);
          setIdx(0);
        }
      }).catch(() => live && setHits([]));
    }, 120);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  useEffect(() => {
    list.current?.querySelector(`[data-i="${idx}"]`)?.scrollIntoView({ block: "nearest" });
  }, [idx]);

  if (!open) return null;

  const choose = (h: SearchHit) => {
    set({ searchOpen: false });
    requestWarp({ toId: h.node_id, from: null, file: h.kind === "file" ? h.name : undefined });
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-[#02030699] pt-[12vh] backdrop-blur-[3px]" onMouseDown={() => set({ searchOpen: false })}>
      <div className="glass glass-strong reticle rise-in h-fit w-full max-w-xl overflow-hidden" onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 border-b border-white/[0.06] px-3">
          <Search size={16} className="text-slate-400" />
          <input
            ref={input}
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setIdx((i) => Math.min(hits.length - 1, i + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setIdx((i) => Math.max(0, i - 1));
              } else if (e.key === "Enter" && hits[idx]) choose(hits[idx]);
              else if (e.key === "Escape") set({ searchOpen: false });
            }}
            placeholder="Search folders & major files (>1 MB)"
            aria-label="Search folders & major files (>1 MB)"
            className="h-12 flex-1 bg-transparent text-[14px] text-white outline-none placeholder:text-slate-500"
          />
          <kbd>esc</kbd>
        </div>
        <div ref={list} className="scroll-thin max-h-[50vh] overflow-y-auto py-1">
          {hits.map((h, i) => (
            <button
              key={`${h.kind}${h.node_id}:${h.path}`}
              data-i={i}
              onMouseEnter={() => setIdx(i)}
              onClick={() => choose(h)}
              className={`relative flex w-full items-center gap-2.5 px-3 py-1.5 text-left ${i === idx ? "bg-sky-400/[0.08]" : ""}`}
            >
              {h.kind === "dir" ? <Folder size={14} className="shrink-0 text-sky-300" /> : <File size={14} className="shrink-0 text-amber-200" />}
              <div className="min-w-0 flex-1">
                {i === idx && <span className="absolute inset-y-1 left-0 w-[2px] rounded-full bg-sky-300" />}
                <div className="truncate text-[12px] font-medium text-slate-100">{h.name}</div>
                <div className="num truncate text-[10px] text-slate-500">{h.path}</div>
              </div>
              <span className="num shrink-0 text-[11px] text-slate-300">{formatBytes(h.physical_bytes)}</span>
            </button>
          ))}
          {q.trim() && hits.length === 0 && <div className="px-3 py-6 text-center text-xs text-slate-500">No folders or files over 1 MB match.</div>}
          {!q.trim() && (
            <div className="px-3 py-4 text-center text-[11px] text-slate-500">
              Searches every scanned folder name plus each folder's top 20 files over 1 MB. Enter warps there.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

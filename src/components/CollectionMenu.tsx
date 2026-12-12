import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, FolderPlus, Plus } from "lucide-react";
import type { GameCollection } from "../types";
import { useI18n } from "../lib/i18n";

export function newCollectionId(): string {
  return `col_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Folder button on a game: tick the collections it belongs to, or create one. */
export function CollectionMenu({
  gameId,
  collections,
  onChange,
  className = "",
}: {
  gameId: string;
  collections: GameCollection[];
  onChange: (next: GameCollection[]) => void;
  className?: string;
}) {
  const { pick } = useI18n();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // The popover is portaled to <body>: cards clip their content (overflow-hidden).
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const width = 224;
      const left = Math.max(8, Math.min(r.right - width, window.innerWidth - width - 8));
      const top = r.bottom + 6 + 260 > window.innerHeight ? Math.max(8, r.top - 6 - 260) : r.bottom + 6;
      setPos({ top, left });
    };
    place();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !popRef.current?.contains(t)) setOpen(false);
    };
    const close = () => setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("resize", close);
    window.addEventListener("wheel", close, { passive: true });
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("wheel", close);
    };
  }, [open]);

  const inCount = collections.filter((c) => c.game_ids.includes(gameId)).length;

  const toggle = (id: string) =>
    onChange(
      collections.map((c) =>
        c.id !== id
          ? c
          : {
              ...c,
              game_ids: c.game_ids.includes(gameId)
                ? c.game_ids.filter((g) => g !== gameId)
                : [...c.game_ids, gameId],
            }
      )
    );

  const create = () => {
    const name = draft.trim();
    if (!name) return;
    onChange([...collections, { id: newCollectionId(), name, game_ids: [gameId] }]);
    setDraft("");
  };

  return (
    // An `absolute` class from the caller also anchors the popover; otherwise be `relative`.
    <div ref={ref} className={className.includes("absolute") ? className : `relative ${className}`} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        data-pad-skip
        tabIndex={-1}
        onClick={() => setOpen((o) => !o)}
        title={pick("Collections", "Collections", "Colecciones", "Sammlungen", "Kolekcje")}
        className={`w-7 h-7 rounded-full flex items-center justify-center transition ${
          inCount > 0 || open ? "bg-black/60 text-white" : "bg-black/50 text-white/75 hover:text-white"
        }`}
      >
        <FolderPlus className="w-3.5 h-3.5" />
      </button>
      {open && pos && createPortal(
        <div
          ref={popRef}
          onClick={(e) => e.stopPropagation()}
          style={{ top: pos.top, left: pos.left }}
          className="fixed z-[200] w-56 rounded-xl bg-zinc-900 border border-white/10 shadow-2xl p-1.5 text-left"
        >
          {collections.length === 0 && (
            <p className="px-2.5 py-2 text-[11px] text-white/45">
              {pick("Aucune collection pour l'instant", "No collections yet", "Aún no hay colecciones", "Noch keine Sammlungen", "Brak kolekcji")}
            </p>
          )}
          <div className="max-h-52 overflow-y-auto no-scrollbar">
            {collections.map((c) => {
              const on = c.game_ids.includes(gameId);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggle(c.id)}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-white/85 hover:bg-white/[0.07] transition"
                >
                  <span
                    className={`w-4 h-4 rounded flex items-center justify-center border ${
                      on ? "bg-white border-white text-zinc-950" : "border-white/25"
                    }`}
                  >
                    {on && <Check className="w-3 h-3" strokeWidth={3} />}
                  </span>
                  <span className="truncate">{c.name}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-1 pt-1.5 border-t border-white/[0.07] flex items-center gap-1">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") create();
                e.stopPropagation();
              }}
              placeholder={pick("Nouvelle collection", "New collection", "Nueva colección", "Neue Sammlung", "Nowa kolekcja")}
              className="flex-1 min-w-0 h-7 px-2.5 rounded-lg bg-white/[0.06] text-xs text-white placeholder:text-white/35 focus:outline-none"
            />
            <button
              type="button"
              onClick={create}
              disabled={!draft.trim()}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-white/70 hover:text-white hover:bg-white/[0.08] disabled:opacity-30 transition"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

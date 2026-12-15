import { useState } from "react";
import { FolderOpen, Library, Plus, X } from "lucide-react";
import type { Game, GameCollection } from "../types";
import { useI18n } from "../lib/i18n";
import { newCollectionId } from "./CollectionMenu";

const GAME_DRAG = "application/x-kuro-game";
const CATEGORY_DRAG = "application/x-kuro-category";

/**
 * Library sidebar listing the user's categories (collections). Click one to
 * filter, drop a game card on it to file the game there, drag categories to
 * reorder them, double-click to rename.
 */
export function CategorySidebar({
  games,
  collections,
  active,
  onSelect,
  onChange,
}: {
  games: Game[];
  collections: GameCollection[];
  active: string | null;
  onSelect: (id: string | null) => void;
  onChange: (next: GameCollection[]) => void;
}) {
  const { pick } = useI18n();
  const [draft, setDraft] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);

  // Counts only games that are in the library right now (ids of removed games linger).
  const present = new Set(games.map((g) => g.id));
  const countOf = (c: GameCollection) => c.game_ids.filter((id) => present.has(id)).length;

  const create = () => {
    const name = draft?.trim();
    setDraft(null);
    if (!name) return;
    const id = newCollectionId();
    onChange([...collections, { id, name, game_ids: [] }]);
    onSelect(id);
  };

  const rename = () => {
    if (!renaming) return;
    const name = renaming.name.trim();
    setRenaming(null);
    if (name) onChange(collections.map((c) => (c.id === renaming.id ? { ...c, name } : c)));
  };

  const drop = (target: GameCollection, e: React.DragEvent) => {
    setDropOn(null);
    const game = e.dataTransfer.getData(GAME_DRAG);
    const moved = e.dataTransfer.getData(CATEGORY_DRAG);
    e.preventDefault();
    if (game) {
      const { id } = JSON.parse(game) as { id: string };
      if (target.game_ids.includes(id)) return;
      onChange(collections.map((c) => (c.id === target.id ? { ...c, game_ids: [...c.game_ids, id] } : c)));
    } else if (moved && moved !== target.id) {
      const from = collections.find((c) => c.id === moved);
      if (!from) return;
      const rest = collections.filter((c) => c.id !== moved);
      rest.splice(rest.findIndex((c) => c.id === target.id), 0, from);
      onChange(rest);
    }
  };

  const row = (isActive: boolean, isDrop = false) =>
    `group/cat relative w-full h-9 pl-3 pr-2.5 rounded-xl flex items-center gap-2.5 text-sm text-left transition ${
      isDrop
        ? "bg-white/15 text-white outline-dashed outline-2 outline-white/40"
        : isActive
          ? "bg-white/[0.12] text-white font-semibold"
          : "text-white/65 hover:text-white hover:bg-white/[0.06]"
    }`;

  return (
    <aside className="sticky top-3 w-52 shrink-0 py-3 self-start max-h-[calc(100vh-110px)] overflow-y-auto no-scrollbar">
      <div className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-wider text-white/35">
        {pick("Catégories", "Categories", "Categorías", "Kategorien", "Kategorie")}
      </div>
      <button type="button" onClick={() => onSelect(null)} className={row(active === null)}>
        <Library className="w-4 h-4 shrink-0 opacity-70" />
        <span className="flex-1 truncate">{pick("Tous les jeux", "All games", "Todos los juegos", "Alle Spiele", "Wszystkie gry")}</span>
        <span className="text-xs tabular-nums text-white/35">{games.length}</span>
      </button>

      {collections.map((c) =>
        renaming?.id === c.id ? (
          <input
            key={c.id}
            autoFocus
            value={renaming.name}
            onChange={(e) => setRenaming({ id: c.id, name: e.target.value })}
            onBlur={rename}
            onKeyDown={(e) => {
              if (e.key === "Enter") rename();
              if (e.key === "Escape") setRenaming(null);
              e.stopPropagation();
            }}
            className="w-full h-9 px-3 rounded-xl bg-white/[0.08] text-sm text-white focus:outline-none"
          />
        ) : (
          <div
            key={c.id}
            role="button"
            tabIndex={0}
            draggable
            title={pick(
              "Double-clic pour renommer",
              "Double-click to rename",
              "Doble clic para renombrar",
              "Doppelklick zum Umbenennen",
              "Kliknij dwukrotnie, aby zmienić nazwę"
            )}
            onClick={() => onSelect(active === c.id ? null : c.id)}
            onDoubleClick={() => setRenaming({ id: c.id, name: c.name })}
            onKeyDown={(e) => {
              if (e.key === "Enter") onSelect(c.id);
              if (e.key === "F2") setRenaming({ id: c.id, name: c.name });
            }}
            onDragStart={(e) => {
              e.dataTransfer.setData(CATEGORY_DRAG, c.id);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              const t = e.dataTransfer.types;
              if (!t.includes(GAME_DRAG) && !t.includes(CATEGORY_DRAG)) return;
              e.preventDefault();
              if (dropOn !== c.id) setDropOn(c.id);
            }}
            onDragLeave={() => setDropOn((d) => (d === c.id ? null : d))}
            onDrop={(e) => drop(c, e)}
            className={`${row(active === c.id, dropOn === c.id)} cursor-pointer`}
          >
            <FolderOpen className="w-4 h-4 shrink-0 opacity-70" />
            <span className="flex-1 truncate">{c.name}</span>
            <span className="text-xs tabular-nums text-white/35 group-hover/cat:opacity-0">{countOf(c)}</span>
            <button
              type="button"
              title={pick("Supprimer la catégorie", "Delete category", "Eliminar categoría", "Kategorie löschen", "Usuń kategorię")}
              onClick={(e) => {
                e.stopPropagation();
                if (active === c.id) onSelect(null);
                onChange(collections.filter((x) => x.id !== c.id));
              }}
              className="absolute right-2 w-5 h-5 rounded-full hidden group-hover/cat:flex items-center justify-center text-white/45 hover:text-white hover:bg-white/10"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )
      )}

      {draft === null ? (
        <button
          type="button"
          onClick={() => setDraft("")}
          className="mt-1 w-full h-9 px-3 rounded-xl flex items-center gap-2.5 text-sm text-white/45 hover:text-white hover:bg-white/[0.06] transition"
        >
          <Plus className="w-4 h-4" />
          {pick("Nouvelle catégorie", "New category", "Nueva categoría", "Neue Kategorie", "Nowa kategoria")}
        </button>
      ) : (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={create}
          onKeyDown={(e) => {
            if (e.key === "Enter") create();
            if (e.key === "Escape") setDraft(null);
            e.stopPropagation();
          }}
          placeholder={pick("Nom de la catégorie", "Category name", "Nombre de la categoría", "Name der Kategorie", "Nazwa kategorii")}
          className="mt-1 w-full h-9 px-3 rounded-xl bg-white/[0.08] text-sm text-white placeholder:text-white/35 focus:outline-none"
        />
      )}
      {collections.length > 0 && (
        <p className="px-3 pt-3 text-[11px] leading-snug text-white/30">
          {pick(
            "Glissez un jeu sur une catégorie pour l'y ranger",
            "Drag a game onto a category to file it",
            "Arrastra un juego a una categoría para guardarlo",
            "Zieh ein Spiel auf eine Kategorie, um es einzuordnen",
            "Przeciągnij grę na kategorię, aby ją dodać"
          )}
        </p>
      )}
    </aside>
  );
}

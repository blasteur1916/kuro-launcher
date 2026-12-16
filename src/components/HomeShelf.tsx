import { ChevronRight, EyeOff } from "lucide-react";
import type { Game } from "../types";
import type { HomeSort } from "../lib/homeVisibility";
import { useI18n } from "../lib/i18n";
import { GameCover } from "./GameCover";

interface HomeShelfProps {
  games: Game[];
  selectedId: string | null;
  runningGameIds: Set<string>;
  sort: HomeSort;
  onSort: (sort: HomeSort) => void;
  onSelect: (game: Game) => void;
  onPlay: (game: Game) => void;
  /** Keeps a game off the home screen (tools like Wallpaper Engine). */
  onHide: (game: Game) => void;
  onOpenLibrary: () => void;
}

/** Row of covers under the home hero, as in the fullscreen mode. */
export function HomeShelf({ games, selectedId, runningGameIds, sort, onSort, onSelect, onPlay, onHide, onOpenLibrary }: HomeShelfProps) {
  const { pick } = useI18n();
  if (games.length === 0) return null;

  const sorts: { id: HomeSort; label: string }[] = [
    { id: "recent", label: pick("Joués récemment", "Recently played", "Jugados recientemente", "Zuletzt gespielt", "Ostatnio grane") },
    { id: "favorites", label: pick("Favoris", "Favorites", "Favoritos", "Favoriten", "Ulubione") },
    { id: "playtime", label: pick("Les plus joués", "Most played", "Más jugados", "Meistgespielt", "Najczęściej grane") },
  ];

  return (
    <section className="w-full">
      <div className="flex items-center justify-between mb-3 pr-1">
        <div className="flex items-center gap-1">
          {sorts.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSort(s.id)}
              className={`h-7 px-3 rounded-full text-xs font-semibold transition drop-shadow ${
                sort === s.id ? "bg-white/15 text-white" : "text-white/50 hover:text-white"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={onOpenLibrary}
          className="inline-flex items-center gap-1 text-xs font-medium text-white/55 hover:text-white transition"
        >
          {pick("Tout voir", "See all", "Ver todo", "Alle anzeigen", "Zobacz wszystko")}
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
      <div className="flex gap-4 overflow-x-auto no-scrollbar py-2 -my-2 px-1 -mx-1">
        {games.map((game) => {
          const active = game.id === selectedId;
          return (
            <div key={game.id} className="group relative shrink-0">
              <button
                type="button"
                data-pad-card
                onClick={() => onSelect(game)}
                onDoubleClick={() => onPlay(game)}
                title={game.name}
                className={`relative block w-[clamp(112px,9vw,172px)] aspect-[2/3] rounded-xl overflow-hidden bg-zinc-900 transition-[transform,opacity,box-shadow] duration-200 ${
                  active
                    ? "ring-2 ring-white scale-[1.04] shadow-[0_14px_30px_rgba(0,0,0,0.6)]"
                    : "opacity-75 hover:opacity-100 hover:scale-[1.03]"
                }`}
              >
                <GameCover game={game} />
                {runningGameIds.has(game.id) && (
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-white text-zinc-950 text-[9px] font-semibold">
                    {pick("En cours", "Running", "En curso", "Läuft", "Uruchomiona")}
                  </span>
                )}
                <span data-pad-action="play" className="hidden" onClick={(e) => { e.stopPropagation(); onPlay(game); }} />
              </button>
              <button
                type="button"
                data-pad-skip
                tabIndex={-1}
                onClick={() => onHide(game)}
                title={pick("Masquer de l'accueil", "Hide from Home", "Ocultar del inicio", "Auf Startseite ausblenden", "Ukryj na stronie głównej")}
                className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/65 text-white/80 hover:text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <EyeOff className="w-3.5 h-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

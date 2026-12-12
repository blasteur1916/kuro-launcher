import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Download, Gamepad2, ImagePlus, LayoutGrid, List, Play, Plus, RotateCcw, RotateCw, Rows3, Search, Square, Star, X } from "lucide-react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import type { Game, GameCollection, GameSource, LibrarySortMode } from "../types";
import { formatLastPlayed, formatPlaytime, formatSize, resolveImageSrc } from "../lib/tauri";
import { PLATFORM_LABELS, PLATFORM_ORDER } from "../lib/platforms";
import { CollectionMenu, newCollectionId } from "./CollectionMenu";
import { GameCover, gameHeroSrc, gameLogoSrc } from "./GameCover";
import { dlog } from "../lib/debug";
import { fallbackArt } from "../lib/fallbackArt";
import { OVERLAY_FADE } from "../lib/overlayMotion";
import { useI18n } from "../lib/i18n";

type FilterKind = "all" | "favorites" | GameSource;

interface LibraryGridProps {
  games: Game[];
  uninstalledGames?: Game[];
  showUninstalled?: boolean;
  loadingUninstalled?: boolean;
  onToggleShowUninstalled?: () => void;
  runningGameIds: Set<string>;
  initialFilter?: FilterKind;
  defaultSort?: LibrarySortMode;
  hasFriendsDock: boolean;
  onSelectGame: (game: Game) => void;
  /** Opens the game's details page. */
  onOpenDetails?: (game: Game) => void;
  onPlayGame: (game: Game) => void;
  onStopGame: (game: Game) => void;
  onToggleFavorite: (game: Game) => void;
  collections: GameCollection[];
  onChangeCollections: (next: GameCollection[]) => void;
  onOpenSettings: () => void;
  onClose: () => void;
  onRefresh?: () => void;
  /** Games whose cover was changed by the user. */
  customCoverIds?: Set<string>;
  /** Sets a game's cover; an empty url restores the original. */
  onSetCover?: (gameId: string, url: string) => Promise<void>;
  refreshing?: boolean;
}


function LibraryCard({
  game,
  isRunning,
  onSelect,
  onPlay,
  onStop,
  onToggleFavorite,
  collections,
  onChangeCollections,
  onHover,
  dragFrom,
  hasCustomCover = false,
  onChangeCover,
  onResetCover,
}: {
  game: Game;
  isRunning: boolean;
  onSelect: () => void;
  onPlay: () => void;
  onStop: () => void;
  onToggleFavorite: () => void;
  collections: GameCollection[];
  onChangeCollections: (next: GameCollection[]) => void;
  onHover?: () => void;
  /** Section the card sits in (grouped view): makes it draggable. */
  dragFrom?: string;
  hasCustomCover?: boolean;
  onChangeCover?: () => void;
  onResetCover?: () => void;
}) {
  const { pick } = useI18n();
  const [imgIdx, setImgIdx] = useState(0);

  const candidates = useMemo(() => {
    const raw: string[] = [];
    if (game.cover_url) raw.push(resolveImageSrc(game.cover_url));
    if (game.icon_url) raw.push(resolveImageSrc(game.icon_url));
    if (game.hero_url) raw.push(resolveImageSrc(game.hero_url));
    if (game.source === "steam" && game.appid) {
      raw.push(
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${game.appid}/library_600x900.jpg`
      );
      raw.push(
        `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${game.appid}/header.jpg`
      );
    }
    raw.push(fallbackArt(game));
    return Array.from(new Set(raw.filter(Boolean)));
  }, [game.id, game.name, game.cover_url, game.icon_url, game.hero_url, game.source, game.appid]);

  useEffect(() => {
    setImgIdx(0);
  }, [game.id, candidates]);

  const src = imgIdx < candidates.length ? candidates[imgIdx] : "";

  const isUninstalledSteam = game.source === "steam" && !game.install_dir;

  return (
    <div
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      role="button"
      tabIndex={0}
      aria-label={game.name}
      data-pad-card
      onMouseEnter={onHover}
      draggable={dragFrom !== undefined}
      onDragStart={(e) => {
        if (dragFrom === undefined) return;
        e.dataTransfer.setData("application/x-kuro-game", JSON.stringify({ id: game.id, from: dragFrom }));
        e.dataTransfer.effectAllowed = "move";
      }}
      onFocus={onHover}
      className={`group cursor-pointer flex flex-col rounded-xl focus:outline-none ${isUninstalledSteam ? "opacity-75 hover:opacity-100" : ""}`}
      // Offscreen cards skip layout and paint until scrolled near
      style={{ contentVisibility: "auto", containIntrinsicSize: "auto 300px" }}
    >
      <div className="relative aspect-[2/3] rounded-xl overflow-hidden bg-white/[0.04] transition-[transform,box-shadow] duration-200 group-hover:scale-[1.04] group-hover:shadow-[0_18px_40px_rgba(0,0,0,0.7)] group-focus:scale-[1.04] group-focus:shadow-[0_18px_40px_rgba(0,0,0,0.7)]">
        {src ? (
          <img
            src={src}
            alt={game.name}
            onError={() => setImgIdx((prev) => prev + 1)}
            draggable={false}
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-zinc-900/80">
            <Gamepad2 className="w-7 h-7 text-white/25 mb-2" />
            <span className="text-xs font-medium text-white/60 line-clamp-2">
              {game.name}
            </span>
          </div>
        )}

        {/* Minecraft instance icon (Prism / CurseForge / Modrinth) */}
        {game.id.startsWith("mc_") && game.icon_url && game.icon_url !== game.cover_url && (
          <img
            src={resolveImageSrc(game.icon_url)}
            alt=""
            loading="lazy"
            decoding="async"
            onError={(e) => (e.currentTarget.style.display = "none")}
            className="absolute top-[27%] left-1/2 -translate-x-1/2 w-[46%] aspect-square rounded-2xl object-cover ring-1 ring-white/25 shadow-xl bg-black/40"
          />
        )}

        {/* Subtle hover vignette */}
        <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200" />

        {/* Uninstalled Steam badge */}
        {isUninstalledSteam && (
          <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-black/80 border border-white/15 text-[10px] font-semibold text-amber-300">
            {pick("Non installé", "Not installed", "No instalado", "Nicht installiert")}
          </span>
        )}

        {/* Collections */}
        <CollectionMenu
          gameId={game.id}
          collections={collections}
          onChange={onChangeCollections}
          className="absolute top-2.5 right-11 transition-opacity duration-200 opacity-0 group-hover:opacity-100 group-focus:opacity-100 focus-within:opacity-100"
        />

        {/* Change the cover image */}
        {onChangeCover && (
          <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus:opacity-100 transition-opacity duration-200">
            <button
              type="button"
              data-pad-skip
              tabIndex={-1}
              onClick={(e) => {
                e.stopPropagation();
                onChangeCover();
              }}
              title={pick("Changer l'image", "Change image", "Cambiar imagen", "Bild ändern", "Zmień obraz")}
              className="w-7 h-7 rounded-full bg-black/60 text-white/80 hover:text-white flex items-center justify-center"
            >
              <ImagePlus className="w-3.5 h-3.5" />
            </button>
            {hasCustomCover && onResetCover && (
              <button
                type="button"
                data-pad-skip
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  onResetCover();
                }}
                title={pick("Image d'origine", "Original image", "Imagen original", "Originalbild", "Oryginalny obraz")}
                className="w-7 h-7 rounded-full bg-black/60 text-white/80 hover:text-white flex items-center justify-center"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Favorite toggle */}
        <button
          data-pad-skip
          data-pad-action="favorite"
          tabIndex={-1}
          onClick={(e) => {
            e.stopPropagation();
            onToggleFavorite();
          }}
          title={
            game.is_favorite
              ? pick("Retirer des favoris", "Remove from favorites", "Quitar de favoritos", "Aus Favoriten entfernen", "Usuń z ulubionych")
              : pick("Ajouter aux favoris", "Add to favorites", "Añadir a favoritos", "Zu Favoriten hinzufügen", "Dodaj do ulubionych")
          }
          className={`absolute top-2.5 right-2.5 w-7 h-7 rounded-full flex items-center justify-center transition-opacity duration-200 ${
            game.is_favorite
              ? "bg-black/60 text-amber-400 opacity-100"
              : "bg-black/50 text-white/75 hover:text-white opacity-0 group-hover:opacity-100 group-focus:opacity-100"
          }`}
        >
          <Star
            className={`w-3.5 h-3.5 ${game.is_favorite ? "fill-amber-400" : ""}`}
          />
        </button>

        {/* Minimal Play / Stop action */}
        {isRunning ? (
          <button
            data-pad-skip
            data-pad-action="play"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              onStop();
            }}
            title={`${pick("Arrêter", "Stop", "Detener", "Beenden", "Zatrzymaj")} ${game.name}`}
            className="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow-lg transition-all duration-200 hover:bg-zinc-100 hover:scale-105"
          >
            <Square className="w-3 h-3 fill-current rounded-[2px]" strokeWidth={2} />
          </button>
        ) : isUninstalledSteam ? (
          <button
            data-pad-skip
            data-pad-action="play"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
            title={pick(
              `Non téléchargé — cliquer pour installer ${game.name} sur Steam`,
              `Not downloaded — click to install ${game.name} on Steam`
            )}
            className="absolute bottom-2.5 right-2.5 h-8 px-3 rounded-full bg-black/85 border border-white/20 text-white text-[11px] font-semibold inline-flex items-center gap-1.5 shadow-lg hover:bg-white hover:text-zinc-950 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{pick("Installer", "Install", "Instalar", "Installieren")}</span>
          </button>
        ) : (
          <button
            data-pad-skip
            data-pad-action="play"
            tabIndex={-1}
            onClick={(e) => {
              e.stopPropagation();
              onPlay();
            }}
            title={`${pick("Lancer", "Launch", "Iniciar", "Starten", "Uruchom")} ${game.name}`}
            className="absolute bottom-2.5 right-2.5 w-9 h-9 rounded-full bg-white text-zinc-950 flex items-center justify-center shadow-lg opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 group-focus:opacity-100 group-focus:translate-y-0 transition-all duration-200 hover:scale-105"
          >
            <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
          </button>
        )}
      </div>

      <span className="mt-2.5 text-[13px] leading-normal font-medium text-white/65 group-hover:text-white truncate transition-colors">
        {game.name}
      </span>
      {isUninstalledSteam && (
        <span className="text-[10px] text-amber-300/80 truncate">
          {pick("Non téléchargé", "Not downloaded", "No descargado", "Nicht heruntergeladen")}
        </span>
      )}
    </div>
  );
}

export function LibraryGrid({
  games,
  uninstalledGames = [],
  showUninstalled = false,
  loadingUninstalled = false,
  onToggleShowUninstalled,
  runningGameIds,
  initialFilter = "all",
  defaultSort = "recent",
  onSelectGame,
  onOpenDetails,
  onPlayGame,
  onStopGame,
  onToggleFavorite,
  collections,
  onChangeCollections,
  onOpenSettings,
  onClose,
  onRefresh,
  refreshing = false,
  customCoverIds,
  onSetCover,
}: LibraryGridProps) {
  useEffect(() => {
    dlog("mount", "LibraryGrid mounted");
    return () => dlog("mount", "LibraryGrid unmounted");
  }, []);
  const { pick } = useI18n();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterKind>(initialFilter);
  const [sort, setSort] = useState<LibrarySortMode>(defaultSort);
  const [activeCollection, setActiveCollection] = useState<string | null>(null);
  const [newCollection, setNewCollection] = useState<string | null>(null);
  const [grouped, setGrouped] = useState<boolean>(() => {
    try {
      return localStorage.getItem("kuro_library_grouped") === "1";
    } catch {
      return false;
    }
  });
  const toggleGrouped = () => {
    setGrouped((g) => {
      try {
        localStorage.setItem("kuro_library_grouped", g ? "0" : "1");
      } catch {
        // Ignore storage error
      }
      return !g;
    });
  };
  const [displayMode, setDisplayMode] = useState<"grid" | "list">(() => {
    try {
      return localStorage.getItem("kuro_library_view") === "list" ? "list" : "grid";
    } catch {
      return "grid";
    }
  });

  const handleSetDisplayMode = (next: "grid" | "list") => {
    setDisplayMode(next);
    try {
      localStorage.setItem("kuro_library_view", next);
    } catch {
      // Ignore storage error
    }
  };

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  useEffect(() => {
    setSort(defaultSort);
  }, [defaultSort]);

  const combinedGames = useMemo(() => {
    if (!showUninstalled || uninstalledGames.length === 0) return games;
    const seen = new Set(games.map((g) => g.id));
    const extras = uninstalledGames.filter((g) => !seen.has(g.id));
    return [...games, ...extras];
  }, [games, uninstalledGames, showUninstalled]);

  const filteredGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = combinedGames.filter((g) => {
      if (filter === "favorites" && !g.is_favorite) return false;
      if (activeCollection && !collections.find((c) => c.id === activeCollection)?.game_ids.includes(g.id)) {
        return false;
      }
      if (filter !== "all" && filter !== "favorites" && g.source !== filter) {
        return false;
      }
      if (q && !g.name.toLowerCase().includes(q)) return false;
      return true;
    });

    list.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "playtime") {
        return b.playtime_minutes - a.playtime_minutes || a.name.localeCompare(b.name);
      }
      if (sort === "size") {
        return b.size_on_disk - a.size_on_disk || a.name.localeCompare(b.name);
      }
      return b.last_played - a.last_played || a.name.localeCompare(b.name);
    });
    return list;
  }, [combinedGames, search, filter, sort, activeCollection, collections]);

  // Grouped view: one section per collection, then the rest (like Steam's).
  const sections = useMemo(() => {
    if (!grouped) return [{ id: "all", name: "", games: filteredGames }];
    const placed = new Set<string>();
    const out = collections
      .filter((c) => !activeCollection || c.id === activeCollection)
      .map((c) => {
        const games = filteredGames.filter((g) => c.game_ids.includes(g.id));
        games.forEach((g) => placed.add(g.id));
        return { id: c.id, name: c.name, games };
      })
      // Empty collections stay listed (drop targets) unless a search narrows the list.
      .filter((sec) => sec.games.length > 0 || !search.trim());
    const rest = filteredGames.filter((g) => !placed.has(g.id));
    if (rest.length > 0) {
      out.push({ id: "__rest", name: pick("Sans collection", "Uncategorized", "Sin colección", "Ohne Sammlung", "Bez kolekcji"), games: rest });
    }
    return out;
  }, [grouped, filteredGames, collections, activeCollection, search, pick]);

  const filters = useMemo<{ id: FilterKind; label: string }[]>(() => {
    const present = new Set<GameSource>(games.map((g) => g.source));
    const platformFilters = PLATFORM_ORDER.filter((src) => present.has(src)).map(
      (src) => ({
        id: src as FilterKind,
        label:
          src === "local"
            ? pick("Locaux", "Local", "Locales", "Lokal")
            : PLATFORM_LABELS[src],
      })
    );
    return [
      { id: "all", label: pick("Tous", "All", "Todos", "Alle") },
      { id: "favorites", label: pick("Favoris", "Favorites", "Favoritos", "Favoriten") },
      ...platformFilters,
    ];
  }, [games, pick]);

  // Backdrop follows the hovered game, as in the fullscreen mode.
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const pickCover = async (gameId: string) => {
    if (!onSetCover) return;
    const selected = await openFileDialog({
      multiple: false,
      title: pick("Choisir l'image du jeu", "Choose the game's image", "Elegir la imagen del juego", "Bild des Spiels wählen", "Wybierz obraz gry"),
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
    });
    if (typeof selected === "string" && selected) await onSetCover(gameId, selected);
  };
  const [moreOpen, setMoreOpen] = useState(false);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [moreOpen]);
  const [logoFailed, setLogoFailed] = useState<string | null>(null);
  const backdropGame = combinedGames.find((g) => g.id === hoveredId) ?? filteredGames[0] ?? null;

  const sorts: { id: LibrarySortMode; label: string }[] = [
    { id: "recent", label: pick("Récents", "Recent", "Recientes", "Zuletzt") },
    { id: "playtime", label: pick("Temps", "Time", "Tiempo", "Spielzeit") },
    { id: "name", label: "A–Z" },
    { id: "size", label: pick("Taille", "Size", "Tamaño", "Größe") },
  ];

  const chip = (active: boolean) =>
    `h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
      active ? "bg-white text-zinc-950" : "bg-black/50 text-white/70 hover:text-white hover:bg-black/70"
    }`;
  const countOf = (id: FilterKind) =>
    id === "all"
      ? combinedGames.length
      : id === "favorites"
        ? combinedGames.filter((g) => g.is_favorite).length
        : combinedGames.filter((g) => g.source === id).length;
  // A few chips in the row (All, Favorites, the 3 biggest stores, the active
  // one); the rest goes behind the "+" button.
  const storeFilters = filters
    .filter((f) => f.id !== "all" && f.id !== "favorites")
    .sort((a, b) => countOf(b.id) - countOf(a.id));
  const shownStores = storeFilters.slice(0, 3);
  if (!shownStores.some((f) => f.id === filter)) {
    const active = storeFilters.find((f) => f.id === filter);
    if (active) shownStores.push(active);
  }
  const visibleFilters = [
    ...filters.filter((f) => f.id === "all" || f.id === "favorites"),
    ...shownStores,
  ];
  const hiddenFilters = storeFilters.filter((f) => !shownStores.includes(f));
  const activeCollectionObj = collections.find((c) => c.id === activeCollection) ?? null;
  const banner = backdropGame;
  const bannerLogo = banner ? gameLogoSrc(banner) : null;
  const bannerRunning = banner ? runningGameIds.has(banner.id) : false;
  const tool = (active: boolean) =>
    `w-8 h-8 rounded-full flex items-center justify-center transition ${
      active ? "bg-white text-zinc-950" : "text-white/60 hover:text-white"
    }`;

  return (
    <motion.section
      data-pad-scope
      variants={OVERLAY_FADE}
      initial="hidden"
      animate="shown"
      exit="leave"
      className="fixed inset-0 z-20 flex flex-col bg-zinc-950 pt-[84px] overflow-hidden"
    >
      {/* Page-wide art of the hovered game, fading into the page like the home screen */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-[78vh]">
        <AnimatePresence initial={false}>
          {banner && (
            <motion.img
              key={banner.id}
              src={gameHeroSrc(banner)}
              alt=""
              initial={{ opacity: 0 }}
              animate={{ opacity: 0.55 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.45 }}
              onError={(e) => (e.currentTarget.style.display = "none")}
              className="absolute inset-0 w-full h-full object-cover"
            />
          )}
        </AnimatePresence>
        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/75 to-zinc-950/10" />
        <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/85 via-zinc-950/30 to-transparent" />
      </div>

      <div className="relative flex flex-col flex-1 min-h-0">
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-[4vw] pb-10">
          {/* Hovered game, presented like the home hero */}
          {banner && (
            <div className="pt-[6vh] pb-8 min-h-[34vh] flex flex-col justify-end items-start">
              {bannerLogo && logoFailed !== banner.id ? (
                <img
                  key={banner.id}
                  src={bannerLogo}
                  alt={banner.name}
                  onError={() => setLogoFailed(banner.id)}
                  className="max-h-[13vh] max-w-[380px] object-contain object-left drop-shadow-[0_6px_20px_rgba(0,0,0,0.6)]"
                />
              ) : (
                <span className="text-[clamp(2rem,3.6vw,3.4rem)] font-extrabold leading-none tracking-tight text-white max-w-[55vw] [text-shadow:0_4px_18px_rgba(0,0,0,0.75)]">
                  {banner.name}
                </span>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-white/70">
                <span className="font-semibold text-white">{PLATFORM_LABELS[banner.source] ?? banner.source}</span>
                {banner.playtime_minutes > 0 && <span>{formatPlaytime(banner.playtime_minutes)}</span>}
                {banner.last_played > 0 && <span>{formatLastPlayed(banner.last_played)}</span>}
              </div>
              <div className="mt-5 flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => (bannerRunning ? onStopGame(banner) : onPlayGame(banner))}
                  className="h-12 px-9 rounded-full bg-white text-zinc-950 inline-flex items-center gap-2.5 text-[15px] font-bold hover:bg-zinc-200 transition"
                >
                  {bannerRunning ? <Square className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current" />}
                  {bannerRunning
                    ? pick("Arrêter", "Stop", "Detener", "Beenden", "Zatrzymaj")
                    : pick("Jouer", "Play", "Jugar", "Spielen", "Graj")}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenDetails) {
                      onOpenDetails(banner);
                      return;
                    }
                    onSelectGame(banner);
                    onClose();
                  }}
                  className="h-12 px-6 rounded-full bg-black/50 hover:bg-white/15 text-[15px] font-semibold text-white transition"
                >
                  {pick("Voir la fiche", "View details", "Ver detalles", "Details", "Szczegóły")}
                </button>
                <button
                  type="button"
                  onClick={() => onToggleFavorite(banner)}
                  title={pick("Favori", "Favorite", "Favorito", "Favorit", "Ulubione")}
                  className="w-12 h-12 rounded-full bg-black/50 hover:bg-white/15 flex items-center justify-center transition"
                >
                  <Star className={`w-[18px] h-[18px] ${banner.is_favorite ? "fill-white text-white" : "text-white/85"}`} />
                </button>
              </div>
            </div>
          )}

          {/* Filters as one row of chips, tools on the right */}
          <div className="py-3 flex items-start gap-3">
            <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
              {visibleFilters.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={filter === f.id && !activeCollection}
                  onClick={() => {
                    setFilter(f.id);
                    setActiveCollection(null);
                  }}
                  className={chip(filter === f.id && !activeCollection)}
                >
                  {f.label}
                  <span className="ml-1.5 tabular-nums opacity-50">{countOf(f.id)}</span>
                </button>
              ))}
              {activeCollectionObj && (
                <button type="button" onClick={() => setActiveCollection(null)} className={chip(true)}>
                  {activeCollectionObj.name}
                  <span className="ml-1.5 tabular-nums opacity-50">{activeCollectionObj.game_ids.length}</span>
                </button>
              )}

              {/* Everything else (other stores, collections) behind one button */}
              <div ref={moreRef} className="relative shrink-0">
                <button
                  type="button"
                  onClick={() => setMoreOpen((o) => !o)}
                  title={pick("Plus de filtres et collections", "More filters and collections", "Más filtros y colecciones", "Mehr Filter und Sammlungen", "Więcej filtrów i kolekcji")}
                  className={`h-8 min-w-8 px-2.5 rounded-full inline-flex items-center justify-center gap-1 text-xs font-semibold transition ${
                    moreOpen ? "bg-white text-zinc-950" : "bg-black/50 text-white/70 hover:text-white hover:bg-black/70"
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  {hiddenFilters.length + collections.length > 0 && (
                    <span className="tabular-nums">{hiddenFilters.length + collections.length}</span>
                  )}
                </button>
                {moreOpen && (
                  <div className="absolute left-0 top-10 z-30 w-64 max-h-[60vh] overflow-y-auto no-scrollbar rounded-2xl bg-zinc-900 shadow-[0_24px_64px_rgba(0,0,0,0.8)] p-1.5">
                    {hiddenFilters.length > 0 && (
                      <>
                        <div className="px-3 pt-2 pb-1 text-[11px] font-semibold text-white/40">
                          {pick("Plateformes", "Platforms", "Plataformas", "Plattformen", "Platformy")}
                        </div>
                        {hiddenFilters.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => {
                              setFilter(f.id);
                              setActiveCollection(null);
                              setMoreOpen(false);
                            }}
                            className="w-full h-9 px-3 rounded-xl flex items-center justify-between text-sm text-white/80 hover:text-white hover:bg-white/[0.06]"
                          >
                            <span className="truncate">{f.label}</span>
                            <span className="text-xs tabular-nums text-white/35">{countOf(f.id)}</span>
                          </button>
                        ))}
                      </>
                    )}
                    <div className="px-3 pt-2 pb-1 text-[11px] font-semibold text-white/40">
                      {pick("Collections", "Collections", "Colecciones", "Sammlungen", "Kolekcje")}
                    </div>
                    {collections.map((c) => (
                      <span key={c.id} className="group/chip relative block">
                        <button
                          type="button"
                          onClick={() => {
                            setFilter("all");
                            setActiveCollection(c.id);
                            setMoreOpen(false);
                          }}
                          className={`w-full h-9 px-3 rounded-xl flex items-center justify-between text-sm hover:bg-white/[0.06] ${
                            activeCollection === c.id ? "text-white font-semibold" : "text-white/80 hover:text-white"
                          }`}
                        >
                          <span className="truncate">{c.name}</span>
                          <span className="text-xs tabular-nums text-white/35 group-hover/chip:opacity-0">{c.game_ids.length}</span>
                        </button>
                        <button
                          type="button"
                          title={pick("Supprimer la collection", "Delete collection", "Eliminar colección", "Sammlung löschen", "Usuń kolekcję")}
                          onClick={() => {
                            if (activeCollection === c.id) setActiveCollection(null);
                            onChangeCollections(collections.filter((x) => x.id !== c.id));
                          }}
                          className="absolute right-2 top-2 w-5 h-5 rounded-full hidden group-hover/chip:flex items-center justify-center text-white/45 hover:text-white"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                    {newCollection === null ? (
                      <button
                        type="button"
                        onClick={() => setNewCollection("")}
                        className="w-full h-9 px-3 rounded-xl flex items-center gap-2 text-sm text-white/55 hover:text-white hover:bg-white/[0.06]"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {pick("Nouvelle collection", "New collection", "Nueva colección", "Neue Sammlung", "Nowa kolekcja")}
                      </button>
                    ) : (
                      <input
                        autoFocus
                        value={newCollection}
                        onChange={(e) => setNewCollection(e.target.value)}
                        onBlur={() => setNewCollection(null)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") setNewCollection(null);
                          if (e.key === "Enter" && newCollection.trim()) {
                            onChangeCollections([...collections, { id: newCollectionId(), name: newCollection.trim(), game_ids: [] }]);
                            setNewCollection(null);
                          }
                          e.stopPropagation();
                        }}
                        placeholder={pick("Nom de la collection", "Collection name", "Nombre de la colección", "Name der Sammlung", "Nazwa kolekcji")}
                        className="w-full h-9 px-3 rounded-xl bg-white/[0.06] text-sm text-white placeholder:text-white/35 focus:outline-none"
                      />
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={pick("Rechercher...", "Search...", "Buscar...", "Suchen...", "Szukaj...")}
                  className="w-44 h-8 pl-8 pr-3 rounded-full bg-black/50 text-xs text-white placeholder:text-white/35 focus:outline-none focus:bg-black/70"
                />
              </div>
              <div className="inline-flex rounded-full bg-black/50 p-0.5 gap-0.5">
                {sorts.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSort(s.id)}
                    className={`px-3 h-7 rounded-full text-xs font-medium transition ${
                      sort === s.id ? "bg-white text-zinc-950 font-semibold" : "text-white/60 hover:text-white"
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
              <div className="inline-flex rounded-full bg-black/50 p-0.5 gap-0.5">
                <button type="button" onClick={() => handleSetDisplayMode("grid")} className={tool(displayMode === "grid")} title={pick("Vue grille", "Grid view", "Vista de cuadrícula", "Rasteransicht", "Siatka")}>
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => handleSetDisplayMode("list")} className={tool(displayMode === "list")} title={pick("Vue liste", "List view", "Vista de lista", "Listenansicht", "Lista")}>
                  <List className="w-3.5 h-3.5" />
                </button>
                {collections.length > 0 && (
                  <button type="button" onClick={toggleGrouped} className={tool(grouped)} title={pick("Grouper par collection", "Group by collection", "Agrupar por colección", "Nach Sammlung gruppieren", "Grupuj według kolekcji")}>
                    <Rows3 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
              {onToggleShowUninstalled && (
                <button
                  type="button"
                  onClick={onToggleShowUninstalled}
                  title={pick("Jeux non installés", "Uninstalled games", "Juegos no instalados", "Nicht installierte Spiele", "Niezainstalowane gry")}
                  className={`w-9 h-9 rounded-full flex items-center justify-center transition ${
                    showUninstalled ? "bg-white text-zinc-950" : "bg-black/50 text-white/60 hover:text-white"
                  }`}
                >
                  <Download className={`w-4 h-4 ${loadingUninstalled ? "animate-bounce" : ""}`} />
                </button>
              )}
              {onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  title={pick("Actualiser la bibliothèque", "Refresh library", "Actualizar biblioteca", "Bibliothek aktualisieren", "Odśwież bibliotekę")}
                  className="w-9 h-9 rounded-full bg-black/50 text-white/60 hover:text-white flex items-center justify-center transition"
                >
                  <RotateCw className={`w-4 h-4 ${refreshing ? "animate-spin" : ""}`} />
                </button>
              )}
              <button
                type="button"
                onClick={onOpenSettings}
                title={pick("Ajouter un jeu (.exe)", "Add a game (.exe)", "Añadir juego (.exe)", "Spiel hinzufügen (.exe)", "Dodaj grę (.exe)")}
                className="w-9 h-9 rounded-full bg-black/50 text-white/60 hover:text-white flex items-center justify-center transition"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="pt-4">
          {filteredGames.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center">
              <p className="text-sm text-white/45">
                {pick("Aucun jeu trouvé", "No games found", "No se encontraron juegos", "Keine Spiele gefunden")}
              </p>
            </div>
          ) : displayMode === "grid" ? (
            <div className="flex flex-col gap-7 pb-4">
              {sections.map((sec) => (
                <section
                  key={sec.id}
                  onDragOver={(e) => {
                    if (!grouped || !e.dataTransfer.types.includes("application/x-kuro-game")) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    if (dropTarget !== sec.id) setDropTarget(sec.id);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropTarget(null);
                  }}
                  onDrop={(e) => {
                    setDropTarget(null);
                    const raw = e.dataTransfer.getData("application/x-kuro-game");
                    if (!raw) return;
                    e.preventDefault();
                    const { id, from } = JSON.parse(raw) as { id: string; from: string };
                    if (from === sec.id) return;
                    // Onto a collection: added (and moved out of the one it came from).
                    // Onto "Uncategorized": taken out of its collection.
                    onChangeCollections(
                      collections.map((c) => {
                        if (c.id === sec.id && !c.game_ids.includes(id)) return { ...c, game_ids: [...c.game_ids, id] };
                        if (c.id === from) return { ...c, game_ids: c.game_ids.filter((g) => g !== id) };
                        return c;
                      })
                    );
                  }}
                  className={`rounded-2xl transition-colors ${
                    dropTarget === sec.id ? "bg-white/[0.04] outline-dashed outline-2 outline-white/30 outline-offset-8" : ""
                  }`}
                >
                  {sec.name && (
                    <h3 className="mb-3 text-base font-semibold text-white/85">
                      {sec.name}
                      <span className="ml-2 text-sm font-medium text-white/35 tabular-nums">{sec.games.length}</span>
                      {sec.id === "__rest" && collections.length > 0 && (
                        <span className="ml-3 text-xs font-normal text-white/35">
                          {pick(
                            "Glissez un jeu sur une collection pour l'y ranger",
                            "Drag a game onto a collection to file it there",
                            "Arrastra un juego a una colección para guardarlo",
                            "Zieh ein Spiel auf eine Sammlung, um es einzuordnen",
                            "Przeciągnij grę na kolekcję, aby ją tam dodać"
                          )}
                        </span>
                      )}
                    </h3>
                  )}
                  {sec.games.length === 0 && (
                    <div className="h-28 rounded-2xl border-2 border-dashed border-white/10 flex items-center justify-center text-xs text-white/35">
                      {pick("Déposez des jeux ici", "Drop games here", "Suelta juegos aquí", "Spiele hier ablegen", "Upuść gry tutaj")}
                    </div>
                  )}
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-x-6 gap-y-7">
                    {sec.games.map((game) => (
                      <LibraryCard
                        key={game.id}
                        game={game}
                        isRunning={runningGameIds.has(game.id)}
                        onSelect={() => {
                          onSelectGame(game);
                          onClose();
                        }}
                        onPlay={() => onPlayGame(game)}
                        onStop={() => onStopGame(game)}
                        onToggleFavorite={() => onToggleFavorite(game)}
                        collections={collections}
                        onChangeCollections={onChangeCollections}
                        onHover={() => setHoveredId(game.id)}
                        dragFrom={grouped ? sec.id : undefined}
                        hasCustomCover={customCoverIds?.has(game.id) ?? false}
                        onChangeCover={onSetCover ? () => void pickCover(game.id) : undefined}
                        onResetCover={onSetCover ? () => void onSetCover(game.id, "") : undefined}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div className="pb-6">
              <div className="grid grid-cols-[minmax(0,1fr)_110px_90px_90px_150px] items-center gap-4 px-3 pb-2 text-[11px] font-medium text-white/35">
                <span>{pick("Jeu", "Game", "Juego", "Spiel", "Gra")}</span>
                <span>{pick("Dernière session", "Last played", "Última sesión", "Zuletzt", "Ostatnio")}</span>
                <span className="text-right">{pick("Temps", "Playtime", "Tiempo", "Spielzeit", "Czas")}</span>
                <span className="text-right">{pick("Taille", "Size", "Tamaño", "Größe", "Rozmiar")}</span>
                <span />
              </div>
              {sections.flatMap((sec) => [
                ...(sec.name
                  ? [
                      <h3 key={`h-${sec.id}`} className="mt-5 mb-2 px-3 text-base font-semibold text-white/85">
                        {sec.name}
                        <span className="ml-2 text-sm font-medium text-white/35 tabular-nums">{sec.games.length}</span>
                      </h3>,
                    ]
                  : []),
                ...sec.games.map((game) => {
                  const running = runningGameIds.has(game.id);
                  const isUninstalled = game.source === "steam" && !game.install_dir;
                  return (
                    <div
                      key={game.id}
                      data-pad-card
                      tabIndex={0}
                      onMouseEnter={() => setHoveredId(game.id)}
                      onFocus={() => setHoveredId(game.id)}
                      onClick={() => {
                        onSelectGame(game);
                        onClose();
                      }}
                      onDoubleClick={(e) => {
                        e.stopPropagation();
                        if (running) onStopGame(game);
                        else onPlayGame(game);
                      }}
                      className={`group grid grid-cols-[minmax(0,1fr)_110px_90px_90px_150px] items-center gap-4 px-3 py-2 rounded-xl cursor-pointer outline-none transition-colors hover:bg-white/[0.06] focus:bg-white/[0.06] ${
                        isUninstalled ? "opacity-70 hover:opacity-100" : ""
                      }`}
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div className="relative w-10 aspect-[2/3] rounded-md overflow-hidden bg-zinc-900 shrink-0 ring-0 group-hover:ring-2 group-hover:ring-white transition-shadow">
                          <GameCover game={game} />
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-white/85 group-hover:text-white truncate">
                            {game.name}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-xs text-white/40">
                            <span>{PLATFORM_LABELS[game.source]}</span>
                            {running && (
                              <span className="px-1.5 py-px rounded-full bg-white text-zinc-950 text-[10px] font-semibold">
                                {pick("En cours", "Running", "En curso", "Läuft", "Uruchomiona")}
                              </span>
                            )}
                            {isUninstalled && (
                              <span className="text-amber-300/80">
                                {pick("Non téléchargé", "Not downloaded", "No descargado", "Nicht heruntergeladen", "Nie pobrano")}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <span className="text-xs text-white/45 truncate">
                        {game.last_played > 0 ? formatLastPlayed(game.last_played) : "—"}
                      </span>
                      <span className="text-xs text-white/60 tabular-nums text-right">
                        {game.playtime_minutes > 0 ? formatPlaytime(game.playtime_minutes) : "—"}
                      </span>
                      <span className="text-xs text-white/40 tabular-nums text-right">
                        {game.size_on_disk > 0 ? formatSize(game.size_on_disk) : "—"}
                      </span>

                      <div className="flex items-center justify-end gap-1">
                        <CollectionMenu
                          gameId={game.id}
                          collections={collections}
                          onChange={onChangeCollections}
                          className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"
                        />
                        <button
                          type="button"
                          data-pad-action="favorite"
                          tabIndex={-1}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleFavorite(game);
                          }}
                          title={
                            game.is_favorite
                              ? pick("Retirer des favoris", "Remove from favorites", "Quitar de favoritos", "Aus Favoriten entfernen", "Usuń z ulubionych")
                              : pick("Ajouter aux favoris", "Add to favorites", "Añadir a favoritos", "Zu Favoriten hinzufügen", "Dodaj do ulubionych")
                          }
                          className={`w-8 h-8 rounded-full flex items-center justify-center transition ${
                            game.is_favorite ? "text-white" : "text-white/40 opacity-0 group-hover:opacity-100 hover:text-white"
                          }`}
                        >
                          <Star className={`w-3.5 h-3.5 ${game.is_favorite ? "fill-white" : ""}`} />
                        </button>
                        <button
                          type="button"
                          data-pad-action="play"
                          tabIndex={-1}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (running) onStopGame(game);
                            else onPlayGame(game);
                          }}
                          className={`h-8 px-4 rounded-full text-xs font-bold inline-flex items-center gap-1.5 transition ${
                            running
                              ? "bg-white/15 text-white hover:bg-white/25"
                              : "bg-white text-zinc-950 hover:bg-zinc-200 opacity-0 group-hover:opacity-100 group-focus:opacity-100"
                          }`}
                        >
                          {running ? (
                            <Square className="w-2.5 h-2.5 fill-current" />
                          ) : isUninstalled ? (
                            <Download className="w-3 h-3" />
                          ) : (
                            <Play className="w-2.5 h-2.5 fill-current" />
                          )}
                          {running
                            ? pick("Arrêter", "Stop", "Detener", "Beenden", "Zatrzymaj")
                            : isUninstalled
                              ? pick("Installer", "Install", "Instalar", "Installieren", "Zainstaluj")
                              : pick("Jouer", "Play", "Jugar", "Spielen", "Graj")}
                        </button>
                      </div>
                    </div>
                  );
                }),
              ])}
            </div>
          )}
          </div>
        </div>
      </div>
    </motion.section>
  );
}

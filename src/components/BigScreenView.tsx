import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Clock3, Heart, LogOut, Play, Square } from "lucide-react";
import type { Game, GameCollection, SteamProfile } from "../types";
import { formatLastPlayed, formatPlaytime, resolveImageSrc } from "../lib/tauri";
import { fallbackArt } from "../lib/fallbackArt";
import { PLATFORM_LABELS } from "../lib/platforms";
import { movePadFocus } from "../lib/gamepadNav";
import { useI18n } from "../lib/i18n";
import { BrandLogo } from "./BrandLogo";
import { GameCover, gameHeroSrc, gameLogoSrc } from "./GameCover";

interface Shelf {
  id: string;
  title: string;
  games: Game[];
}

interface BigScreenViewProps {
  games: Game[];
  collections: GameCollection[];
  runningGameIds: Set<string>;
  profile: SteamProfile | null;
  onPlay: (game: Game) => void;
  onStop: (game: Game) => void;
  onToggleFavorite: (game: Game) => void;
  onExit: () => void;
  /** Mouse hover focuses the card; off, only a click or controller/keyboard focus does. */
  hoverSelect?: boolean;
}

/** Fullscreen, controller-first library: one focused game on top, shelves below. */
export function BigScreenView({
  games,
  collections,
  runningGameIds,
  profile,
  onPlay,
  onStop,
  onToggleFavorite,
  onExit,
  hoverSelect = false,
}: BigScreenViewProps) {
  const { pick, lang } = useI18n();
  const [tab, setTab] = useState<"home" | "library">("home");
  const [focusedId, setFocusedId] = useState<string | null>(null);
  // The same game can sit in several shelves: highlight only the card in use.
  const [activeCard, setActiveCard] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [logoFailed, setLogoFailed] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const playRef = useRef<HTMLButtonElement>(null);
  const focusPlayNext = useRef(false);

  const byName = useMemo(() => [...games].sort((a, b) => a.name.localeCompare(b.name)), [games]);

  const shelves = useMemo<Shelf[]>(() => {
    const recent = [...games]
      .filter((g) => g.last_played > 0)
      .sort((a, b) => b.last_played - a.last_played)
      .slice(0, 16);
    const list: Shelf[] = [
      {
        id: "recent",
        title: pick("Joués récemment", "Recently played", "Jugados recientemente", "Zuletzt gespielt", "Ostatnio grane"),
        games: recent.length > 0 ? recent : byName.slice(0, 16),
      },
    ];
    const favorites = byName.filter((g) => g.is_favorite);
    if (favorites.length > 0) {
      list.push({ id: "fav", title: pick("Favoris", "Favorites", "Favoritos", "Favoriten", "Ulubione"), games: favorites });
    }
    const byId = new Map(games.map((g) => [g.id, g]));
    for (const c of collections) {
      const items = c.game_ids.map((id) => byId.get(id)).filter((g): g is Game => Boolean(g));
      if (items.length > 0) list.push({ id: `col_${c.id}`, title: c.name, games: items });
    }
    return list;
  }, [games, byName, collections, pick]);

  const focused = useMemo(
    () => games.find((g) => g.id === focusedId) ?? shelves[0]?.games[0] ?? null,
    [games, focusedId, shelves]
  );
  const running = focused ? runningGameIds.has(focused.id) : false;

  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  // Start on the first card (or Play, after picking a game in the library)
  // so a controller works right away.
  useEffect(() => {
    if (focusPlayNext.current) {
      focusPlayNext.current = false;
      playRef.current?.focus({ preventScroll: true });
      return;
    }
    const first = rootRef.current?.querySelector<HTMLElement>("[data-pad-card]");
    first?.focus({ preventScroll: true });
  }, [tab]);

  // Arrows move focus like the pad; Escape steps back, then leaves.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const dirs: Record<string, "up" | "down" | "left" | "right"> = {
        ArrowUp: "up",
        ArrowDown: "down",
        ArrowLeft: "left",
        ArrowRight: "right",
      };
      if (dirs[e.key]) {
        e.preventDefault();
        e.stopImmediatePropagation();
        movePadFocus(dirs[e.key]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (tab === "library") setTab("home");
        else onExit();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [tab, onExit]);

  const selectCard = (game: Game) => {
    setFocusedId(game.id);
    if (tab === "library") {
      focusPlayNext.current = true;
      setTab("home");
      return;
    }
    playRef.current?.focus({ preventScroll: true });
    rootRef.current?.querySelector("[data-bs-scroll]")?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const card = (game: Game, shelfId: string, size: "row" | "grid") => {
    const cardKey = `${shelfId}:${game.id}`;
    const active = activeCard ? activeCard === cardKey : focused?.id === game.id && shelfId === shelves[0]?.id;
    const pointAt = () => {
      setFocusedId(game.id);
      setActiveCard(cardKey);
    };
    return (
      <button
        key={cardKey}
        type="button"
        data-pad-card
        onFocus={(e) => {
          pointAt();
          e.currentTarget.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
        }}
        onMouseEnter={hoverSelect ? pointAt : undefined}
        onClick={() => selectCard(game)}
        title={game.name}
        className={`group relative shrink-0 aspect-[2/3] rounded-xl overflow-hidden bg-zinc-900 outline-none transition-[transform,box-shadow] duration-200 ${
          size === "row" ? "w-[clamp(120px,9.5vw,184px)]" : "w-full"
        } ${active ? "scale-[1.06] ring-[3px] ring-white shadow-[0_18px_40px_rgba(0,0,0,0.7)]" : "opacity-80 hover:opacity-100"}`}
      >
        <GameCover game={game} />
        {runningGameIds.has(game.id) && (
          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-white text-zinc-950 text-[10px] font-semibold">
            {pick("En cours", "Running", "En curso", "Läuft", "Uruchomiona")}
          </span>
        )}
        <span data-pad-action="play" className="hidden" onClick={(e) => { e.stopPropagation(); onPlay(game); }} />
        <span data-pad-action="favorite" className="hidden" onClick={(e) => { e.stopPropagation(); onToggleFavorite(game); }} />
      </button>
    );
  };

  const tabBtn = (id: "home" | "library", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === id}
      data-pad-skip
      onClick={() => setTab(id)}
      className={`px-4 h-9 rounded-full text-sm font-semibold transition ${
        tab === id ? "bg-accent text-zinc-950" : "text-white/60 hover:text-white"
      }`}
    >
      {label}
    </button>
  );

  const logo = focused ? gameLogoSrc(focused) : null;
  const clock = now.toLocaleTimeString(lang === "en" ? "en-US" : lang, { hour: "2-digit", minute: "2-digit" });

  return (
    <motion.div
      ref={rootRef}
      data-pad-scope
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-[80] bg-zinc-950 text-white overflow-hidden"
    >
      {/* Backdrop of the focused game */}
      <AnimatePresence initial={false}>
        {focused && (
          <motion.img
            key={focused.id}
            src={gameHeroSrc(focused)}
            alt=""
            draggable={false}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.45 }}
            onError={(e) => {
              const fb = resolveImageSrc(focused.cover_url) || fallbackArt(focused);
              if (e.currentTarget.src !== fb) e.currentTarget.src = fb;
            }}
            className="absolute inset-0 w-full h-full object-cover"
          />
        )}
      </AnimatePresence>
      <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/90 via-zinc-950/45 to-transparent" />
      <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/70 to-transparent" />

      {/* Top bar */}
      <header data-tauri-drag-region className="relative z-10 flex items-center justify-between px-[4vw] pt-6">
        <div className="flex items-center gap-5">
          <BrandLogo className="w-8 h-8" />
          <div className="flex items-center gap-1 rounded-full bg-black/50 p-1">
            {tabBtn("home", pick("Accueil", "Home", "Inicio", "Start", "Start"))}
            {tabBtn("library", pick("Bibliothèque", "Library", "Biblioteca", "Bibliothek", "Biblioteka"))}
          </div>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-lg font-semibold tabular-nums text-white/85">{clock}</span>
          {profile?.avatar_url && (
            <img src={profile.avatar_url} alt="" className="w-9 h-9 rounded-full object-cover" title={profile.persona_name} />
          )}
          <button
            type="button"
            onClick={onExit}
            title={pick("Quitter le plein écran (Échap)", "Exit fullscreen (Esc)", "Salir de pantalla completa (Esc)", "Vollbild beenden (Esc)", "Zamknij pełny ekran (Esc)")}
            className="h-9 px-3.5 rounded-full bg-black/50 hover:bg-white/15 inline-flex items-center gap-2 text-sm text-white/80 hover:text-white transition outline-none focus-visible:ring-2 focus-visible:ring-white"
          >
            <LogOut className="w-4 h-4" />
            {pick("Quitter", "Exit", "Salir", "Beenden", "Wyjdź")}
          </button>
        </div>
      </header>

      <div data-bs-scroll className="relative z-10 h-[calc(100vh-72px)] overflow-y-auto no-scrollbar">
        {tab === "home" && focused && (
          <section className="px-[4vw] pt-[9vh] pb-8 min-h-[46vh] flex flex-col justify-end">
            {logo && logoFailed !== focused.id ? (
              <img
                key={focused.id}
                src={logo}
                alt={focused.name}
                onError={() => setLogoFailed(focused.id)}
                className="max-h-[17vh] max-w-[38vw] object-contain object-left drop-shadow-[0_6px_24px_rgba(0,0,0,0.6)]"
              />
            ) : (
              <h1 className="text-[clamp(2.2rem,4.5vw,4.5rem)] font-extrabold leading-none tracking-tight max-w-[50vw]">
                {focused.name}
              </h1>
            )}
            <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-white/70">
              <span className="font-semibold text-white/90">{PLATFORM_LABELS[focused.source] ?? focused.source}</span>
              {focused.playtime_minutes > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <Clock3 className="w-4 h-4" />
                  {formatPlaytime(focused.playtime_minutes)}
                </span>
              )}
              {focused.last_played > 0 && <span>{formatLastPlayed(focused.last_played)}</span>}
            </div>
            <div className="mt-6 flex items-center gap-3">
              <button
                ref={playRef}
                type="button"
                onClick={() => (running ? onStop(focused) : onPlay(focused))}
                className="h-14 px-9 rounded-full bg-white text-zinc-950 inline-flex items-center gap-3 text-lg font-bold outline-none transition hover:bg-zinc-200 focus-visible:ring-4 focus-visible:ring-white/40"
              >
                {running ? <Square className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
                {running
                  ? pick("Arrêter", "Stop", "Detener", "Beenden", "Zatrzymaj")
                  : pick("Jouer", "Play", "Jugar", "Spielen", "Graj")}
              </button>
              <button
                type="button"
                onClick={() => onToggleFavorite(focused)}
                title={pick("Favori", "Favorite", "Favorito", "Favorit", "Ulubione")}
                className="w-14 h-14 rounded-full bg-black/50 hover:bg-white/15 inline-flex items-center justify-center outline-none transition focus-visible:ring-4 focus-visible:ring-white/40"
              >
                <Heart className={`w-5 h-5 ${focused.is_favorite ? "fill-white text-white" : "text-white/80"}`} />
              </button>
            </div>
          </section>
        )}

        {tab === "home" ? (
          <div className="pb-16 space-y-7">
            {shelves.map((shelf) => (
              <section key={shelf.id}>
                <h2 className="px-[4vw] mb-3 text-base font-semibold text-white/85">{shelf.title}</h2>
                <div className="flex gap-4 overflow-x-auto no-scrollbar px-[4vw] py-3">
                  {shelf.games.map((g) => card(g, shelf.id, "row"))}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="px-[4vw] pt-8 pb-16">
            <h2 className="mb-5 text-2xl font-bold">
              {pick("Tous les jeux", "All games", "Todos los juegos", "Alle Spiele", "Wszystkie gry")}
              <span className="ml-3 text-base font-medium text-white/45">{byName.length}</span>
            </h2>
            <div className="grid gap-5 grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
              {byName.map((g) => card(g, "all", "grid"))}
            </div>
          </div>
        )}
      </div>
    </motion.div>
  );
}

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, Download, ExternalLink, Eye, EyeOff, FolderOpen, ImagePlus, Play, Square, Star, X } from "lucide-react";
import type { Game, GameCollection, GameDetails } from "../types";
import { api, formatLastPlayed, formatPlaytime, formatSize, resolveImageSrc, type GameInstallInfo } from "../lib/tauri";
import { PLATFORM_LABELS } from "../lib/platforms";
import { OVERLAY_FADE } from "../lib/overlayMotion";
import { useI18n } from "../lib/i18n";
import { gameHeroSrc, gameLogoSrc } from "./GameCover";
import { CollectionMenu } from "./CollectionMenu";
import { ProtonBadge } from "./ProtonBadge";
import { DlssPanel } from "./DlssPanel";
import { gameImageEditor } from "../plugins/builtin/covers";

interface GameDetailsViewProps {
  game: Game;
  running: boolean;
  collections: GameCollection[];
  onChangeCollections: (next: GameCollection[]) => void;
  onPlay: (game: Game) => void;
  onStop: (game: Game) => void;
  onToggleFavorite: (game: Game) => void;
  onOpenFolder: (game: Game) => void;
  /** Shown on the home screen. */
  onHome: boolean;
  onToggleHome: (game: Game, visible: boolean) => void;
  onClose: () => void;
  /** Opens the image customizer right away (a game just added without art). */
  customizeOnOpen?: boolean;
}

/** Full page for one game: store details, requirements, installed version. */
export function GameDetailsView({
  game,
  running,
  collections,
  onChangeCollections,
  onPlay,
  onStop,
  onToggleFavorite,
  onOpenFolder,
  onHome,
  onToggleHome,
  onClose,
  customizeOnOpen = false,
}: GameDetailsViewProps) {
  const { pick, lang } = useI18n();
  const [details, setDetails] = useState<GameDetails | null>(null);
  const [install, setInstall] = useState<GameInstallInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [reqTab, setReqTab] = useState<"min" | "rec">("min");
  const [aboutOpen, setAboutOpen] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [shot, setShot] = useState<string | null>(null);
  const [customizing, setCustomizing] = useState(customizeOnOpen);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setDetails(null);
    setLogoFailed(false);
    const appid = game.appid ?? game.id;
    void Promise.allSettled([api.getGameDetails(appid), api.getGameInstallInfo(game.id)]).then(([d, i]) => {
      if (!alive) return;
      if (d.status === "fulfilled") setDetails(d.value ?? null);
      if (i.status === "fulfilled") setInstall(i.value);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [game.id, game.appid]);

  // Escape closes the page (and the screenshot viewer first).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      if (shot) setShot(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [shot, onClose]);

  const logo = gameLogoSrc(game);
  const uninstalled = game.source === "steam" && !game.install_dir;
  const reqs = reqTab === "min" ? details?.requirements_min : details?.requirements_rec || details?.requirements_min;
  const hasReqs = Boolean(details?.requirements_min || details?.requirements_rec);
  const dateFmt = (unix: number) =>
    new Date(unix * 1000).toLocaleDateString(lang === "en" ? "en-US" : lang, { day: "numeric", month: "long", year: "numeric" });

  const row = (label: string, value: string | null | undefined) =>
    value ? (
      <div className="flex items-start justify-between gap-4 py-2.5 border-t border-white/[0.06] first:border-t-0">
        <span className="text-xs text-white/45 shrink-0">{label}</span>
        <span className="text-sm text-white/85 text-right break-words min-w-0">{value}</span>
      </div>
    ) : null;

  return (
    <motion.section
      data-pad-scope
      variants={OVERLAY_FADE}
      initial="hidden"
      animate="shown"
      exit="leave"
      className="fixed inset-0 z-30 bg-zinc-950 overflow-y-auto no-scrollbar"
    >
      {/* Header: the game's art, like the home screen */}
      <div className="relative min-h-[62vh] flex flex-col justify-end">
        <img
          src={gameHeroSrc(game)}
          alt=""
          onError={(e) => (e.currentTarget.style.display = "none")}
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-zinc-950 via-zinc-950/60 to-zinc-950/10" />
        <div className="absolute inset-0 bg-gradient-to-r from-zinc-950/85 via-zinc-950/30 to-transparent" />

        <button
          type="button"
          onClick={onClose}
          className="absolute top-20 left-[4vw] h-9 pl-3 pr-4 rounded-full bg-black/55 hover:bg-black/75 inline-flex items-center gap-2 text-sm font-medium text-white transition"
        >
          <ArrowLeft className="w-4 h-4" />
          {pick("Retour", "Back", "Volver", "Zurück", "Wstecz")}
        </button>

        <div className="relative px-[4vw] pb-10 pt-32">
          {logo && !logoFailed ? (
            <img
              src={logo}
              alt={game.name}
              onError={() => setLogoFailed(true)}
              className="max-h-[16vh] max-w-[460px] object-contain object-left drop-shadow-[0_6px_20px_rgba(0,0,0,0.6)]"
            />
          ) : (
            <h1 className="text-[clamp(2.4rem,4.5vw,4.4rem)] font-extrabold leading-none tracking-tight text-white max-w-[60vw]">
              {game.name}
            </h1>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-white/70">
            <span className="font-semibold text-white">{PLATFORM_LABELS[game.source] ?? game.source}</span>
            {game.playtime_minutes > 0 && <span>{formatPlaytime(game.playtime_minutes)}</span>}
            {game.last_played > 0 && <span>{formatLastPlayed(game.last_played)}</span>}
            {game.size_on_disk > 0 && <span>{formatSize(game.size_on_disk)}</span>}
            <ProtonBadge game={game} />
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              data-pad-default
              onClick={() => (running ? onStop(game) : onPlay(game))}
              className="h-12 px-9 rounded-full bg-white text-zinc-950 inline-flex items-center gap-2.5 text-[15px] font-bold hover:bg-zinc-200 transition"
            >
              {running ? (
                <Square className="w-4 h-4 fill-current" />
              ) : uninstalled ? (
                <Download className="w-4 h-4" />
              ) : (
                <Play className="w-4 h-4 fill-current" />
              )}
              {running
                ? pick("Arrêter", "Stop", "Detener", "Beenden", "Zatrzymaj")
                : uninstalled
                  ? pick("Installer", "Install", "Instalar", "Installieren", "Zainstaluj")
                  : pick("Jouer", "Play", "Jugar", "Spielen", "Graj")}
            </button>
            <button
              type="button"
              onClick={() => onToggleFavorite(game)}
              title={pick("Favori", "Favorite", "Favorito", "Favorit", "Ulubione")}
              className="w-12 h-12 rounded-full bg-black/50 hover:bg-white/15 flex items-center justify-center transition"
            >
              <Star className={`w-[18px] h-[18px] ${game.is_favorite ? "fill-white text-white" : "text-white/85"}`} />
            </button>
            <CollectionMenu
              gameId={game.id}
              collections={collections}
              onChange={onChangeCollections}
              className="[&>button]:w-12 [&>button]:h-12"
            />
            <button
              type="button"
              onClick={() => onToggleHome(game, !onHome)}
              title={
                onHome
                  ? pick("Masquer de l'accueil", "Hide from Home", "Ocultar del inicio", "Auf Startseite ausblenden", "Ukryj na stronie głównej")
                  : pick("Afficher sur l'accueil", "Show on Home", "Mostrar en el inicio", "Auf Startseite zeigen", "Pokaż na stronie głównej")
              }
              className="h-12 px-5 rounded-full bg-black/50 hover:bg-white/15 inline-flex items-center gap-2 text-sm font-semibold text-white transition"
            >
              {onHome ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              {onHome
                ? pick("Masquer de l'accueil", "Hide from Home", "Ocultar del inicio", "Ausblenden", "Ukryj")
                : pick("Afficher sur l'accueil", "Show on Home", "Mostrar en el inicio", "Auf Startseite zeigen", "Pokaż")}
            </button>
            {gameImageEditor && (
              <button
                type="button"
                onClick={() => setCustomizing(true)}
                title={pick("Personnaliser les images", "Customize images", "Personalizar imágenes", "Bilder anpassen", "Dostosuj obrazy")}
                className="h-12 px-5 rounded-full bg-black/50 hover:bg-white/15 inline-flex items-center gap-2 text-sm font-semibold text-white transition"
              >
                <ImagePlus className="w-4 h-4" />
                {pick("Personnaliser", "Customize", "Personalizar", "Anpassen", "Dostosuj")}
              </button>
            )}
            {game.install_dir && (
              <button
                type="button"
                onClick={() => onOpenFolder(game)}
                title={pick("Ouvrir le dossier", "Open folder", "Abrir carpeta", "Ordner öffnen", "Otwórz folder")}
                className="w-12 h-12 rounded-full bg-black/50 hover:bg-white/15 flex items-center justify-center transition"
              >
                <FolderOpen className="w-[18px] h-[18px] text-white/85" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="px-[4vw] pb-16 grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 flex flex-col gap-8">
          {loading && <p className="text-sm text-white/40">{pick("Chargement…", "Loading…", "Cargando…", "Wird geladen…", "Wczytywanie…")}</p>}

          {details?.short_description && (
            <section>
              <h2 className="text-lg font-semibold text-white mb-2">{pick("À propos", "About", "Acerca de", "Über das Spiel", "O grze")}</h2>
              <p className="text-[15px] text-white/75 leading-relaxed">{details.short_description}</p>
              {details.about && (
                <>
                  <div
                    className={`mt-3 text-sm text-white/55 leading-relaxed whitespace-pre-line overflow-hidden ${
                      aboutOpen ? "" : "max-h-40 [mask-image:linear-gradient(to_bottom,black_60%,transparent)]"
                    }`}
                  >
                    {details.about}
                  </div>
                  <button
                    type="button"
                    onClick={() => setAboutOpen((o) => !o)}
                    className="mt-2 text-xs font-semibold text-white/60 hover:text-white"
                  >
                    {aboutOpen
                      ? pick("Réduire", "Show less", "Mostrar menos", "Weniger", "Mniej")
                      : pick("Lire la suite", "Read more", "Leer más", "Mehr lesen", "Czytaj dalej")}
                  </button>
                </>
              )}
            </section>
          )}

          {details && details.screenshots.length > 0 && (
            <section>
              <h2 className="text-lg font-semibold text-white mb-3">{pick("Captures", "Screenshots", "Capturas", "Screenshots", "Zrzuty")}</h2>
              <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-1 px-1 py-1">
                {details.screenshots.map((src) => (
                  <button
                    key={src}
                    type="button"
                    onClick={() => setShot(src)}
                    className="shrink-0 w-72 aspect-video rounded-xl overflow-hidden bg-zinc-900 hover:scale-[1.02] transition-transform"
                  >
                    <img src={src} alt="" loading="lazy" className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {hasReqs && (
            <section>
              <div className="flex items-center justify-between gap-3 mb-3">
                <h2 className="text-lg font-semibold text-white">
                  {pick("Configuration requise", "System requirements", "Requisitos del sistema", "Systemanforderungen", "Wymagania systemowe")}
                </h2>
                {details?.requirements_rec && (
                  <div className="inline-flex rounded-full bg-zinc-900 p-0.5 gap-0.5">
                    {(["min", "rec"] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setReqTab(t)}
                        className={`px-3 h-7 rounded-full text-xs font-semibold transition ${
                          reqTab === t ? "bg-accent text-zinc-950" : "text-white/60 hover:text-white"
                        }`}
                      >
                        {t === "min"
                          ? pick("Minimum", "Minimum", "Mínimos", "Minimum", "Minimalne")
                          : pick("Recommandée", "Recommended", "Recomendados", "Empfohlen", "Zalecane")}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="rounded-2xl bg-zinc-900 p-5 text-sm text-white/70 leading-relaxed whitespace-pre-line">{reqs}</div>
            </section>
          )}

          {!loading && !details && (
            <p className="text-sm text-white/40">
              {pick(
                "Pas de fiche détaillée pour ce jeu (il n'est pas sur la boutique Steam).",
                "No detailed sheet for this game (it isn't on the Steam store).",
                "No hay ficha detallada para este juego (no está en la tienda de Steam).",
                "Keine Details für dieses Spiel (nicht im Steam-Shop).",
                "Brak szczegółów dla tej gry (nie ma jej w sklepie Steam)."
              )}
            </p>
          )}
        </div>

        {/* Side card */}
        <aside className="flex flex-col gap-5">
          <div className="rounded-2xl bg-zinc-900 px-5 py-3">
            {row(pick("Développeur", "Developer", "Desarrollador", "Entwickler", "Producent"), details?.developers.join(", "))}
            {row(pick("Éditeur", "Publisher", "Editor", "Publisher", "Wydawca"), details?.publishers.join(", "))}
            {row(pick("Sortie", "Release date", "Lanzamiento", "Erschienen", "Premiera"), details?.release_date)}
            {row(pick("Genres", "Genres", "Géneros", "Genres", "Gatunki"), details?.genres.join(", "))}
            {row("Metacritic", details?.metacritic_score ? String(details.metacritic_score) : null)}
            {row(pick("Version installée", "Installed version", "Versión instalada", "Installierte Version", "Zainstalowana wersja"), install?.build_id ? `Build ${install.build_id}` : null)}
            {row(pick("Dernière mise à jour", "Last updated", "Última actualización", "Zuletzt aktualisiert", "Ostatnia aktualizacja"), install?.last_updated ? dateFmt(install.last_updated) : null)}
            {row(pick("Taille", "Size", "Tamaño", "Größe", "Rozmiar"), (install?.size_on_disk ?? game.size_on_disk) > 0 ? formatSize(install?.size_on_disk ?? game.size_on_disk) : null)}
            {row(pick("Emplacement", "Location", "Ubicación", "Speicherort", "Lokalizacja"), install?.install_dir ?? game.install_dir)}
          </div>

          <DlssPanel game={game} storeAntiCheat={(details?.categories ?? []).some((c) => /anti-?cheat/i.test(c))} />

          {details?.categories && details.categories.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {details.categories.map((c) => (
                <span key={c} className="px-3 h-7 inline-flex items-center rounded-full bg-zinc-900 text-xs text-white/65">
                  {c}
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {game.source === "steam" && game.appid && (
              <button
                type="button"
                onClick={() => void api.openLink(`https://store.steampowered.com/app/${game.appid}`).catch(() => {})}
                className="h-9 px-4 rounded-full bg-zinc-900 hover:bg-zinc-800 inline-flex items-center gap-2 text-sm text-white/80 hover:text-white transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {pick("Page Steam", "Steam page", "Página de Steam", "Steam-Seite", "Strona Steam")}
              </button>
            )}
            {details?.website && (
              <button
                type="button"
                onClick={() => void api.openLink(details.website ?? "").catch(() => {})}
                className="h-9 px-4 rounded-full bg-zinc-900 hover:bg-zinc-800 inline-flex items-center gap-2 text-sm text-white/80 hover:text-white transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                {pick("Site officiel", "Official website", "Sitio oficial", "Offizielle Website", "Oficjalna strona")}
              </button>
            )}
          </div>
        </aside>
      </div>

      {/* Covers, background and logo from SteamGridDB, a link or a file */}
      {customizing && gameImageEditor && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-start justify-center overflow-y-auto p-8" onClick={() => setCustomizing(false)}>
          <div className="relative w-full max-w-5xl rounded-3xl bg-zinc-950 p-7 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setCustomizing(false)}
              aria-label={pick("Fermer", "Close", "Cerrar", "Schließen", "Zamknij")}
              className="absolute top-4 right-4 w-9 h-9 rounded-full bg-white/[0.08] hover:bg-white/[0.16] flex items-center justify-center text-white/80 transition"
            >
              <X className="w-4 h-4" />
            </button>
            {(() => {
              const Editor = gameImageEditor;
              return <Editor game={game} />;
            })()}
          </div>
        </div>
      )}

      {/* Screenshot viewer */}
      {shot && (
        <button
          type="button"
          onClick={() => setShot(null)}
          className="fixed inset-0 z-40 bg-black/90 flex items-center justify-center p-10 cursor-zoom-out"
        >
          <img src={resolveImageSrc(shot)} alt="" className="max-w-full max-h-full rounded-xl" />
        </button>
      )}
    </motion.section>
  );
}

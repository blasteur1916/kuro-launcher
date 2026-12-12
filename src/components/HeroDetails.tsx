import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Clock3,
  Download,
  FolderPlus,
  HardDrive,
  Info,
  Play,
  Square,
  Star,
  Timer,
} from "lucide-react";
import type { Game } from "../types";
import { useI18n } from "../lib/i18n";
import { usePlatformInfo } from "../lib/platformInfo";
import { PLATFORM_LABELS } from "../lib/platforms";
import { ProtonBadge } from "./ProtonBadge";
import {
  formatLastPlayed,
  formatPlaytime,
  formatSize,
  resolveImageSrc,
} from "../lib/tauri";

interface HeroDetailsProps {
  game: Game | null;
  launching: boolean;
  stopping: boolean;
  isRunning: boolean;
  justLaunched: boolean;
  onPlay: (game: Game) => void;
  onStop: (game: Game) => void;
  onToggleFavorite: (game: Game) => void;
  onOpenSettings: () => void;
  onOpenDetails?: (game: Game) => void;
}

export function HeroDetails({
  game,
  launching,
  stopping,
  isRunning,
  justLaunched,
  onPlay,
  onStop,
  onToggleFavorite,
  onOpenSettings,
  onOpenDetails,
}: HeroDetailsProps) {
  const { pick } = useI18n();
  const platformInfo = usePlatformInfo();
  const stores = (platformInfo?.launchers ?? ["steam"])
    .filter((l) => l !== "local")
    .map((l) => PLATFORM_LABELS[l])
    .join(", ");
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    setLogoError(false);
  }, [game?.id, game?.logo_url]);

  if (!game) {
    return (
      <div className="flex flex-col items-start justify-center max-w-lg z-10">
        <span className="px-3.5 py-1 rounded-full bg-white/15 text-xs font-medium text-white/85 mb-5">
          {pick("Bibliothèque vide", "Empty library", "Biblioteca vacía", "Leere Bibliothek")}
        </span>
        <h1 className="text-4xl font-bold tracking-tight text-white mb-3">
          {pick("Aucun jeu détecté", "No games detected", "No se detectaron juegos", "Keine Spiele erkannt")}
        </h1>
        <p className="text-sm text-white/70 leading-relaxed mb-7">
          {pick(
            `Aucun jeu installé (${stores}) n'a été trouvé automatiquement. Vous pouvez ajouter manuellement vos exécutables depuis les paramètres.`,
            `No installed games from ${stores} were detected automatically. You can add your executables manually in settings.`,
            `No se encontraron juegos instalados de ${stores} automáticamente. Puedes añadir tus ejecutables manualmente en ajustes.`,
            `Es wurden keine installierten Spiele von ${stores} gefunden. Du kannst Programme manuell in den Einstellungen hinzufügen.`
          )}
        </p>
        <button
          onClick={onOpenSettings}
          className="flex items-center gap-2.5 px-6 py-3 rounded-full bg-white text-zinc-950 font-semibold text-sm hover:bg-zinc-100 transition shadow-lg"
        >
          <FolderPlus className="w-4 h-4" strokeWidth={1.85} />
          <span>{pick("AJOUTER UN JEU (.EXE)", "ADD A GAME (.EXE)", "AÑADIR JUEGO (.EXE)", "SPIEL HINZUFÜGEN (.EXE)")}</span>
        </button>
      </div>
    );
  }

  const logoSrc = game.logo_url ? resolveImageSrc(game.logo_url) : "";
  const showLogo = Boolean(logoSrc) && !logoError;

  return (
    <AnimatePresence mode="wait">
      <motion.div
        key={game.id}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        className="flex flex-col items-start max-w-[560px] z-10"
      >
        {/* Large transparent game logo or clean fallback display title */}
        <div className="min-h-[96px] flex items-end mb-6 w-full">
          {showLogo ? (
            <img
              src={logoSrc}
              alt={game.name}
              onError={() => setLogoError(true)}
              className="max-h-[clamp(7rem,17vh,11rem)] max-w-[440px] w-auto object-contain object-left drop-shadow-[0_10px_24px_rgba(0,0,0,0.65)]"
            />
          ) : (
            <h1 className="text-[clamp(2.4rem,4vw,4rem)] font-extrabold tracking-tight text-white [text-shadow:0_4px_18px_rgba(0,0,0,0.75)] leading-tight py-1">
              {game.name}
            </h1>
          )}
        </div>

        {/* Quick info metadata */}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-white/75 mb-7 drop-shadow">
          <span className="font-semibold text-white">{PLATFORM_LABELS[game.source] ?? game.source}</span>
          <ProtonBadge game={game} />
          <span className="w-1 h-1 rounded-full bg-white/35" />
          {(game.source !== "local" || game.playtime_minutes > 0) && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <Timer className="w-3.5 h-3.5 text-white/70" strokeWidth={1.75} />
                {formatPlaytime(game.playtime_minutes)}
              </span>
              <span className="w-1 h-1 rounded-full bg-white/35" />
            </>
          )}
          <span className="inline-flex items-center gap-1.5">
            <Clock3 className="w-3.5 h-3.5 text-white/70" strokeWidth={1.75} />
            {formatLastPlayed(game.last_played)}
          </span>
          <span className="w-1 h-1 rounded-full bg-white/35" />
          <span className="inline-flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5 text-white/70" strokeWidth={1.75} />
            {formatSize(game.size_on_disk)}
          </span>
        </div>

        {/* Uninstalled Steam notice */}
        {game.source === "steam" && !game.install_dir && (
          <div className="mb-4 px-3.5 py-2 rounded-xl bg-amber-500/15 border border-amber-400/25 text-xs text-amber-200 flex items-center gap-2">
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span>
              {pick(
                "Jeu non téléchargé — installe-le via Steam pour pouvoir le lancer.",
                "Not downloaded — install this game on Steam before launching.",
                "Juego no descargado — instálalo en Steam para poder jugarlo.",
                "Nicht heruntergeladen — installiere das Spiel über Steam."
              )}
            </span>
          </div>
        )}

        {/* Sleek cohesive action pills (zero harsh red) */}
        <div className="flex items-center gap-3">
          {isRunning ? (
            <button
              data-pad-default
              onClick={() => onStop(game)}
              disabled={stopping}
              className="group inline-flex items-center gap-2.5 h-12 px-8 rounded-full bg-white/20 hover:bg-white/30 text-white font-bold text-[15px] shadow-[0_10px_30px_rgba(0,0,0,0.35)] active:scale-[0.98] transition disabled:opacity-70"
            >
              <Square className="w-3 h-3 fill-current rounded-[2px]" strokeWidth={2} />
              <span>
                {stopping
                  ? pick("Arrêt...", "Stopping...", "Deteniendo...", "Stoppt...")
                  : pick("Arrêter", "Stop", "Detener", "Stoppen")}
              </span>
            </button>
          ) : game.source === "steam" && !game.install_dir ? (
            <button
              data-pad-default
              onClick={() => onPlay(game)}
              disabled={launching}
              className="group inline-flex items-center gap-2.5 h-12 px-8 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 text-white font-bold text-[15px] shadow-[0_10px_30px_rgba(0,0,0,0.45)] active:scale-[0.98] transition disabled:opacity-70"
            >
              <Download className="w-4 h-4" strokeWidth={2} />
              <span>
                {pick("Installer sur Steam", "Install on Steam", "Instalar en Steam", "Auf Steam installieren")}
              </span>
            </button>
          ) : (
            <button
              data-pad-default
              onClick={() => onPlay(game)}
              disabled={launching}
              className="group inline-flex items-center gap-2.5 h-12 px-9 rounded-full bg-white text-zinc-950 font-bold text-[15px] shadow-[0_10px_30px_rgba(0,0,0,0.45)] hover:bg-zinc-100 active:scale-[0.98] transition disabled:opacity-70"
            >
              {justLaunched ? (
                <Check className="w-4 h-4" strokeWidth={2.2} />
              ) : (
                <Play className="w-4 h-4 fill-current" strokeWidth={1.8} />
              )}
              <span>
                {justLaunched
                  ? pick("Lancé", "Launched", "Iniciado", "Gestartet")
                  : launching
                    ? pick("Lancement...", "Launching...", "Iniciando...", "Startet...")
                    : pick("Jouer", "Play", "Jugar", "Spielen")}
              </span>
            </button>
          )}

          <button
            onClick={() => onToggleFavorite(game)}
            title={
              game.is_favorite
                ? pick("Retirer des favoris", "Remove from favorites", "Quitar de favoritos", "Aus Favoriten entfernen", "Usuń z ulubionych")
                : pick("Ajouter aux favoris", "Add to favorites", "Añadir a favoritos", "Zu Favoriten", "Dodaj do ulubionych")
            }
            className={`w-12 h-12 rounded-full inline-flex items-center justify-center transition active:scale-[0.96] ${
              game.is_favorite ? "bg-white/25" : "bg-black/45 hover:bg-white/20"
            }`}
          >
            <Star
              className={`w-[18px] h-[18px] ${game.is_favorite ? "fill-white text-white" : "text-white/85"}`}
              strokeWidth={1.85}
            />
          </button>
          {onOpenDetails && (
            <button
              onClick={() => onOpenDetails(game)}
              title={pick("Détails du jeu", "Game details", "Detalles del juego", "Spieldetails", "Szczegóły gry")}
              className="h-12 px-5 rounded-full inline-flex items-center gap-2 bg-black/45 hover:bg-white/20 text-sm font-semibold text-white transition active:scale-[0.96]"
            >
              <Info className="w-[18px] h-[18px]" strokeWidth={1.85} />
              {pick("Détails", "Details", "Detalles", "Details", "Szczegóły")}
            </button>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}

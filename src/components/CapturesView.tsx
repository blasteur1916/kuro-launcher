import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  Bookmark,
  Copy,
  FolderOpen,
  Link2,
  Loader2,
  Pin,
  Play,
  Scissors,
  Send,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import type { CaptureItem, ReplayStatus } from "../types";
import { dlog } from "../lib/debug";
import { OVERLAY_FADE } from "../lib/overlayMotion";
import { usePlatformInfo } from "../lib/platformInfo";
import { api, formatSize, resolveImageSrc } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { ClipIcon } from "./BrandLogo";
import { CustomVideoPlayer } from "./CustomVideoPlayer";

type CaptureFilter = "all" | "clip" | "auto" | "pinned" | "screenshot";

interface CapturesViewProps {
  captures: CaptureItem[];
  replayStatus: ReplayStatus;
  togglingReplay: boolean;
  savingClip: boolean;
  takingScreen: boolean;
  hasFriendsDock: boolean;
  hasDiscordWebhook: boolean;
  onToggleReplay: () => Promise<void>;
  /** Installs missing deps and restarts the replay buffer; rejects with the reason. */
  onRepairCapture: () => Promise<void>;
  onSaveClip: () => Promise<void>;
  onAddBookmark: () => Promise<void>;
  onTogglePin: (filename: string) => Promise<void>;
  onCopyCapture: (path: string) => Promise<void>;
  onSendToDiscord: (path: string) => Promise<void>;
  onTakeScreenshot: () => Promise<void>;
  onDeleteCapture: (path: string) => Promise<void>;
  /** Saves the [start, end] part of a clip as a new clip. */
  onTrimClip?: (path: string, startSec: number, endSec: number) => Promise<void>;
  /** Uploads a clip and copies a share link; resolves to the link. */
  onShareLink?: (path: string) => Promise<string | null>;
  onOpenFolder: () => Promise<void>;
  onOpenCaptureSettings: () => void;
  onClose: () => void;
}


function formatCaptureTime(unixSec: number, locale: string): string {
  if (!unixSec) return "";
  return new Date(unixSec * 1000).toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** "DDA+NVENC zero-copy" → "NVIDIA NVENC · GPU direct": the raw pipeline label is for logs. */
function friendlyEncoder(raw: string): { name: string; direct: boolean } {
  const u = raw.toUpperCase();
  const name = u.includes("NVENC")
    ? "NVIDIA NVENC"
    : u.includes("AMF")
      ? "AMD AMF"
      : u.includes("QSV")
        ? "Intel Quick Sync"
        : u.includes("VAAPI")
          ? "GPU (VAAPI)"
          : u.includes("X264")
          ? "CPU (x264)"
          : raw;
  const codec = u.includes("AV1") ? " AV1" : u.includes("HEVC") ? " HEVC" : "";
  return { name: name + codec, direct: u.includes("ZERO-COPY") };
}

// Thumbnails that already loaded once this session: skip the fade so reopening the view doesn't flash
const loadedThumbs = new Set<string>();

// WebKitGTK runs every <video> in its own GStreamer pipeline; a grid of them can
// kill the web process and blank the UI, so Linux never falls back to <video>.
const IS_LINUX = typeof navigator !== "undefined" && /Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);

function Thumb({ src, path, kind, id }: { src: string; path: string; kind: "clip" | "screenshot"; id: string }) {
  const [ready, setReady] = useState(() => loadedThumbs.has(src));
  // Clips: a cached JPEG still from the backend. "failed": no still could be made.
  const [still, setStill] = useState<string | "failed" | null>(null);
  const [visible, setVisible] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const startedAt = useRef(performance.now());
  const done = () => {
    if (!loadedThumbs.has(src)) {
      dlog("captures", `thumb loaded ${kind} ${id}`, {
        ms: Math.round(performance.now() - startedAt.current),
      });
    }
    loadedThumbs.add(src);
    setReady(true);
  };

  // Only ask for stills of clips that are on (or near) the screen.
  useEffect(() => {
    if (kind !== "clip" || visible) return;
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          io.disconnect();
        }
      },
      { rootMargin: "300px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [kind, visible]);

  useEffect(() => {
    if (kind !== "clip" || !visible) return;
    let alive = true;
    api
      .clipThumbnail(path)
      .then((p) => alive && setStill(resolveImageSrc(p)))
      .catch((err) => {
        dlog("captures", `clip still FAILED ${id}`, { err: String(err) });
        if (alive) setStill("failed");
      });
    return () => {
      alive = false;
    };
  }, [kind, visible, path, id]);

  const cls = `w-full h-full object-cover transition-[opacity,transform] duration-300 group-hover:scale-[1.04] ${
    ready ? "opacity-100" : "opacity-0"
  }`;
  if (kind === "screenshot") {
    return (
      <img src={src} alt={id} loading="lazy" decoding="async" onLoad={done} onError={() => dlog("captures", `thumb FAILED ${id}`, { src })} className={cls} />
    );
  }
  if (still && still !== "failed") {
    return <img src={still} alt={id} decoding="async" onLoad={done} className={cls} />;
  }
  if (still === "failed" && !IS_LINUX) {
    return (
      <video
        // #t=0.1 makes the engine decode and paint a real frame instead of a black box
        src={`${src}#t=0.1`}
        preload="metadata"
        muted
        onLoadedData={done}
        onError={() => dlog("captures", `thumb FAILED ${id}`, { src })}
        className={cls}
      />
    );
  }
  // Loading, or no still on Linux: a neutral tile instead of a <video>.
  return (
    <div ref={box} className="w-full h-full flex items-center justify-center bg-white/[0.04]">
      <ClipIcon className="w-7 h-7 text-white/25" />
    </div>
  );
}

function Kbd({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <kbd
      className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-medium ${
        dark ? "bg-zinc-950/10 text-zinc-950/70" : "bg-white/10 text-white/75"
      }`}
    >
      {children}
    </kbd>
  );
}

export function CapturesView({
  captures,
  replayStatus,
  togglingReplay,
  savingClip,
  takingScreen,
  hasDiscordWebhook,
  onToggleReplay,
  onRepairCapture,
  onSaveClip,
  onAddBookmark,
  onTogglePin,
  onCopyCapture,
  onSendToDiscord,
  onTakeScreenshot,
  onDeleteCapture,
  onTrimClip,
  onShareLink,
  onOpenFolder,
  onOpenCaptureSettings,
}: CapturesViewProps) {
  useEffect(() => {
    dlog("mount", "CapturesView mounted");
    return () => dlog("mount", "CapturesView unmounted");
  }, []);
  const { pick, locale } = useI18n();
  const platform = usePlatformInfo();
  const [repair, setRepair] = useState<"idle" | "busy" | { error: string }>("idle");
  const runRepair = async () => {
    setRepair("busy");
    try {
      await onRepairCapture();
      setRepair("idle");
    } catch (e) {
      setRepair({ error: String(e) });
    }
  };
  const repairLabel =
    repair === "busy"
      ? pick("Réparation…", "Repairing…", "Reparando…", "Repariere…", "Naprawianie…")
      : pick("Installer et réparer", "Install & repair", "Instalar y reparar", "Installieren & reparieren", "Zainstaluj i napraw");
  const [filter, setFilter] = useState<CaptureFilter>("all");
  const [gameFilter, setGameFilter] = useState<string>("ALL");
  const [previewItem, setPreviewItem] = useState<CaptureItem | null>(null);
  const [sendingPath, setSendingPath] = useState<string | null>(null);
  const [trimMode, setTrimMode] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [sharedLink, setSharedLink] = useState<string | null>(null);

  useEffect(() => {
    setTrimMode(false);
    setSharedLink(null);
  }, [previewItem?.path]);

  const handleSendDiscordClick = async (path: string) => {
    setSendingPath(path);
    try {
      await onSendToDiscord(path);
    } finally {
      setSendingPath((cur) => (cur === path ? null : cur));
    }
  };

  useEffect(() => {
    if (!previewItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setPreviewItem(null);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [previewItem]);

  const gameNames = useMemo(() => {
    const set = new Set<string>();
    for (const c of captures) {
      if (c.game_name) set.add(c.game_name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [captures]);

  const filtered = useMemo(() => {
    return captures.filter((c) => {
      if (gameFilter !== "ALL" && c.game_name !== gameFilter) return false;
      if (filter === "auto") return c.auto_captured;
      if (filter === "pinned") return c.pinned;
      if (filter === "clip" || filter === "screenshot") return c.kind === filter;
      return true;
    });
  }, [captures, filter, gameFilter]);

  // Newest first, grouped by calendar day.
  const groups = useMemo(() => {
    const dayKey = (unix: number) => {
      const d = new Date(unix * 1000);
      return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    };
    const today = dayKey(Date.now() / 1000);
    const yesterday = today - 86_400_000;
    const map = new Map<number, CaptureItem[]>();
    for (const c of [...filtered].sort((a, b) => b.created_at - a.created_at)) {
      const k = dayKey(c.created_at);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(c);
    }
    return Array.from(map.entries()).map(([k, items]) => ({
      key: k,
      label:
        k === today
          ? pick("Aujourd'hui", "Today", "Hoy", "Heute", "Dzisiaj")
          : k === yesterday
            ? pick("Hier", "Yesterday", "Ayer", "Gestern", "Wczoraj")
            : new Date(k).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long" }),
      items,
    }));
  }, [filtered, locale, pick]);

  const filters: { id: CaptureFilter; label: string; count: number }[] = [
    { id: "all", label: pick("Tout", "All", "Todo", "Alle", "Wszystko"), count: captures.length },
    { id: "clip", label: "Clips", count: captures.filter((c) => c.kind === "clip").length },
    { id: "auto", label: "Auto", count: captures.filter((c) => c.auto_captured).length },
    { id: "pinned", label: pick("Épinglés", "Pinned", "Fijados", "Angeheftet", "Przypięte"), count: captures.filter((c) => c.pinned).length },
    { id: "screenshot", label: pick("Screens", "Shots", "Capturas", "Shots", "Zrzuty"), count: captures.filter((c) => c.kind === "screenshot").length },
  ];

  const encoder = friendlyEncoder(replayStatus.encoder || "");


  const chip = (active: boolean) =>
    `h-8 px-3.5 rounded-full text-xs font-semibold whitespace-nowrap transition shrink-0 ${
      active ? "bg-accent text-zinc-950" : "bg-black/50 text-white/70 hover:text-white hover:bg-black/70"
    }`;
  const totalSize = captures.reduce((s, c) => s + c.size_bytes, 0);
  const bufferPct = replayStatus.replay_duration > 0
    ? Math.min(100, ((replayStatus.buffered_secs ?? 0) / replayStatus.replay_duration) * 100)
    : 0;

  return (
    <motion.section
      data-pad-scope
      variants={OVERLAY_FADE}
      initial="hidden"
      animate={previewItem ? "preview" : "shown"}
      exit="leave"
      className={`fixed inset-0 z-20 flex flex-col bg-zinc-950 pt-[84px] overflow-hidden ${
        previewItem ? "pointer-events-none" : ""
      }`}
    >
      <div className="relative flex flex-col flex-1 min-h-0">
        <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar px-[4vw] pb-10">
          {/* Page title */}
          <div className="pt-[4vh] pb-6">
            <h2 className="text-[2.6rem] font-extrabold leading-none tracking-tight text-white">
              {pick("Clips", "Clips", "Clips", "Clips", "Klipy")}
            </h2>
            <p className="mt-2 text-sm text-white/45 tabular-nums">
              {captures.length} {pick("captures", "captures", "capturas", "Aufnahmen", "nagrań")} · {formatSize(totalSize)}
            </p>
          </div>

          {/* Recording needs ffmpeg: offer to install it */}
          {platform && !platform.ffmpeg && (
            <div className="mb-6 rounded-2xl bg-zinc-900 px-6 py-5 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-white">
                  {pick("FFmpeg manquant", "FFmpeg is missing", "Falta FFmpeg", "FFmpeg fehlt", "Brak FFmpeg")}
                </p>
                <p className="mt-1 text-xs text-white/50 leading-relaxed">
                  {typeof repair === "object"
                    ? repair.error
                    : pick(
                          "Kuro en a besoin pour enregistrer des clips et des captures.",
                          "Kuro needs it to record clips and screenshots.",
                          "Kuro lo necesita para grabar clips y capturas.",
                          "Kuro braucht es für Clips und Screenshots.",
                          "Kuro potrzebuje go do nagrywania klipów i zrzutów.",
                        )}
                </p>
              </div>
              <button
                type="button"
                disabled={repair === "busy"}
                onClick={() => void runRepair()}
                className="h-10 px-5 rounded-full bg-white text-zinc-950 text-sm font-semibold disabled:opacity-60"
              >
                {repairLabel}
              </button>
            </div>
          )}

          {/* Replay is always on: the bar only shows up when it stopped */}
          {platform?.replay_capture && !replayStatus.active && (
            <div className="rounded-2xl bg-zinc-900 px-6 py-5 flex flex-wrap items-center gap-x-8 gap-y-4">
              <div className="flex items-center gap-4 min-w-0">
                <div className="relative w-11 h-11 shrink-0">
                  <svg viewBox="0 0 44 44" className="w-11 h-11 -rotate-90">
                    <circle cx="22" cy="22" r="19" fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="3" />
                    {replayStatus.active && (
                      <circle
                        cx="22"
                        cy="22"
                        r="19"
                        fill="none"
                        stroke="white"
                        strokeWidth="3"
                        strokeLinecap="round"
                        strokeDasharray={`${(bufferPct / 100) * 119.4} 119.4`}
                        className="transition-[stroke-dasharray] duration-700"
                      />
                    )}
                  </svg>
                  <span
                    className={`absolute inset-0 m-auto w-2.5 h-2.5 rounded-full ${
                      replayStatus.active ? "bg-red-500 animate-pulse" : "bg-white/25"
                    }`}
                  />
                </div>
                <div className="min-w-0">
                  <div className="text-[15px] font-semibold text-white">
                    {replayStatus.active
                      ? pick(
                          `Replay actif · ${replayStatus.buffered_secs ?? 0} / ${replayStatus.replay_duration} s`,
                          `Replay on · ${replayStatus.buffered_secs ?? 0} / ${replayStatus.replay_duration} s`,
                          `Replay activo · ${replayStatus.buffered_secs ?? 0} / ${replayStatus.replay_duration} s`,
                          `Replay aktiv · ${replayStatus.buffered_secs ?? 0} / ${replayStatus.replay_duration} s`,
                          `Replay włączony · ${replayStatus.buffered_secs ?? 0} / ${replayStatus.replay_duration} s`
                        )
                      : pick("Replay désactivé", "Replay off", "Replay desactivado", "Replay aus", "Replay wyłączony")}
                  </div>
                  <div className="mt-0.5 text-xs text-white/45 truncate">
                    {replayStatus.active
                      ? [
                          `${encoder.name}${encoder.direct ? ` · ${pick("GPU direct", "GPU direct", "GPU directo", "GPU direkt", "GPU direct")}` : ""}`,
                          `${replayStatus.fps} fps`,
                          replayStatus.audio_active
                            ? pick("son du jeu", "game audio", "audio del juego", "Spielaudio", "dźwięk gry")
                            : pick("sans son", "no audio", "sin audio", "kein Ton", "bez dźwięku"),
                          replayStatus.mic_active ? pick("micro", "mic", "micro", "Mikro", "mikrofon") : null,
                          replayStatus.active_game,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : replayStatus.ffmpeg_available
                        ? pick(
                            `Garde les ${replayStatus.replay_duration} dernières secondes prêtes à clipper.`,
                            `Keeps the last ${replayStatus.replay_duration} seconds ready to clip.`,
                            `Guarda los últimos ${replayStatus.replay_duration} segundos listos.`,
                            `Hält die letzten ${replayStatus.replay_duration} Sekunden bereit.`,
                            `Trzyma ostatnie ${replayStatus.replay_duration} s gotowe.`
                          )
                        : pick("FFmpeg est requis pour le replay.", "FFmpeg is required for replay.", "Se requiere FFmpeg.", "FFmpeg wird benötigt.", "Wymagany jest FFmpeg.")}
                  </div>
                  {(typeof repair === "object" || replayStatus.last_error) && (
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-white/55">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{typeof repair === "object" ? repair.error : replayStatus.last_error}</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="ml-auto flex flex-wrap items-center gap-2">
                {replayStatus.active && (
                  <button
                    onClick={() => void onAddBookmark()}
                    className="h-9 px-3.5 rounded-full text-sm font-medium text-white/70 hover:text-white hover:bg-white/[0.07] inline-flex items-center gap-2 transition"
                  >
                    {pick("Marqueur", "Bookmark", "Marcador", "Marker", "Znacznik")}
                    {replayStatus.bookmark_hotkey && <Kbd>{replayStatus.bookmark_hotkey}</Kbd>}
                  </button>
                )}
                {platform?.screenshot && (
                  <button
                    onClick={() => void onTakeScreenshot()}
                    disabled={takingScreen}
                    className="h-9 px-3.5 rounded-full text-sm font-medium text-white/70 hover:text-white hover:bg-white/[0.07] inline-flex items-center gap-2 transition disabled:opacity-40"
                  >
                    {pick("Screenshot", "Screenshot", "Captura", "Screenshot", "Zrzut")}
                    {replayStatus.screenshot_hotkey && <Kbd>{replayStatus.screenshot_hotkey}</Kbd>}
                  </button>
                )}
                {!replayStatus.active && (replayStatus.last_error || !replayStatus.ffmpeg_available) && (
                  <button
                    type="button"
                    disabled={repair === "busy" || togglingReplay}
                    onClick={() => void runRepair()}
                    className="h-9 px-4 rounded-full text-sm font-semibold text-white bg-white/[0.08] hover:bg-white/[0.14] transition disabled:opacity-40"
                  >
                    {repairLabel}
                  </button>
                )}
                {!replayStatus.active && (
                  <button
                    type="button"
                    disabled={togglingReplay || !replayStatus.ffmpeg_available}
                    onClick={() => void onToggleReplay()}
                    className="h-9 px-4 rounded-full bg-white text-zinc-950 text-sm font-semibold hover:bg-zinc-200 transition disabled:opacity-40"
                  >
                    {pick("Relancer", "Restart", "Reiniciar", "Neu starten", "Uruchom ponownie")}
                  </button>
                )}
                {replayStatus.active && (
                  <button
                    onClick={() => void onSaveClip()}
                    disabled={savingClip}
                    className="h-9 px-5 rounded-full bg-white text-zinc-950 inline-flex items-center gap-2 text-sm font-bold hover:bg-zinc-200 transition disabled:opacity-40"
                  >
                    {savingClip ? pick("Export…", "Saving…", "Guardando…", "Speichern…", "Zapisywanie…") : "Clip"}
                    {replayStatus.clip_hotkey && <Kbd dark>{replayStatus.clip_hotkey}</Kbd>}
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Filters as one row of chips */}
          <div className="pt-6 pb-3 flex items-start gap-3">
            <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
              {filters.map((f) => (
                <button key={f.id} type="button" role="tab" aria-selected={filter === f.id} onClick={() => setFilter(f.id)} className={chip(filter === f.id)}>
                  {f.label}
                  <span className="ml-1.5 tabular-nums opacity-50">{f.count}</span>
                </button>
              ))}
              {gameNames.length > 1 && <span className="w-px h-5 bg-white/15 mx-1.5 shrink-0" />}
              {gameNames.length > 1 &&
                gameNames.map((g) => (
                  <button key={g} type="button" onClick={() => setGameFilter(gameFilter === g ? "ALL" : g)} className={chip(gameFilter === g)}>
                    {g}
                  </button>
                ))}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={onOpenCaptureSettings}
                title={pick("Paramètres de capture", "Capture settings", "Ajustes de captura", "Aufnahme-Einstellungen", "Ustawienia nagrywania")}
                className="w-9 h-9 rounded-full bg-black/50 text-white/60 hover:text-white flex items-center justify-center transition"
              >
                <SlidersHorizontal className="w-4 h-4" strokeWidth={1.75} />
              </button>
              <button
                onClick={() => void onOpenFolder()}
                title={pick("Ouvrir le dossier", "Open folder", "Abrir carpeta", "Ordner öffnen", "Otwórz folder")}
                className="w-9 h-9 rounded-full bg-black/50 text-white/60 hover:text-white flex items-center justify-center transition"
              >
                <FolderOpen className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <div className="pt-4">
          {filtered.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center gap-3">
              <div className="w-14 h-14 rounded-2xl bg-white/[0.05] flex items-center justify-center">
                <ClipIcon className="w-6 h-6 text-white/35" />
              </div>
              <p className="text-sm font-medium text-white/75">
                {pick("Aucune capture ici pour l'instant", "Nothing here yet", "Aún no hay nada aquí", "Noch nichts hier", "Jeszcze nic tu nie ma")}
              </p>
              <p className="text-xs text-white/45 max-w-md leading-relaxed">
                <Kbd>{replayStatus.clip_hotkey || "F9"}</Kbd>{" "}
                {pick("clip", "clip", "clip", "Clip", "klip")} ·{" "}
                <Kbd>{replayStatus.screenshot_hotkey || "F8"}</Kbd>{" "}
                {pick("screenshot", "screenshot", "captura", "Screenshot", "zrzut")} ·{" "}
                <Kbd>{replayStatus.bookmark_hotkey || "F10"}</Kbd>{" "}
                {pick("marqueur", "bookmark", "marcador", "Markierung", "znacznik")}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-7 pb-4">
              {groups.map((group) => (
                <section key={group.key}>
                  <h3 className="mb-3 text-base font-semibold text-white/85 first-letter:uppercase">
                    {group.label}
                    <span className="ml-2 text-sm font-medium text-white/35 tabular-nums">{group.items.length}</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-6">
                    {group.items.map((item) => (
                      <CaptureCard
                        key={item.id}
                        item={item}
                        locale={locale}
                        sending={sendingPath === item.path}
                        hasDiscordWebhook={hasDiscordWebhook}
                        onOpen={() => setPreviewItem(item)}
                        onTogglePin={() => void onTogglePin(item.filename)}
                        onCopy={() => void onCopyCapture(item.path)}
                        onSend={() => void handleSendDiscordClick(item.path)}
                        onDelete={() => void onDeleteCapture(item.path)}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
          </div>
        </div>
      </div>

      {/* Full-view lightbox */}
      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {previewItem && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.16 }}
                onClick={() => setPreviewItem(null)}
                className="fixed inset-0 z-[100] bg-black/75 flex items-center justify-center p-6 text-white select-none"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="fixed top-4 left-6 right-5 z-20 flex items-center justify-between gap-4"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate">
                      {previewItem.custom_title || previewItem.game_name || (previewItem.kind === "clip" ? "Clip" : "Screenshot")}
                    </div>
                    <div className="text-[11px] text-white/50">
                      {previewItem.trigger_label ? `${previewItem.trigger_label} · ` : ""}
                      {new Date(previewItem.created_at * 1000).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                      {` · ${formatSize(previewItem.size_bytes)}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {sharedLink && (
                      <span className="hidden md:inline text-[11px] text-white/55 truncate max-w-[220px]" title={sharedLink}>
                        {pick("Lien copié", "Link copied", "Enlace copiado", "Link kopiert", "Link skopiowany")} · {sharedLink.replace(/^https?:\/\//, "")}
                      </span>
                    )}
                    {previewItem.kind !== "screenshot" && onTrimClip && (
                      <button
                        type="button"
                        onClick={() => setTrimMode((t) => !t)}
                        title={pick("Découper le clip", "Trim the clip", "Recortar el clip", "Clip zuschneiden", "Przytnij klip")}
                        className={`h-10 px-3.5 rounded-full inline-flex items-center gap-1.5 text-xs font-medium transition ${
                          trimMode ? "bg-accent text-zinc-950" : "bg-white/[0.08] hover:bg-white/[0.16] text-white/85 hover:text-white"
                        }`}
                      >
                        <Scissors className="w-4 h-4" strokeWidth={1.85} />
                        {pick("Découper", "Trim", "Recortar", "Schneiden", "Przytnij")}
                      </button>
                    )}
                    {onShareLink && (
                      <button
                        type="button"
                        disabled={sharing}
                        onClick={async () => {
                          setSharing(true);
                          try {
                            setSharedLink(await onShareLink(previewItem.path));
                          } finally {
                            setSharing(false);
                          }
                        }}
                        title={pick("Créer un lien de partage (copié)", "Create a share link (copied)", "Crear un enlace (copiado)", "Freigabelink erstellen (kopiert)", "Utwórz link (skopiowany)")}
                        className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.16] flex items-center justify-center text-white/85 hover:text-white transition disabled:opacity-50"
                      >
                        {sharing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" strokeWidth={1.85} />}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void onCopyCapture(previewItem.path)}
                      title={pick("Copier (Ctrl+V sur Discord)", "Copy (Ctrl+V on Discord)", "Copiar (Ctrl+V en Discord)", "Kopieren (Strg+V in Discord)", "Kopiuj (Ctrl+V w Discord)")}
                      className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.16] flex items-center justify-center text-white/85 hover:text-white transition"
                    >
                      <Copy className="w-4 h-4" strokeWidth={1.85} />
                    </button>
                    <button
                      type="button"
                      disabled={sendingPath === previewItem.path}
                      onClick={() => void handleSendDiscordClick(previewItem.path)}
                      title={hasDiscordWebhook ? pick("Envoyer sur Discord", "Send to Discord", "Enviar a Discord", "An Discord senden", "Wyślij na Discord") : pick("Configurer le Webhook Discord", "Configure Discord Webhook", "Configurar Webhook de Discord", "Discord-Webhook konfigurieren", "Skonfiguruj webhook Discord")}
                      className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-white/[0.16] flex items-center justify-center text-white/85 hover:text-white transition disabled:opacity-50"
                    >
                      {sendingPath === previewItem.path ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" strokeWidth={1.85} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const p = previewItem.path;
                        setPreviewItem(null);
                        void onDeleteCapture(p);
                      }}
                      title={pick("Supprimer", "Delete", "Eliminar", "Löschen", "Usuń")}
                      className="w-10 h-10 rounded-full bg-white/[0.08] hover:bg-red-500/25 flex items-center justify-center text-white/85 hover:text-red-200 transition"
                    >
                      <Trash2 className="w-4 h-4" strokeWidth={1.85} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewItem(null)}
                      title={pick("Fermer (Échap)", "Close (Esc)", "Cerrar (Esc)", "Schließen (Esc)", "Zamknij (Esc)")}
                      className="w-10 h-10 rounded-full bg-white text-zinc-950 flex items-center justify-center transition hover:bg-zinc-200"
                    >
                      <X className="w-4 h-4" strokeWidth={2} />
                    </button>
                  </div>
                </div>

                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-6xl h-full max-h-[84vh] mt-10 flex flex-col"
                >
                  {previewItem.kind === "screenshot" ? (
                    <div className="flex-1 min-h-0 rounded-2xl overflow-hidden bg-black/50 ring-1 ring-white/[0.1] flex items-center justify-center shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
                      <img
                        src={resolveImageSrc(previewItem.path)}
                        alt={previewItem.filename}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>
                  ) : (
                    <CustomVideoPlayer
                      src={resolveImageSrc(previewItem.path)}
                      markers={previewItem.markers}
                      loop={false}
                      trimMode={trimMode}
                      onTrimModeChange={setTrimMode}
                      onTrimClip={
                        onTrimClip
                          ? async (start, end) => {
                              await onTrimClip(previewItem.path, start, end);
                              setTrimMode(false);
                            }
                          : undefined
                      }
                    />
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </motion.section>
  );
}

function CaptureCard({
  item,
  locale,
  sending,
  hasDiscordWebhook,
  onOpen,
  onTogglePin,
  onCopy,
  onSend,
  onDelete,
}: {
  item: CaptureItem;
  locale: string;
  sending: boolean;
  hasDiscordWebhook: boolean;
  onOpen: () => void;
  onTogglePin: () => void;
  onCopy: () => void;
  onSend: () => void;
  onDelete: () => void;
}) {
  const { pick } = useI18n();
  const isShot = item.kind === "screenshot";
  const title = item.custom_title || item.game_name || (isShot ? "Screenshot" : "Clip");
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    fn();
  };
  const action =
    "w-8 h-8 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/15 transition";

  return (
    <div onClick={onOpen} className="group cursor-pointer flex flex-col">
      <div className="relative aspect-video rounded-2xl overflow-hidden bg-zinc-900 ring-1 ring-white/[0.06] group-hover:ring-white/20 transition">
        <Thumb src={resolveImageSrc(item.path)} path={item.path} kind={isShot ? "screenshot" : "clip"} id={item.filename} />
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/20 opacity-70 group-hover:opacity-100 transition-opacity" />

        {/* Type badge */}
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
          {item.auto_captured ? (
            <span className="px-2 py-1 rounded-md bg-black/60 text-[10px] font-semibold text-white">
              {item.trigger_label || "Auto"}
            </span>
          ) : (
            <span className="px-2 py-1 rounded-md bg-black/60 text-[10px] font-medium text-white/75">
              {isShot ? pick("Screen", "Shot", "Captura", "Shot", "Zrzut") : "Clip"}
            </span>
          )}
          {item.pinned && (
            <span className="w-6 h-6 rounded-md bg-black/60 flex items-center justify-center text-white">
              <Pin className="w-3 h-3" strokeWidth={2} />
            </span>
          )}
        </div>

        {!isShot && (
          <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
            <span className="w-12 h-12 rounded-full bg-white/95 text-zinc-950 flex items-center justify-center shadow-xl">
              <Play className="w-5 h-5 fill-current ml-0.5" />
            </span>
          </div>
        )}

        {item.markers && item.markers.length > 0 && (
          <span className="absolute bottom-2.5 left-2.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/55 text-[10px] font-medium text-white/85">
            <Bookmark className="w-2.5 h-2.5" />
            {item.markers.length}
          </span>
        )}

        {/* Hover actions */}
        <div className="absolute bottom-2 right-2 flex items-center gap-0.5 p-0.5 rounded-full bg-black/60 opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition">
          <button
            onClick={stop(onTogglePin)}
            title={item.pinned ? pick("Désépingler", "Unpin", "Desfijar", "Lösen", "Odepnij") : pick("Épingler (jamais supprimé auto)", "Pin (never auto-deleted)", "Fijar (nunca se borra)", "Anheften (nie auto-gelöscht)", "Przypnij (nigdy nie usuwany)")}
            className={`${action} ${item.pinned ? "text-white" : ""}`}
          >
            <Pin className={`w-3.5 h-3.5 ${item.pinned ? "fill-current" : ""}`} strokeWidth={1.9} />
          </button>
          <button
            onClick={stop(onCopy)}
            title={pick("Copier (Ctrl+V sur Discord)", "Copy (Ctrl+V on Discord)", "Copiar (Ctrl+V en Discord)", "Kopieren (Strg+V in Discord)", "Kopiuj (Ctrl+V w Discord)")}
            className={action}
          >
            <Copy className="w-3.5 h-3.5" strokeWidth={1.8} />
          </button>
          <button
            onClick={stop(onSend)}
            disabled={sending}
            title={hasDiscordWebhook ? pick("Envoyer sur Discord", "Send to Discord", "Enviar a Discord", "An Discord senden", "Wyślij na Discord") : pick("Configurer le Webhook Discord", "Configure Discord Webhook", "Configurar Webhook de Discord", "Discord-Webhook konfigurieren", "Skonfiguruj webhook Discord")}
            className={action}
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" strokeWidth={1.8} />}
          </button>
          <button
            onClick={stop(onDelete)}
            title={pick("Supprimer", "Delete", "Eliminar", "Löschen", "Usuń")}
            className={`${action} hover:!bg-red-500/30 hover:!text-red-100`}
          >
            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.8} />
          </button>
        </div>
      </div>

      <div className="mt-2.5 px-0.5 flex items-baseline justify-between gap-2">
        <span className="text-sm font-medium text-white/90 truncate">{title}</span>
        <span className="text-[11px] text-white/40 tabular-nums shrink-0">
          {formatCaptureTime(item.created_at, locale)} · {formatSize(item.size_bytes)}
        </span>
      </div>
    </div>
  );
}

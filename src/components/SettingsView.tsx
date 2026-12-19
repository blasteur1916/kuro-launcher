import { useEffect, useRef, useState } from "react";
import type { UiDesign } from "../lib/uiDesign";
import { DesignPicker } from "./DesignPicker";
import { AnimatePresence, motion } from "framer-motion";
import { open } from "@tauri-apps/plugin-dialog";
import { LauncherDiagnosticsPanel } from "./LauncherDiagnosticsPanel";
import {
  Activity,
  Check,
  Gauge,
  HardDrive,
  Palette,
  Puzzle,
  Settings2,
  Trophy,
  Video,
  FolderOpen,
  Keyboard,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import type {
  AccentPalette,
  AppSettings,
  BoostPreset,
  BoostSettings,
  BoostStatus,
  CaptureSettings,
  DiscordRpcStatus,
  Game,
  GameSource,
  HeroVignette,
  LauncherPreferences,
  LibrarySortMode,
  OverlayPosition,
  PlaytimeAnalytics,
  SteamProfile,
  VideoCodec,
} from "../types";
import { api } from "../lib/tauri";
import { dlog } from "../lib/debug";
import { OVERLAY_FADE } from "../lib/overlayMotion";
import { LANGUAGE_OPTIONS, useI18n } from "../lib/i18n";
import { PLATFORM_LABELS, PLATFORM_ORDER } from "../lib/platforms";
import { refreshPlatformInfo, usePlatformInfo } from "../lib/platformInfo";
import { useDevTheme } from "../themes/DevThemeContext";
import { ThemeList } from "../themes/ThemePicker";
import { usePluginRegistry } from "../plugins/host";
import { ActivityHeatmap } from "./ActivityHeatmap";
import { PluginsPanel } from "./PluginsPanel";
import { GamepadSettingsCard } from "./GamepadSettingsCard";
import { UpdaterSettingsCard } from "./UpdaterSettingsCard";
import { BoostPanel } from "./BoostPanel";
import { AchievementsPanel } from "./AchievementsPanel";
import { StreamableCard } from "./StreamableCard";
import { isCustomColor } from "../lib/palette";
import { PcGamesCard } from "./PcGamesCard";
import { RobloxGamesCard } from "./RobloxGamesCard";
import { useWineRunners, WineRunnerSelect } from "./WineRunnerSelect";
import { FpsTestCard } from "./FpsTestCard";
import { Dlss5Card } from "./DlssPanel";
import {
  ActivityKpiGrid,
  ActivityPerformanceGauge,
  MonthlyWrappedCard,
  PerGameInteractiveChart,
  PlaytimeByHourHeatmap,
  RecentSessionsList,
  StorageBreakdownDonut,
} from "./StatsCharts";

export type SettingsTab =
  | "activity"
  | "achievements"
  | "captures"
  | "boost"
  | "local"
  | "plugins"
  | "appearance"
  | "system";

const TAB_ICONS: Record<SettingsTab, typeof Activity> = {
  activity: Activity,
  achievements: Trophy,
  captures: Video,
  boost: Gauge,
  local: HardDrive,
  plugins: Puzzle,
  appearance: Palette,
  system: Settings2,
};

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "activity", label: "Activité" },
  { id: "achievements", label: "Succès" },
  { id: "captures", label: "Captures" },
  { id: "boost", label: "Performance" },
  { id: "local", label: "Jeux locaux" },
  { id: "plugins", label: "Plugins" },
  { id: "appearance", label: "Apparence" },
  { id: "system", label: "Système" },
];

const DEFAULT_BOOST_SETTINGS: BoostSettings = {
  profile: "competitive",
  realtime_boost: true,
  auto_boost_on_launch: true,
  high_performance_power: true,
  high_cpu_priority: true,
  cpu_sets_optimization: true,
  eco_qos_background: true,
  pro_balance_dynamic: true,
  high_res_timer: true,
  directx_gpu_optimizations: true,
  trim_ram_on_launch: true,
  throttle_background_apps: true,
  enable_windows_game_mode: true,
  disable_game_dvr: false,
  disable_mouse_accel: false,
};

/** Any color: opens the system color picker, saves once the choice is made. */
function CustomColorButton({ value, label, onPick }: { value: string | null; label: string; onPick: (hex: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    // "change" fires when the picker closes; "input" would fire on every drag.
    const onChange = () => onPick(el.value);
    el.addEventListener("change", onChange);
    return () => el.removeEventListener("change", onChange);
  }, [onPick]);
  const on = value !== null;
  return (
    <label
      className={`relative flex items-center gap-2.5 rounded-xl p-2 pr-3 text-xs font-semibold cursor-pointer transition ${
        on ? "bg-white/15 ring-1 ring-white/70 text-white" : "bg-white/[0.05] text-white/70 hover:bg-white/10"
      }`}
    >
      <span
        className="h-7 w-7 flex-none rounded-lg"
        style={{ background: value ?? "conic-gradient(#f87171, #fbbf24, #4ade80, #38bdf8, #a78bfa, #f472b6, #f87171)" }}
      />
      <span>{label}</span>
      {on && <Check className="w-3.5 h-3.5 ml-auto" />}
      <input ref={input} type="color" defaultValue={value ?? "#8b5cf6"} className="absolute inset-0 opacity-0 cursor-pointer" />
    </label>
  );
}

const PALETTES: { id: AccentPalette; label: string; sw: string[] }[] = [
  { id: "mono", label: "Mono", sw: ["#121212", "#ffffff", "#d4d4d8", "#71717a"] },
  { id: "ocean", label: "Ocean", sw: ["#173f5f", "#56a3d9", "#9cd3f8", "#8fc6d6"] },
  { id: "sage", label: "Sage", sw: ["#1f4b38", "#2f6b4f", "#96dbb6", "#ece2a8"] },
  { id: "amber", label: "Amber", sw: ["#664410", "#9c6818", "#d69429", "#f6c96c"] },
];


export function CorbelSwitch({
  on,
  onChange,
  label,
}: {
  on: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`relative inline-flex h-7 w-12 flex-none items-center rounded-full p-[3px] transition-colors duration-300 ${
        on ? "bg-white" : "bg-white/20"
      }`}
    >
      <motion.span
        aria-hidden="true"
        className={`block h-[22px] w-[22px] rounded-full shadow-sm ${
          on ? "bg-zinc-950" : "bg-white"
        }`}
        initial={false}
        animate={{ x: on ? 20 : 0 }}
        transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      />
    </button>
  );
}

function formatKeyEventToShortcut(e: KeyboardEvent): string | null {
  const ignored = new Set(["Control", "Shift", "Alt", "Meta", "OS"]);
  if (ignored.has(e.key)) return null;

  const mods: string[] = [];
  if (e.ctrlKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");

  let key = e.key;
  if (key === " ") key = "Space";
  else if (key.length === 1) key = key.toUpperCase();
  else if (/^f\d+$/i.test(key)) key = key.toUpperCase();

  return [...mods, key].join("+");
}

function HotkeyRecorder({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description: string;
  value: string;
  onChange: (next: string) => void;
}) {
  const { pick } = useI18n();
  const [listening, setListening] = useState(false);

  useEffect(() => {
    if (!listening) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") {
        setListening(false);
        return;
      }
      const shortcut = formatKeyEventToShortcut(e);
      if (shortcut) {
        setListening(false);
        onChange(shortcut);
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [listening, onChange]);

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div>
        <div className="text-sm font-semibold text-white">{label}</div>
        <div className="text-xs text-white/50 mt-0.5">{description}</div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setListening((v) => !v)}
          className={`inline-flex items-center gap-2 px-4 h-9 rounded-full text-xs font-mono font-semibold transition ${
            listening
              ? "bg-accent text-zinc-950 animate-pulse"
              : "bg-white/[0.08] hover:bg-white/[0.15] text-white"
          }`}
        >
          <Keyboard className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span>{listening ? "..." : value || "—"}</span>
        </button>

        {value && !listening && (
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label={pick("Effacer le raccourci", "Clear hotkey", "Borrar atajo", "Tastenkürzel löschen", "Wyczyść skrót")}
            className="w-8 h-8 rounded-full flex items-center justify-center text-white/45 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

interface SettingsViewProps {
  settings: AppSettings;
  analytics: PlaytimeAnalytics;
  initialTab?: SettingsTab;
  games: Game[];
  /** Installed games plus played-but-uninstalled Steam games, for playtime stats. */
  activityGames: Game[];
  steamPath: string | null;
  epicPath: string | null;
  profile: SteamProfile | null;
  hasFriendsDock: boolean;
  onUpdatePreferences: (patch: Partial<LauncherPreferences>) => Promise<void>;
  onUpdateCaptureSettings: (capture: CaptureSettings) => Promise<void>;
  onUpdateBoostSettings: (boost: BoostSettings) => Promise<void>;
  onApplyBoostPreset: (preset: BoostPreset) => Promise<void>;
  onUpdateGamepadSettings: (enabled: boolean, homeShortcut: boolean) => Promise<void>;
  onUpdateDiscordSettings: (
    enabled: boolean,
    clientId: string,
    webhookUrl: string
  ) => Promise<void>;
  onResetCustomHeroes: () => Promise<void>;
  onUpdateStreamable: (email: string, password: string | null) => Promise<void>;
  onRefreshBoostStatus?: () => void;
  onAddCustomGame: (
    name: string,
    exePath: string,
    heroUrl?: string,
    coverUrl?: string
  ) => Promise<void>;
  onRemoveCustomGame: (gameId: string) => Promise<void>;
  onRescanSteam: () => void;
  onSettingsChanged: (settings: AppSettings) => void;
  onClose: () => void;
  uiDesign?: UiDesign;
  onChangeUiDesign?: (design: UiDesign) => void;
}

export function SettingsView({
  settings,
  analytics,
  initialTab = "activity",
  games,
  activityGames,
  steamPath,
  epicPath,
  profile,
  onUpdatePreferences,
  onUpdateCaptureSettings,
  onUpdateBoostSettings,
  onApplyBoostPreset,
  onUpdateDiscordSettings,
  onUpdateGamepadSettings,
  onUpdateStreamable,
  onResetCustomHeroes,
  onRefreshBoostStatus,
  onAddCustomGame,
  onRemoveCustomGame,
  onRescanSteam,
  onSettingsChanged,
  uiDesign = "modern",
  onChangeUiDesign,
}: SettingsViewProps) {
  useEffect(() => {
    dlog("mount", "SettingsView mounted");
    return () => dlog("mount", "SettingsView unmounted");
  }, []);
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const { pick, lang } = useI18n();
  const tabLabel = (id: SettingsTab): string => {
    switch (id) {
      case "activity":
        return pick("Activité", "Activity", "Actividad", "Aktivität");
      case "achievements":
        return pick("Succès", "Achievements", "Logros", "Erfolge", "Osiągnięcia");
      case "captures":
        return pick("Captures", "Captures", "Capturas", "Aufnahmen");
      case "boost":
        return pick("Performance", "Performance", "Rendimiento", "Leistung");
      case "local":
        return pick("Jeux locaux", "Local games", "Juegos locales", "Lokale Spiele");
      case "plugins":
        return pick("Plugins", "Plugins", "Plugins", "Plugins", "Pluginy");
      case "appearance":
        return pick("Apparence", "Appearance", "Apariencia", "Darstellung");
      default:
        return pick("Système", "System", "Sistema", "System");
    }
  };
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [audioDevices, setAudioDevices] = useState<string[]>([]);
  const [webhookUrl, setWebhookUrl] = useState<string>(
    settings.discord_webhook_url ?? ""
  );
  const [rpcStatus, setRpcStatus] = useState<DiscordRpcStatus | null>(null);
  const [savingDiscord, setSavingDiscord] = useState(false);
  const [boostStatus, setBoostStatus] = useState<BoostStatus | null>(null);
  const [confirmUninstall, setConfirmUninstall] = useState(false);

  useEffect(() => {
    setWebhookUrl(settings.discord_webhook_url ?? "");
  }, [settings.discord_webhook_url]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (tab !== "captures") return;
    void api
      .listAudioDevices()
      .then((devs) => setAudioDevices(devs))
      .catch(() => setAudioDevices([]));
  }, [tab]);

  useEffect(() => {
    if (tab !== "boost") return;
    const sync = () => {
      void api
        .getBoostStatus()
        .then((st) => setBoostStatus((prev) => (JSON.stringify(prev) === JSON.stringify(st) ? prev : st)))
        .catch(() => {});
    };
    sync();
    const id = setInterval(() => {
      if (!document.hidden) sync();
    }, 2000);
    return () => clearInterval(id);
  }, [tab]);

  const boostCfg: BoostSettings = settings.boost ?? DEFAULT_BOOST_SETTINGS;

  const applyBoostPatch = async (patch: Partial<BoostSettings>) => {
    const next: BoostSettings = { ...boostCfg, ...patch };
    await onUpdateBoostSettings(next);
  };

  useEffect(() => {
    if (tab !== "system") return;
    void api
      .getDiscordRpcStatus()
      .then(setRpcStatus)
      .catch(() => setRpcStatus(null));
  }, [tab]);

  const applyCapturePatch = async (patch: Partial<CaptureSettings>) => {
    setCaptureError(null);
    const next: CaptureSettings = {
      ...settings.capture,
      ...patch,
    };
    try {
      await onUpdateCaptureSettings(next);
    } catch (err) {
      setCaptureError(String(err));
    }
  };

  const handleBrowseCapturesDir = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: pick("Choisir le dossier d'enregistrement des captures", "Choose the captures save folder", "Elegir la carpeta de capturas", "Speicherordner für Aufnahmen wählen", "Wybierz folder zapisu nagrań"),
    });
    if (typeof selected === "string" && selected) {
      await applyCapturePatch({ custom_captures_dir: selected });
    }
  };
  const [gameName, setGameName] = useState("");
  const [exePath, setExePath] = useState("");
  const [heroUrl, setHeroUrl] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [addingGame, setAddingGame] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const perGameChartRef = useRef<HTMLDivElement>(null);

  const handleBrowseExe = async () => {
    const selected = await open({
      multiple: false,
      title: pick("Sélectionner l'exécutable (.exe)", "Select the executable (.exe)", "Seleccionar el ejecutable (.exe)", "Ausführbare Datei (.exe) wählen", "Wybierz plik wykonywalny (.exe)"),
      filters: [
        {
          name: pick("Exécutable Windows", "Windows executable", "Ejecutable de Windows", "Windows-Programm", "Plik wykonywalny Windows"),
          extensions: ["exe"],
        },
      ],
    });
    if (typeof selected === "string" && selected) {
      setExePath(selected);
      if (!gameName.trim()) {
        const base = selected.split(/[/\\]/).pop() ?? "";
        setGameName(base.replace(/\.exe$/i, ""));
      }
    }
  };

  const handleBrowseImage = async (target: "hero" | "cover") => {
    const selected = await open({
      multiple: false,
      title: pick("Sélectionner une image", "Select an image", "Seleccionar una imagen", "Bild auswählen", "Wybierz obraz"),
      filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp"] }],
    });
    if (typeof selected === "string" && selected) {
      if (target === "hero") setHeroUrl(selected);
      else setCoverUrl(selected);
    }
  };

  const submitCustomGame = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!gameName.trim() || !exePath.trim()) {
      setFormError(
        pick(
          "Nom et exécutable requis.",
          "Name and executable required.",
          "Nombre y ejecutable requeridos.",
          "Name und ausführbare Datei erforderlich."
        )
      );
      return;
    }
    setAddingGame(true);
    try {
      await onAddCustomGame(gameName, exePath, heroUrl, coverUrl);
      setGameName("");
      setExePath("");
      setHeroUrl("");
      setCoverUrl("");
    } catch (err) {
      setFormError(String(err));
    } finally {
      setAddingGame(false);
    }
  };

  const platform = usePlatformInfo();
  const showRunners = platform?.os === "linux";
  const [runners, refreshRunners] = useWineRunners();
  const setRunner = async (gameId: string | null, runner: string) => {
    try {
      onSettingsChanged(await api.setWineRunner(gameId, runner));
    } catch (err) {
      setFormError(String(err));
    }
  };
  useEffect(() => {
    dlog("settings", `tab = ${tab}`, { platformLoaded: !!platform, os: platform?.os });
  }, [tab, platform]);
  const tabs = TABS.filter((t) => {
    // Also shown without ffmpeg: the tab holds the "Install & repair" button
    if (t.id === "captures") return !!platform;
    if (t.id === "boost") return !!platform?.hyperboost;
    return true;
  });
  const customHeroCount = Object.keys(settings.custom_heroes ?? {}).length;
  const steamGamesCount = games.filter((g) => g.source === "steam").length;
  const epicGamesCount = games.filter((g) => g.source === "epic").length;
  const otherPlatformsList = PLATFORM_ORDER.filter(
    (src) =>
      src !== "steam" &&
      src !== "epic" &&
      src !== "local" &&
      (platform?.launchers.includes(src) ?? false)
  )
    .map((src: GameSource) => ({
      id: src,
      label: PLATFORM_LABELS[src],
      count: games.filter((g) => g.source === src).length,
    }))
    .filter((item) => item.count > 0);

  return (
    <motion.section
      data-pad-scope
      variants={OVERLAY_FADE}
      initial="hidden"
      animate="shown"
      exit="leave"
      className="fixed inset-0 z-20 flex flex-col bg-zinc-950 pt-[84px] overflow-hidden"
    >
      <div className="relative flex flex-col flex-1 min-h-0 w-full max-w-6xl mx-auto px-8">
      {/* Title + sections as chips, like the home screen's shelves */}
      <div className="pt-[4vh] pb-2">
        <h2 className="text-[2.6rem] font-extrabold leading-none tracking-tight text-white">
          {pick("Paramètres", "Settings", "Ajustes", "Einstellungen", "Ustawienia")}
        </h2>
        <nav
          role="tablist"
          aria-label={pick("Sections des paramètres", "Settings sections", "Secciones de ajustes", "Einstellungsbereiche", "Sekcje ustawień")}
          className="mt-6 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
        >
          {tabs.map((t) => {
            const active = t.id === tab;
            const Icon = TAB_ICONS[t.id];
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={`h-9 px-4 rounded-full inline-flex items-center gap-2 text-sm font-semibold whitespace-nowrap shrink-0 transition ${
                  active ? "bg-accent text-zinc-950" : "bg-zinc-900 text-white/65 hover:text-white hover:bg-zinc-800"
                }`}
              >
                <Icon className="w-4 h-4" strokeWidth={1.85} />
                {tabLabel(t.id)}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Tab body */}
      <div className="flex-1 overflow-y-auto no-scrollbar pt-6 pr-1">
        <div className="w-full">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6, transition: { duration: 0.15 } }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            className="w-full"
          >
            {tab === "achievements" && <AchievementsPanel />}

            {tab === "activity" && (
              <div className="flex flex-col gap-5 pb-6">
                {/* 4 Editorial Mini-Chart KPI Cards (Frosted Glass + Interactive) */}
                <ActivityKpiGrid
                  games={activityGames}
                  dailyTotals={analytics.daily_totals}
                  totalSessions={analytics.total_sessions}
                  avgSessionMins={analytics.avg_session_mins}
                  palette={settings.accent_palette ?? "mono"}
                />

                {/* Streamlined Single-Period Interactive Per-Game Chart */}
                <div ref={perGameChartRef}>
                  <PerGameInteractiveChart
                    games={activityGames}
                    gameDailyMinutes={analytics.game_daily_minutes}
                    palette={settings.accent_palette ?? "mono"}
                  />
                </div>

                {/* Monthly Wrapped Recap Card */}
                <MonthlyWrappedCard
                  games={activityGames}
                  analytics={analytics}
                  palette={settings.accent_palette ?? "mono"}
                />

                {/* 52-week Real Minutes Heatmap */}
                <div className="rounded-2xl bg-white/[0.05] p-5">
                  <ActivityHeatmap
                    games={activityGames}
                    dailyMinutes={analytics.daily_totals}
                    palette={settings.accent_palette ?? "mono"}
                  />
                </div>

                {/* 180-deg Tick-Mark Activity Performance Gauge (moved below calendar) */}
                <ActivityPerformanceGauge
                  games={activityGames}
                  dailyTotals={analytics.daily_totals}
                  gameDailyMinutes={analytics.game_daily_minutes}
                  palette={settings.accent_palette ?? "mono"}
                  onSeeDetails={() =>
                    perGameChartRef.current?.scrollIntoView({ behavior: "smooth" })
                  }
                />

                {/* 4x7 Real Hourly Heatmap + Storage Donut with Game Icons */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  <div className="lg:col-span-7">
                    <PlaytimeByHourHeatmap
                      hourlyMatrix={analytics.hourly_matrix}
                      palette={settings.accent_palette ?? "mono"}
                    />
                  </div>
                  <div className="lg:col-span-5">
                    <StorageBreakdownDonut
                      games={games}
                      palette={settings.accent_palette ?? "mono"}
                    />
                  </div>
                </div>

                {/* Real Timestamped Sessions Timeline */}
                <RecentSessionsList
                  sessions={analytics.recent_sessions}
                  games={activityGames}
                />
              </div>
            )}

            {tab === "captures" && (
              <div className="flex flex-col gap-5 pb-6">
                {captureError && (
                  <div className="rounded-xl bg-white/10 px-4 py-2.5 text-xs text-amber-300">
                    {captureError}
                  </div>
                )}

                <div className="rounded-2xl bg-white/[0.05] p-5 flex items-center justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {pick("Clips", "Clipping", "Clips", "Clips")}
                    </div>
                    <div className="text-xs text-white/50 mt-0.5">
                      {pick(
                        "Replay, raccourcis Clip et Marqueur, et auto-clips. Les screenshots restent actifs.",
                        "Replay, Clip and Bookmark hotkeys, and auto-clips. Screenshots keep working.",
                        "Repetición, atajos de Clip y Marcador, y auto-clips. Las capturas siguen activas.",
                        "Replay, Clip- und Marker-Kürzel sowie Auto-Clips. Screenshots bleiben aktiv."
                      )}
                    </div>
                  </div>
                  <CorbelSwitch
                    on={settings.capture.clips_enabled}
                    label="Clipping"
                    onChange={(v) => void applyCapturePatch({ clips_enabled: v })}
                  />
                </div>

                {platform?.os === "windows" && (
                  <div className="rounded-2xl bg-white/[0.05] p-5 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick("Clipper uniquement le jeu", "Clip the game only", "Clipear solo el juego", "Nur das Spiel clippen", "Klipuj tylko grę")}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5 max-w-xl">
                        {pick(
                          "Les moments où une autre fenêtre était au premier plan (Alt+Tab vers le navigateur, Discord…) sont retirés du clip, qui remonte plus loin pour garder sa durée de jeu.",
                          "Moments when another window was in front (alt-tab to the browser, Discord…) are cut from the clip, which reaches further back to keep its length of gameplay.",
                          "Los momentos en que otra ventana estaba delante (Alt+Tab al navegador, Discord…) se quitan del clip.",
                          "Momente, in denen ein anderes Fenster vorne war (Alt+Tab zum Browser, Discord…), werden aus dem Clip entfernt.",
                          "Chwile, gdy na wierzchu było inne okno (Alt+Tab do przeglądarki, Discorda…), są wycinane z klipu."
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.capture.clip_game_only ?? false}
                      label={pick("Uniquement le jeu", "Game only", "Solo el juego", "Nur Spiel", "Tylko gra")}
                      onChange={(v) => void applyCapturePatch({ clip_game_only: v })}
                    />
                  </div>
                )}

                <CaptureRepairCard />

                {/* Global Hotkeys */}
                <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
                  <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
                    {pick(
                      "Raccourcis globaux (actifs en jeu)",
                      "Global hotkeys (active in-game)",
                      "Atajos globales (activos en juego)",
                      "Globale Kürzel (im Spiel aktiv)"
                    )}
                  </div>

                  <HotkeyRecorder
                    label={pick(
                      "Sauvegarder le clip Replay",
                      "Save Replay clip",
                      "Guardar clip de repetición",
                      "Replay-Clip speichern"
                    )}
                    description={pick(
                      "Enregistre les dernières secondes sans quitter votre jeu",
                      "Saves the last seconds without leaving your game",
                      "Guarda los últimos segundos sin salir del juego",
                      "Speichert die letzten Sekunden ohne das Spiel zu verlassen"
                    )}
                    value={settings.capture.clip_hotkey}
                    onChange={(v) => void applyCapturePatch({ clip_hotkey: v })}
                  />

                  <div className="border-t border-white/10 pt-5">
                    <HotkeyRecorder
                      label={pick(
                        "Prendre un screenshot",
                        "Take screenshot",
                        "Tomar captura de pantalla",
                        "Screenshot aufnehmen"
                      )}
                      description={pick(
                        "Capture instantanément tout l'écran en PNG",
                        "Instantly captures the full screen as PNG",
                        "Captura instantáneamente toda la pantalla en PNG",
                        "Nimmt sofort den gesamten Bildschirm als PNG auf"
                      )}
                      value={settings.capture.screenshot_hotkey}
                      onChange={(v) =>
                        void applyCapturePatch({ screenshot_hotkey: v })
                      }
                    />
                  </div>

                  <div className="border-t border-white/10 pt-5">
                    <HotkeyRecorder
                      label={pick(
                        "Poser un marqueur sur la timeline",
                        "Place timeline bookmark",
                        "Colocar marcador en la línea de tiempo",
                        "Markierung auf Timeline setzen"
                      )}
                      description={pick(
                        "Ajoute un repère cliquable sur le lecteur (comme Segra)",
                        "Adds a clickable marker on the player (like Segra)",
                        "Añade un marcador clicable en el reproductor (como Segra)",
                        "Fügt eine klickbare Markierung im Player hinzu (wie Segra)"
                      )}
                      value={settings.capture.bookmark_hotkey ?? "F10"}
                      onChange={(v) =>
                        void applyCapturePatch({ bookmark_hotkey: v })
                      }
                    />
                  </div>
                </div>

                <StreamableCard email={settings.streamable_email ?? ""} onSave={onUpdateStreamable} />

                {/* On-Screen In-Game Overlay */}
                <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
                  <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
                    {pick(
                      "Overlay à l'écran en jeu",
                      "In-game screen overlay",
                      "Overlay en pantalla en juego",
                      "In-Game-Bildschirm-Overlay"
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Afficher l'overlay lors d'un clip / auto-clip",
                          "Show overlay on clip / auto-clip",
                          "Mostrar overlay en clip / auto-clip",
                          "Overlay bei Clip / Auto-Clip anzeigen"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Affiche une notification transparente non-cliquable par-dessus vos jeux",
                          "Shows a click-through transparent notification over your games",
                          "Muestra una notificación transparente no clicable sobre tus juegos",
                          "Zeigt eine transparente, nicht anklickbare Benachrichtigung über Spielen"
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.capture.overlay_enabled ?? true}
                      label={pick(
                        "Afficher l'overlay",
                        "Show overlay",
                        "Mostrar overlay",
                        "Overlay anzeigen"
                      )}
                      onChange={(v) =>
                        void applyCapturePatch({ overlay_enabled: v })
                      }
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Position de l'overlay",
                          "Overlay position",
                          "Posición del overlay",
                          "Overlay-Position"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Coin de l'écran où apparaît la notification",
                          "Screen corner where the notification appears",
                          "Esquina de la pantalla donde aparece la notificación",
                          "Bildschirmecke, in der die Benachrichtigung erscheint"
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex rounded-full bg-white/[0.06] p-1 gap-1">
                        {(
                          [
                            ["top-right", pick("Haut-Droite", "Top-Right", "Arr.-Der.", "Oben-Rechts")],
                            ["top-left", pick("Haut-Gauche", "Top-Left", "Arr.-Izq.", "Oben-Links")],
                            ["bottom-right", pick("Bas-Droite", "Bottom-Right", "Abj.-Der.", "Unten-Rechts")],
                            ["bottom-left", pick("Bas-Gauche", "Bottom-Left", "Abj.-Izq.", "Unten-Links")],
                          ] as [OverlayPosition, string][]
                        ).map(([pos, label]) => {
                          const on =
                            (settings.capture.overlay_position ?? "top-right") === pos;
                          return (
                            <button
                              key={pos}
                              type="button"
                              onClick={() =>
                                void applyCapturePatch({ overlay_position: pos })
                              }
                              className={`px-3 h-7 rounded-full text-xs font-semibold transition ${
                                on
                                  ? "bg-accent text-zinc-950"
                                  : "text-white/65 hover:text-white"
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={() => void api.testOverlayNotification()}
                        className="px-3.5 h-7 rounded-full bg-white/[0.1] hover:bg-white/[0.18] text-xs font-semibold text-white transition"
                      >
                        {pick("Tester", "Test", "Probar", "Testen")}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Video Quality & Buffer Parameters */}
                <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
                  <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
                    {pick(
                      "Qualité & Buffer vidéo",
                      "Video Quality & Buffer",
                      "Calidad y Búfer de vídeo",
                      "Videoqualität & Puffer"
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick("Durée du Replay", "Replay duration", "Duración de repetición", "Replay-Dauer")}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Fenêtre enregistrée en continu",
                          "Continuously recorded window",
                          "Ventana grabada continuamente",
                          "Kontinuierlich aufgezeichnetes Fenster"
                        )}
                      </div>
                    </div>
                    <div className="inline-flex items-center rounded-full bg-white/[0.06] p-1 gap-1">
                      {[15, 30, 60, 120].map((sec) => {
                        const on = settings.capture.replay_duration === sec;
                        return (
                          <button
                            key={sec}
                            type="button"
                            onClick={() =>
                              void applyCapturePatch({ replay_duration: sec })
                            }
                            className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${
                              on
                                ? "bg-accent text-zinc-950"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {sec}s
                          </button>
                        );
                      })}
                      <label className="inline-flex items-center gap-1 pl-2 pr-1 text-xs text-white/55">
                        <input
                          type="number"
                          min={10}
                          max={600}
                          defaultValue={settings.capture.replay_duration}
                          key={settings.capture.replay_duration}
                          onBlur={(e) => {
                            const v = Math.round(Number(e.currentTarget.value));
                            if (Number.isFinite(v) && v !== settings.capture.replay_duration) {
                              void applyCapturePatch({ replay_duration: Math.min(600, Math.max(10, v)) });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                          title={pick("Durée libre (10 à 600 s)", "Custom length (10–600 s)", "Duración libre (10–600 s)", "Eigene Dauer (10–600 s)", "Własna długość (10–600 s)")}
                          className="w-14 h-7 px-2 rounded-full bg-white/[0.08] text-xs text-white text-center focus:outline-none focus:bg-white/[0.14] [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                        />
                        s
                      </label>
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick("Fréquence d'images", "Frame rate", "Tasa de fotogramas", "Bildrate")}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "60 FPS recommandé avec NVENC / QSV",
                          "60 FPS recommended with NVENC / QSV",
                          "60 FPS recomendados con NVENC / QSV",
                          "60 FPS empfohlen mit NVENC / QSV"
                        )}
                      </div>
                    </div>
                    <div className="inline-flex rounded-full bg-white/[0.06] p-1 gap-1">
                      {[30, 60, 120].map((fps) => {
                        const on = settings.capture.fps === fps;
                        return (
                          <button
                            key={fps}
                            type="button"
                            onClick={() => void applyCapturePatch({ fps })}
                            className={`px-4 h-7 rounded-full text-xs font-semibold transition ${
                              on
                                ? "bg-accent text-zinc-950"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {fps} FPS
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Codec vidéo matériel",
                          "Hardware video codec",
                          "Códec de vídeo por hardware",
                          "Hardware-Videocodec"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "HEVC / AV1 (NVENC RTX 40) pour des clips ultra nets et légers",
                          "HEVC / AV1 (NVENC RTX 40) for crisp, lightweight clips",
                          "HEVC / AV1 (NVENC RTX 40) para clips nítidos y ligeros",
                          "HEVC / AV1 (NVENC RTX 40) für scharfe, kompakte Clips"
                        )}
                      </div>
                    </div>
                    <div className="inline-flex rounded-full bg-white/[0.06] p-1 gap-1">
                      {(
                        [
                          ["h264", "H.264"],
                          ["hevc", "HEVC"],
                          ["av1", "AV1"],
                        ] as [VideoCodec, string][]
                      ).map(([id, label]) => {
                        const on = (settings.capture.codec ?? "h264") === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() =>
                              void applyCapturePatch({ codec: id })
                            }
                            className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${
                              on
                                ? "bg-accent text-zinc-950"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick("Qualité d'encodage", "Encoding quality", "Calidad de codificación", "Codierungsqualität")}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Compromis poids du fichier / netteté",
                          "File size vs sharpness balance",
                          "Equilibrio entre tamaño y nitidez",
                          "Dateigröße vs. Schärfe"
                        )}
                      </div>
                    </div>
                    <div className="inline-flex rounded-full bg-white/[0.06] p-1 gap-1">
                      {(
                        [
                          ["low", pick("Basse", "Low", "Baja", "Niedrig")],
                          ["medium", pick("Moyenne", "Medium", "Media", "Mittel")],
                          ["high", pick("Haute", "High", "Alta", "Hoch")],
                        ] as const
                      ).map(([id, label]) => {
                        const on = settings.capture.quality === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() =>
                              void applyCapturePatch({ quality: id })
                            }
                            className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${
                              on
                                ? "bg-accent text-zinc-950"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick("Résolution", "Resolution", "Resolución", "Auflösung")}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Résolution de sortie des clips",
                          "Output resolution for clips",
                          "Resolución de salida de los clips",
                          "Ausgabeauflösung für Clips"
                        )}
                      </div>
                    </div>
                    <div className="inline-flex rounded-full bg-white/[0.06] p-1 gap-1">
                      {(
                        [
                          ["native", pick("Native", "Native", "Nativa", "Nativ")],
                          ["1440p", "1440p"],
                          ["1080p", "1080p"],
                          ["720p", "720p"],
                        ] as const
                      ).map(([id, label]) => {
                        const on = settings.capture.resolution === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() =>
                              void applyCapturePatch({ resolution: id })
                            }
                            className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${
                              on
                                ? "bg-accent text-zinc-950"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Folder & Behavior Switches */}
                <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Dossier de sauvegarde",
                          "Save folder",
                          "Carpeta de guardado",
                          "Speicherordner"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5 truncate">
                        {settings.capture.custom_captures_dir ||
                          pick(
                            "Dossier local par défaut de l'application",
                            "Default local application folder",
                            "Carpeta local predeterminada de la aplicación",
                            "Standard-App-Ordner"
                          )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleBrowseCapturesDir()}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white transition"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        <span>{pick("Choisir", "Choose", "Elegir", "Wählen")}</span>
                      </button>
                      {settings.capture.custom_captures_dir && (
                        <button
                          type="button"
                          onClick={() =>
                            void applyCapturePatch({ custom_captures_dir: "" })
                          }
                          title={pick("Réinitialiser", "Reset", "Restablecer", "Zurücksetzen")}
                          className="w-8 h-8 rounded-full flex items-center justify-center text-white/60 hover:text-white hover:bg-white/10 transition"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick("Inclure le curseur", "Include cursor", "Incluir cursor", "Mauszeiger einschließen")}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Affiche le pointeur de la souris dans les clips et screenshots",
                          "Shows the mouse pointer in clips and screenshots",
                          "Muestra el puntero del ratón en clips y capturas",
                          "Zeigt den Mauszeiger in Clips und Screenshots"
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.capture.include_cursor}
                      label={pick("Inclure le curseur", "Include cursor", "Incluir cursor", "Mauszeiger einschließen")}
                      onChange={(v) =>
                        void applyCapturePatch({ include_cursor: v })
                      }
                    />
                  </div>


                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Source audio des clips",
                          "Clip audio source",
                          "Fuente de audio de clips",
                          "Clip-Audioquelle"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Enregistre le son système / jeu en stéréo (AAC 128 kbps)",
                          "Records system / game audio in stereo (AAC 128 kbps)",
                          "Graba el audio del sistema / juego en estéreo (AAC 128 kbps)",
                          "Nimmt System-/Spielaudio in Stereo auf (AAC 128 kbps)"
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void applyCapturePatch({ audio_device: "auto" })}
                        className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${
                          (settings.capture.audio_device ?? "auto") === "auto"
                            ? "bg-accent text-zinc-950"
                            : "bg-white/[0.06] text-white/65 hover:text-white"
                        }`}
                      >
                        {pick("Auto (Son PC)", "Auto (PC Audio)", "Auto (Audio PC)", "Auto (PC-Audio)")}
                      </button>
                      {audioDevices.slice(0, 4).map((dev) => {
                        const on = settings.capture.audio_device === dev;
                        const shortLabel = dev.length > 26 ? `${dev.slice(0, 24)}…` : dev;
                        return (
                          <button
                            key={dev}
                            type="button"
                            title={dev}
                            onClick={() => void applyCapturePatch({ audio_device: dev })}
                            className={`px-3 h-7 rounded-full text-xs font-semibold transition ${
                              on
                                ? "bg-accent text-zinc-950"
                                : "bg-white/[0.06] text-white/65 hover:text-white"
                            }`}
                          >
                            {shortLabel}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => void applyCapturePatch({ audio_device: "none" })}
                        className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${
                          settings.capture.audio_device === "none"
                            ? "bg-accent text-zinc-950"
                            : "bg-white/[0.06] text-white/65 hover:text-white"
                        }`}
                      >
                        {pick("Muet", "Muted", "Silenciado", "Stumm")}
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Microphone (Double piste mixée)",
                          "Microphone (Dual mixed track)",
                          "Micrófono (Doble pista mezclada)",
                          "Mikrofon (Gemischte Doppelspur)"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Ajoute votre voix dans les clips en plus du son du jeu",
                          "Adds your voice to clips alongside game audio",
                          "Añade tu voz a los clips junto al sonido del juego",
                          "Fügt deine Stimme zusätzlich zum Spielton hinzu"
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void applyCapturePatch({ mic_device: "none" })}
                        className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${
                          (settings.capture.mic_device ?? "none") === "none"
                            ? "bg-accent text-zinc-950"
                            : "bg-white/[0.06] text-white/65 hover:text-white"
                        }`}
                      >
                        {pick("Désactivé", "Disabled", "Desactivado", "Deaktiviert")}
                      </button>
                      {audioDevices
                        .filter((d) =>
                          /mic|micro|voicemod|fifine|headset|casque/i.test(d)
                        )
                        .slice(0, 4)
                        .map((dev) => {
                          const on = settings.capture.mic_device === dev;
                          const shortLabel =
                            dev.length > 26 ? `${dev.slice(0, 24)}…` : dev;
                          return (
                            <button
                              key={dev}
                              type="button"
                              title={dev}
                              onClick={() =>
                                void applyCapturePatch({ mic_device: dev })
                              }
                              className={`px-3 h-7 rounded-full text-xs font-semibold transition ${
                                on
                                  ? "bg-accent text-zinc-950"
                                  : "bg-white/[0.06] text-white/65 hover:text-white"
                              }`}
                            >
                              {shortLabel}
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  {(settings.capture.mic_device ?? "none") !== "none" && (
                    <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                      <div>
                        <div className="text-sm font-semibold text-white">
                          {pick(
                            "Suppression de bruit du microphone",
                            "Microphone noise suppression",
                            "Supresión de ruido del micrófono",
                            "Mikrofon-Rauschunterdrückung"
                          )}
                        </div>
                        <div className="text-xs text-white/50 mt-0.5">
                          {pick(
                            "Filtre passe-haut + débruitage FFmpeg en temps réel",
                            "Real-time FFmpeg high-pass filter + denoising",
                            "Filtro paso alto + reducción de ruido FFmpeg en tiempo real",
                            "Echtzeit-Hochpassfilter + FFmpeg-Entrauschung"
                          )}
                        </div>
                      </div>
                      <CorbelSwitch
                        on={settings.capture.mic_noise_suppression ?? true}
                        label={pick(
                          "Suppression de bruit micro",
                          "Mic noise suppression",
                          "Supresión de ruido micro",
                          "Mikro-Rauschunterdrückung"
                        )}
                        onChange={(v) =>
                          void applyCapturePatch({ mic_noise_suppression: v })
                        }
                      />
                    </div>
                  )}

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Limite de stockage automatique",
                          "Automatic storage limit",
                          "Límite de almacenamiento automático",
                          "Automatisches Speicherlimit"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Supprime les anciens clips non épinglés au-delà du quota",
                          "Deletes old unpinned clips above the quota",
                          "Elimina clips antiguos no fijados al superar el límite",
                          "Löscht alte nicht angeheftete Clips über dem Limit"
                        )}
                      </div>
                    </div>
                    <div className="inline-flex rounded-full bg-white/[0.06] p-1 gap-1">
                      {[
                        [0, pick("Illimité", "Unlimited", "Ilimitado", "Unbegrenzt")],
                        [5, "5 GB"],
                        [10, "10 GB"],
                        [25, "25 GB"],
                        [50, "50 GB"],
                      ].map(([gb, label]) => {
                        const on = (settings.capture.max_storage_gb ?? 0) === gb;
                        return (
                          <button
                            key={String(gb)}
                            type="button"
                            onClick={() =>
                              void applyCapturePatch({ max_storage_gb: Number(gb) })
                            }
                            className={`px-3 h-7 rounded-full text-xs font-semibold transition ${
                              on
                                ? "bg-accent text-zinc-950"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Son de confirmation",
                          "Confirmation sound",
                          "Sonido de confirmación",
                          "Bestätigungston"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          `Joue un discret signal sonore quand ${settings.capture.screenshot_hotkey || "F8"}/${settings.capture.clip_hotkey || "F9"} capture en jeu`,
                          `Plays a subtle chime when ${settings.capture.screenshot_hotkey || "F8"}/${settings.capture.clip_hotkey || "F9"} captures in-game`,
                          `Reproduce un aviso sutil cuando ${settings.capture.screenshot_hotkey || "F8"}/${settings.capture.clip_hotkey || "F9"} captura en juego`,
                          `Spielt einen dezenten Ton, wenn ${settings.capture.screenshot_hotkey || "F8"}/${settings.capture.clip_hotkey || "F9"} im Spiel aufnimmt`,
`Odtwarza delikatny dźwięk, gdy ${settings.capture.screenshot_hotkey || "F8"}/${settings.capture.clip_hotkey || "F9"} zapisuje nagranie w grze`
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.capture.sound_feedback}
                      label={pick(
                        "Son de confirmation",
                        "Confirmation sound",
                        "Sonido de confirmación",
                        "Bestätigungston"
                      )}
                      onChange={(v) =>
                        void applyCapturePatch({ sound_feedback: v })
                      }
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex items-start justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick("Commandes vocales", "Voice commands", "Comandos de voz", "Sprachbefehle", "Polecenia głosowe")}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5 max-w-xl">
                        {pick(
                          "Dites « Kuro clip », « Kuro capture d'écran », « Kuro marqueur » ou « Kuro lance Overwatch ». Reconnaissance de Windows, hors ligne : Kuro n'écoute que ses phrases et n'envoie aucun son.",
                          "Say \"Kuro clip that\", \"Kuro screenshot\", \"Kuro bookmark\" or \"Kuro launch Overwatch\". Windows speech recognition, offline: Kuro only listens for its phrases and sends no audio.",
                          "Di «Kuro clip that», «Kuro screenshot» o «Kuro launch Overwatch». Reconocimiento de Windows, sin conexión.",
                          "Sag „Kuro clip that“, „Kuro screenshot“ oder „Kuro launch Overwatch“. Windows-Spracherkennung, offline.",
                          "Powiedz „Kuro clip that”, „Kuro screenshot” lub „Kuro launch Overwatch”. Rozpoznawanie mowy Windows, offline."
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.capture.voice_commands ?? false}
                      label={pick("Commandes vocales", "Voice commands", "Comandos de voz", "Sprachbefehle", "Polecenia głosowe")}
                      onChange={(v) => void applyCapturePatch({ voice_commands: v })}
                    />
                  </div>
                </div>

                {/* Medal-inspired Auto-Clip Engine */}
                <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
                  <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
                    {pick(
                      "Auto-Capture intelligente (style Medal)",
                      "Smart Auto-Capture (Medal style)",
                      "Auto-Captura inteligente (estilo Medal)",
                      "Intelligente Auto-Aufnahme (Medal-Stil)"
                    )}
                  </div>
                  {(settings.update_channel ?? "stable") !== "dev" && (
                    <div className="rounded-xl bg-amber-400/10 px-4 py-3 text-xs text-amber-200/90">
                      {pick(
                        "Les auto-clips sont en test : ils ne fonctionnent que sur le canal Dev (Paramètres → Mises à jour). Le replay et les clips manuels marchent partout.",
                        "Auto-clips are being tested: they only run on the Dev channel (Settings → Updates). Replay and manual clips work everywhere.",
                        "Los auto-clips están en pruebas: solo funcionan en el canal Dev (Ajustes → Actualizaciones). La repetición y los clips manuales funcionan siempre.",
                        "Auto-Clips sind in der Testphase: nur im Dev-Kanal aktiv (Einstellungen → Updates). Replay und manuelle Clips funktionieren immer.",
                        "Auto-klipy są w fazie testów: działają tylko na kanale Dev (Ustawienia → Aktualizacje). Replay i ręczne klipy działają zawsze."
                      )}
                    </div>
                  )}


                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Auto-Clip sur succès Steam",
                          "Auto-Clip on Steam achievement",
                          "Auto-Clip al desbloquear logro Steam",
                          "Auto-Clip bei Steam-Erfolg"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Détecte les succès débloqués et sauvegarde le moment automatiquement",
                          "Detects unlocked achievements and saves the moment automatically",
                          "Detecta logros desbloqueados y guarda el momento automáticamente",
                          "Erkennt freigeschaltete Erfolge und speichert den Moment automatisch"
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.capture.auto_clip_achievements}
                      label={pick(
                        "Auto-Clip sur succès Steam",
                        "Auto-Clip on Steam achievement",
                        "Auto-Clip al desbloquear logro Steam",
                        "Auto-Clip bei Steam-Erfolg"
                      )}
                      onChange={(v) =>
                        void applyCapturePatch({ auto_clip_achievements: v })
                      }
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Auto-Clip CS2 (Multi-kills via GSI)",
                          "CS2 Auto-Clip (Multi-kills via GSI)",
                          "Auto-Clip CS2 (Multi-kills vía GSI)",
                          "CS2 Auto-Clip (Multi-Kills via GSI)"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "100 % officiel & VAC-safe : clip automatique sur 2K, 3K, 4K ou ACE",
                          "100% official & VAC-safe: auto-clip on 2K, 3K, 4K or ACE",
                          "100% oficial y VAC-safe: clip automático en 2K, 3K, 4K o ACE",
                          "100% offiziell & VAC-safe: Auto-Clip bei 2K, 3K, 4K oder ACE"
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          void api
                            .installCs2Gsi()
                            .then(() =>
                              setCaptureError(
                                pick(
                                  "Config CS2 GSI installée (redémarrez CS2 si ouvert).",
                                  "CS2 GSI config installed (restart CS2 if running).",
                                  "Configuración CS2 GSI instalada (reinicia CS2 si está abierto).",
                                  "CS2-GSI-Konfiguration installiert (CS2 neu starten falls offen)."
                                )
                              )
                            )
                            .catch((e) => setCaptureError(String(e)));
                        }}
                        className="px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white transition"
                      >
                        {pick(
                          "Installer config CS2",
                          "Install CS2 config",
                          "Instalar config CS2",
                          "CS2-Config installieren"
                        )}
                      </button>
                      <CorbelSwitch
                        on={settings.capture.auto_clip_cs2_gsi}
                        label="Auto-Clip CS2"
                        onChange={(v) =>
                          void applyCapturePatch({ auto_clip_cs2_gsi: v })
                        }
                      />
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Auto-Clip Dota 2 (GSI officiel)",
                          "Dota 2 Auto-Clip (official GSI)",
                          "Auto-Clip Dota 2 (GSI oficial)",
                          "Dota 2 Auto-Clip (offizielle GSI)"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Détecte Double Kill, Triple Kill, Ultra Kill, Rampage et séries de kills",
                          "Detects Double Kill, Triple Kill, Ultra Kill, Rampage & killstreaks",
                          "Detecta Double Kill, Triple Kill, Ultra Kill, Rampage y rachas",
                          "Erkennt Double Kill, Triple Kill, Ultra Kill, Rampage & Killstreaks"
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => {
                          void api
                            .installDota2Gsi()
                            .then(() =>
                              setCaptureError(
                                pick(
                                  "Config Dota 2 GSI installée (redémarrez Dota 2 si ouvert).",
                                  "Dota 2 GSI config installed (restart Dota 2 if running).",
                                  "Configuración Dota 2 GSI instalada (reinicia Dota 2 si está abierto).",
                                  "Dota 2-GSI-Konfiguration installiert (Dota 2 neu starten falls offen)."
                                )
                              )
                            )
                            .catch((e) => setCaptureError(String(e)));
                        }}
                        className="px-3.5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white transition"
                      >
                        {pick(
                          "Installer config Dota 2",
                          "Install Dota 2 config",
                          "Instalar config Dota 2",
                          "Dota 2-Config installieren"
                        )}
                      </button>
                      <CorbelSwitch
                        on={settings.capture.auto_clip_dota2_gsi}
                        label="Auto-Clip Dota 2"
                        onChange={(v) =>
                          void applyCapturePatch({ auto_clip_dota2_gsi: v })
                        }
                      />
                    </div>
                  </div>

                  {platform?.ocr && (
<div className="border-t border-white/10 pt-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-4">
                      <div>
                        <div className="text-sm font-semibold text-white">
                          {pick(
                            "Auto-Clip Universel (OCR natif Windows)",
                            "Universal Auto-Clip (Windows native OCR)",
                            "Auto-Clip Universal (OCR nativo de Windows)",
                            "Universelles Auto-Clip (natives Windows-OCR)"
                          )}
                        </div>
                        <div className="text-xs text-white/50 mt-0.5">
                          {pick(
                            "Analyse les segments terminés sans impact FPS ni injection anti-cheat (100 % externe)",
                            "Analyzes completed segments with zero FPS impact and no anti-cheat injection (100% external)",
                            "Analiza segmentos completados sin impacto en FPS ni inyección anti-cheat (100% externo)",
                            "Analysiert abgeschlossene Segmente ohne FPS-Verlust oder Anti-Cheat-Injektion (100% extern)"
                          )}
                        </div>
                      </div>
                      <CorbelSwitch
                        on={settings.capture.auto_clip_ocr}
                        label="Auto-Clip OCR"
                        onChange={(v) =>
                          void applyCapturePatch({ auto_clip_ocr: v })
                        }
                      />
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        "Valorant",
                        "Overwatch 2",
                        "Apex Legends",
                        "Fortnite",
                        "Rocket League",
                        "LoL",
                        pick("+ tous les jeux", "+ all games", "+ todos los juegos", "+ alle Spiele"),
                      ].map((g) => (
                        <span
                          key={g}
                          className="px-2.5 py-0.5 rounded-full bg-white/[0.06] text-[10px] font-medium text-white/65"
                        >
                          {g}
                        </span>
                      ))}
                    </div>
                  </div>
)}

                  <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Auto-Clip League of Legends (Riot Live API)",
                          "League of Legends Auto-Clip (Riot Live API)",
                          "Auto-Clip League of Legends (Riot Live API)",
                          "League of Legends Auto-Clip (Riot Live API)"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Détecte Multikill, ACE, Baron, Dragon et First Blood via l'API officielle Riot",
                          "Detects Multikill, ACE, Baron, Dragon & First Blood via official Riot API",
                          "Detecta Multikill, ACE, Baron, Dragon y First Blood vía API oficial de Riot",
                          "Erkennt Multikill, ACE, Baron, Dragon & First Blood über offizielle Riot-API"
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.capture.auto_clip_lol_api}
                      label="Auto-Clip League of Legends"
                      onChange={(v) =>
                        void applyCapturePatch({ auto_clip_lol_api: v })
                      }
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick("Auto-Clip Fortnite (rediffusions)", "Fortnite Auto-Clip (replays)", "Auto-Clip Fortnite (repeticiones)", "Fortnite Auto-Clip (Wiederholungen)", "Auto-Clip Fortnite (powtórki)")}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5 max-w-xl">
                        {pick(
                          "Comme Medal : Kuro garde toute la partie, puis lit la rediffusion à la fin pour découper Double Kill, Triple Kill, Multi Kill et tirs à longue distance. Activez « Enregistrer les rediffusions » dans Fortnite (Paramètres › Jeu).",
                          "Like Medal: Kuro keeps the whole match, then reads the replay at the end to cut Double Kills, Triple Kills, Multi Kills and long shots. Turn on \"Record Replays\" in Fortnite (Settings › Game).",
                          "Como Medal: Kuro guarda la partida y lee la repetición al final. Activa «Grabar repeticiones» en Fortnite.",
                          "Wie Medal: Kuro behält das ganze Match und liest am Ende die Wiederholung. Aktiviere „Wiederholungen aufnehmen“ in Fortnite.",
                          "Jak Medal: Kuro zachowuje cały mecz i czyta powtórkę na końcu. Włącz „Nagrywaj powtórki” w Fortnite."
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.capture.auto_clip_fortnite ?? true}
                      label="Auto-Clip Fortnite"
                      onChange={(v) => void applyCapturePatch({ auto_clip_fortnite: v })}
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick("Kills minimum pour un clip (Valorant, CS2)", "Kills needed for a clip (Valorant, CS2)", "Kills mínimos por clip (Valorant, CS2)", "Kills für einen Clip (Valorant, CS2)", "Zabójstwa potrzebne do klipu (Valorant, CS2)")}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5 max-w-xl">
                        {pick(
                          "Kills dans un même round. Medal clippe à partir de 3K ; un clip par round, enregistré à la fin du round (un 3K qui devient ACE = un seul clip ACE).",
                          "Kills in one round. Medal clips from 3K; one clip per round, saved when the round ends (a 3K that becomes an ACE = one ACE clip).",
                          "Kills en una misma ronda. Medal empieza en 3K; un clip por ronda.",
                          "Kills in einer Runde. Medal clippt ab 3K; ein Clip pro Runde.",
                          "Zabójstwa w jednej rundzie. Medal od 3K; jeden klip na rundę."
                        )}
                      </div>
                    </div>
                    <div className="flex h-9 rounded-full bg-zinc-900 p-1">
                      {[2, 3, 4].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => void applyCapturePatch({ valorant_min_kills: n })}
                          className={`px-3.5 rounded-full text-xs font-semibold transition-colors ${(settings.capture.valorant_min_kills ?? 2) === n ? "bg-white text-zinc-950" : "text-white/60 hover:text-white"}`}
                        >
                          {n}K
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick("Clipper aussi les kills seuls", "Also clip single kills", "Clipear también kills sueltos", "Auch einzelne Kills clippen", "Klipuj też pojedyncze zabójstwa")}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5 max-w-xl">
                        {pick(
                          "Désactivé par défaut, comme Medal : sinon chaque kill fait un clip. Les kills spéciaux (couteau, Zeus, One Tap, longue distance) sont toujours clippés.",
                          "Off by default, like Medal: otherwise every kill makes a clip. Special kills (knife, Zeus, one tap, long shots) are always clipped.",
                          "Desactivado por defecto, como Medal.",
                          "Standardmäßig aus, wie bei Medal.",
                          "Domyślnie wyłączone, jak w Medal."
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.capture.auto_clip_single_kills ?? false}
                      label={pick("Kills seuls", "Single kills", "Kills sueltos", "Einzelne Kills", "Pojedyncze zabójstwa")}
                      onChange={(v) => void applyCapturePatch({ auto_clip_single_kills: v })}
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Cooldown entre 2 Auto-Clips",
                          "Cooldown between Auto-Clips",
                          "Espera entre 2 Auto-Clips",
                          "Abklingzeit zwischen Auto-Clips"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Évite les doublons lors d'une même action",
                          "Prevents duplicates during the same play",
                          "Evita duplicados durante la misma jugada",
                          "Verhindert Duplikate während derselben Aktion"
                        )}
                      </div>
                    </div>
                    <div className="inline-flex rounded-full bg-white/[0.06] p-1 gap-1">
                      {[15, 25, 45, 60].map((sec) => {
                        const on =
                          (settings.capture.auto_clip_cooldown_secs ?? 25) === sec;
                        return (
                          <button
                            key={sec}
                            type="button"
                            onClick={() =>
                              void applyCapturePatch({
                                auto_clip_cooldown_secs: sec,
                              })
                            }
                            className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${
                              on
                                ? "bg-accent text-zinc-950"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {sec}s
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === "boost" && (
              <>
              <BoostPanel
                boostCfg={boostCfg}
                boostStatus={boostStatus}
                platform={platform}
                setBoostStatus={setBoostStatus}
                onApplyBoostPreset={onApplyBoostPreset}
                applyBoostPatch={applyBoostPatch}
                onRefreshBoostStatus={onRefreshBoostStatus}
              />
              <FpsTestCard />
              <Dlss5Card />
              </>
            )}

            {tab === "local" && (
              <div className="flex flex-col gap-6">
                <PcGamesCard onAdd={(name, exe) => onAddCustomGame(name, exe)} />
                <RobloxGamesCard initial={settings.roblox_experiences ?? []} />
                <form
                  onSubmit={submitCustomGame}
                  className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-4"
                >
                  <div className="text-xs font-semibold text-white/70">
                    {pick(
                      "Ajouter un exécutable (.exe)",
                      "Add an executable (.exe)",
                      "Añadir un ejecutable (.exe)",
                      "Ausführbare Datei (.exe) hinzufügen"
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={gameName}
                      onChange={(e) => setGameName(e.target.value)}
                      placeholder={pick("Nom du jeu", "Game name", "Nombre del juego", "Spielname")}
                      className="px-3.5 py-2.5 rounded-xl bg-white/[0.06] text-xs text-white placeholder:text-white/35 focus:outline-none focus:bg-white/[0.1]"
                    />

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={exePath}
                        onChange={(e) => setExePath(e.target.value)}
                        placeholder={pick(
                          "Chemin vers le .exe",
                          "Path to .exe",
                          "Ruta al .exe",
                          "Pfad zur .exe"
                        )}
                        className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-white/[0.06] text-xs text-white placeholder:text-white/35 focus:outline-none focus:bg-white/[0.1]"
                      />
                      <button
                        type="button"
                        onClick={() => void handleBrowseExe()}
                        title={pick("Parcourir", "Browse", "Examinar", "Durchsuchen")}
                        className="px-3 py-2.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white shrink-0 transition"
                      >
                        <FolderOpen className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={heroUrl}
                        onChange={(e) => setHeroUrl(e.target.value)}
                        placeholder={pick(
                          "Fond Hero (URL ou image locale)",
                          "Hero background (URL or local image)",
                          "Fondo Hero (URL o imagen local)",
                          "Hero-Hintergrund (URL oder lokales Bild)"
                        )}
                        className="flex-1 min-w-0 px-3.5 py-2 rounded-xl bg-white/[0.06] text-xs text-white placeholder:text-white/35 focus:outline-none focus:bg-white/[0.1]"
                      />
                      <button
                        type="button"
                        onClick={() => void handleBrowseImage("hero")}
                        className="px-3 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white shrink-0 transition"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={coverUrl}
                        onChange={(e) => setCoverUrl(e.target.value)}
                        placeholder={pick(
                          "Jaquette (URL ou image locale)",
                          "Cover art (URL or local image)",
                          "Carátula (URL o imagen local)",
                          "Cover (URL oder lokales Bild)"
                        )}
                        className="flex-1 min-w-0 px-3.5 py-2 rounded-xl bg-white/[0.06] text-xs text-white placeholder:text-white/35 focus:outline-none focus:bg-white/[0.1]"
                      />
                      <button
                        type="button"
                        onClick={() => void handleBrowseImage("cover")}
                        className="px-3 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white shrink-0 transition"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {formError && (
                    <p className="text-xs text-amber-300">{formError}</p>
                  )}

                  <div>
                    <button
                      type="submit"
                      disabled={addingGame}
                      className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-white text-zinc-950 font-semibold text-xs hover:bg-zinc-100 transition disabled:opacity-60"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>
                        {addingGame
                          ? pick("Ajout...", "Adding...", "Añadiendo...", "Hinzufügen...")
                          : pick("Ajouter", "Add", "Añadir", "Hinzufügen")}
                      </span>
                    </button>
                  </div>
                </form>

                {settings.custom_games.length > 0 && (
                  <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-2.5">
                    <div className="text-xs font-semibold text-white/70 mb-1">
                      {pick("Jeux ajoutés", "Added games", "Juegos añadidos", "Hinzugefügte Spiele", "Dodane gry")}{" "}
                      ({settings.custom_games.length})
                    </div>
                    {showRunners && (
                      <div className="flex flex-wrap items-center justify-between gap-3 pb-2 mb-1 border-b border-white/10">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white">
                            {pick("Lanceur Windows par défaut", "Default Windows runner", "Ejecutor de Windows por defecto", "Standard-Windows-Runner", "Domyślny runner dla .exe")}
                          </div>
                          <div className="text-[11px] text-white/45">
                            {pick(
                              "Pour les .exe : Wine, umu-run ou une version de Proton. Chaque Proton choisi garde un préfixe par jeu.",
                              "For .exe games: Wine, umu-run or a Proton build. A chosen Proton keeps one prefix per game.",
                              "Para los .exe: Wine, umu-run o una versión de Proton. Cada Proton elegido usa un prefijo por juego.",
                              "Für .exe-Spiele: Wine, umu-run oder ein Proton-Build. Ein gewähltes Proton nutzt ein Präfix pro Spiel.",
                              "Dla gier .exe: Wine, umu-run albo wybrany Proton. Wybrany Proton trzyma osobny prefix dla każdej gry."
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <WineRunnerSelect
                            runners={runners}
                            value={settings.default_runner ?? ""}
                            onChange={(r) => void setRunner(null, r)}
                          />
                          <button
                            type="button"
                            onClick={refreshRunners}
                            title={pick("Actualiser", "Rescan", "Actualizar", "Neu suchen", "Odśwież")}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-white/45 hover:text-white hover:bg-white/10 transition"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                    {settings.custom_games.map((cg) => (
                      <div
                        key={cg.id}
                        className="flex items-center justify-between gap-3 py-2.5 px-3 rounded-xl bg-white/[0.04]"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">
                            {cg.name}
                          </div>
                          <div className="text-[11px] text-white/45 truncate">
                            {cg.exe_path}
                          </div>
                        </div>
                        {showRunners && cg.exe_path.toLowerCase().endsWith(".exe") && (
                          <WineRunnerSelect
                            runners={runners}
                            value={cg.runner ?? ""}
                            defaultLabel={pick("Par défaut", "Default", "Predeterminado", "Standard", "Domyślny")}
                            onChange={(r) => void setRunner(cg.id, r)}
                          />
                        )}
                        <button
                          onClick={() => void onRemoveCustomGame(cg.id)}
                          title={pick("Supprimer", "Delete", "Eliminar", "Löschen")}
                          className="w-7 h-7 rounded-full flex items-center justify-center text-white/45 hover:text-white hover:bg-white/12 transition shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === "plugins" && <PluginsPanel onPluginsChanged={onRescanSteam} />}

            {tab === "appearance" && (
              <div className="flex flex-col gap-5 pb-6">
                {onChangeUiDesign && <DesignPicker value={uiDesign} onChange={onChangeUiDesign} />}
                {/* Palette & Visual Atmosphere */}
                <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
                  <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
                    {pick(
                      "Couleurs & Atmosphère",
                      "Colors & Atmosphere",
                      "Colores y Atmósfera",
                      "Farben & Atmosphäre"
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Palette des graphiques d'activité",
                          "Activity charts palette",
                          "Paleta de gráficos de actividad",
                          "Farbpalette für Aktivitätsdiagramme"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Appliquée aux barres et calendriers d'activité",
                          "Applied to activity bars and heatmaps",
                          "Aplicada a barras y calendarios de actividad",
                          "Wird auf Balken und Aktivitätskalender angewendet"
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                      {PALETTES.map((p) => {
                        const on = (settings.accent_palette ?? "mono") === p.id;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() =>
                              void onUpdatePreferences({ accent_palette: p.id })
                            }
                            className={`flex items-center gap-2.5 rounded-xl p-2 pr-3 text-xs font-semibold transition ${
                              on
                                ? "bg-accent/15 ring-1 ring-accent/70 text-white"
                                : "bg-white/[0.05] text-white/70 hover:bg-white/10"
                            }`}
                          >
                            <span className="grid h-7 w-7 flex-none grid-cols-2 overflow-hidden rounded-lg">
                              {p.sw.map((c) => (
                                <i key={c} style={{ background: c }} />
                              ))}
                            </span>
                            <span>{p.label}</span>
                            {on && <Check className="w-3.5 h-3.5 ml-auto" />}
                          </button>
                        );
                      })}
                      <CustomColorButton
                        value={isCustomColor(settings.accent_palette ?? "") ? settings.accent_palette : null}
                        label={pick("Personnalisée", "Custom", "Personalizado", "Eigene", "Własny")}
                        onPick={(hex) => void onUpdatePreferences({ accent_palette: hex as AccentPalette })}
                      />
                    </div>
                  </div>


                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Vignette d'arrière-plan (Hero)",
                          "Background vignette (Hero)",
                          "Viñeta de fondo (Hero)",
                          "Hintergrund-Vignette (Hero)"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Contrôle l'assombrissement du fond pour la lisibilité du logo",
                          "Controls background darkening for logo readability",
                          "Controla el oscurecimiento del fondo para legibilidad del logo",
                          "Steuert die Hintergrundabdunklung für bessere Lesbarkeit"
                        )}
                      </div>
                    </div>
                    <div className="inline-flex rounded-full bg-white/[0.06] p-1 gap-1">
                      {(
                        [
                          ["light", pick("Légère", "Light", "Ligera", "Leicht")],
                          ["normal", pick("Normale", "Normal", "Normal", "Normal")],
                          ["dark", pick("Sombre", "Dark", "Oscura", "Dunkel")],
                        ] as [HeroVignette, string][]
                      ).map(([id, label]) => {
                        const on = (settings.hero_vignette ?? "normal") === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() =>
                              void onUpdatePreferences({ hero_vignette: id })
                            }
                            className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${
                              on
                                ? "bg-accent text-zinc-950"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                </div>

                {/* Interface Elements */}
                <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
                  <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
                    {pick(
                      "Éléments de l'interface",
                      "Interface elements",
                      "Elementos de la interfaz",
                      "Oberflächenelemente"
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Rangée « Joués récemment » (accueil)",
                          "\"Recently played\" row (home)",
                          "Fila «Jugados recientemente» (inicio)",
                          "Reihe „Zuletzt gespielt“ (Start)"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Jaquettes de vos derniers jeux en bas de l'accueil",
                          "Covers of your latest games at the bottom of the home page",
                          "Portadas de tus últimos juegos abajo en el inicio",
                          "Cover deiner letzten Spiele unten auf der Startseite"
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.show_favorites_bar ?? true}
                      label={pick(
                        "Afficher les jeux récents",
                        "Show recent games",
                        "Mostrar juegos recientes",
                        "Letzte Spiele anzeigen"
                      )}
                      onChange={(next) =>
                        void onUpdatePreferences({ show_favorites_bar: next })
                      }
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Pilule profil Steam (en haut)",
                          "Steam profile pill (top)",
                          "Píldora de perfil Steam (arriba)",
                          "Steam-Profil-Pille (oben)"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Affiche votre avatar et statut Steam en ligne",
                          "Shows your Steam avatar and online status",
                          "Muestra tu avatar y estado de Steam en línea",
                          "Zeigt deinen Steam-Avatar und Online-Status"
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.show_profile_pill ?? true}
                      label={pick(
                        "Afficher le profil Steam",
                        "Show Steam profile",
                        "Mostrar perfil Steam",
                        "Steam-Profil anzeigen"
                      )}
                      onChange={(next) =>
                        void onUpdatePreferences({ show_profile_pill: next })
                      }
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Dock amis Steam (à droite)",
                          "Steam friends dock (right)",
                          "Dock de amigos Steam (derecha)",
                          "Steam-Freunde-Dock (rechts)"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Affiche la pilule verticale des amis connectés",
                          "Shows the vertical pill of online friends",
                          "Muestra la píldora vertical de amigos conectados",
                          "Zeigt die vertikale Leiste der Online-Freunde"
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.show_friends ?? true}
                      label={pick(
                        "Afficher le dock amis Steam",
                        "Show Steam friends dock",
                        "Mostrar dock de amigos Steam",
                        "Steam-Freunde-Dock anzeigen"
                      )}
                      onChange={(next) =>
                        void onUpdatePreferences({ show_friends: next })
                      }
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Mode Low-End / Performance (sans animations)",
                          "Low-End / Performance Mode (no animations)",
                          "Modo Bajo Consumo / Rendimiento (sin animaciones)",
                          "Low-End / Performance-Modus (ohne Animationen)"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Coupe toutes les animations (Framer Motion, survols, flous) pour les petits PC portables",
                          "Disables all animations (Framer Motion, hover transitions, blur) for low-end laptops",
                          "Desactiva todas las animaciones y desenfoques para portátiles modestos",
                          "Deaktiviert alle Animationen und Unschärfe-Effekte für schwächere Laptops"
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.reduced_motion ?? false}
                      label={pick(
                        "Mode Low-End / Performance",
                        "Low-End / Performance Mode",
                        "Modo Bajo Consumo",
                        "Low-End-Modus"
                      )}
                      onChange={(next) =>
                        void onUpdatePreferences({ reduced_motion: next })
                      }
                    />
                  </div>
                </div>
                <DevThemesSection />
              </div>
            )}

            {tab === "system" && (
              <div className="flex flex-col gap-5 pb-6">
                {/* Language Selector */}
                <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
                      {pick("Langue", "Language", "Idioma", "Sprache")}
                    </div>
                    <div className="text-xs text-white/50 mt-1">
                      {pick(
                        "Langue de l'interface de Kuro",
                        "Kuro interface language",
                        "Idioma de la interfaz de Kuro",
                        "Sprache der Kuro-Oberfläche"
                      )}
                    </div>
                  </div>
                  <div className="inline-flex rounded-full bg-white/[0.06] p-1 gap-1">
                    {LANGUAGE_OPTIONS.map((opt) => {
                      const on = lang === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => void onUpdatePreferences({ language: opt.id })}
                          className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${
                            on
                              ? "bg-accent text-zinc-950"
                              : "text-white/65 hover:text-white"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Library & Launch Behavior */}
                <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
                  <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
                    {pick("Bibliothèque & Lancement", "Library & Launch", "Biblioteca y Lanzamiento", "Bibliothek & Start")}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick("Tri par défaut des jeux", "Default game sorting", "Orden predeterminado de juegos", "Standardsortierung der Spiele")}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick("Ordre d'affichage utilisé sur l'accueil et la grille", "Display order used on home and the grid", "Orden usado en inicio y en la cuadrícula", "Reihenfolge auf Startseite und Raster")}
                      </div>
                    </div>
                    <div className="inline-flex rounded-full bg-white/[0.06] p-1 gap-1">
                      {(
                        [
                          ["recent", pick("Récents", "Recent", "Recientes", "Zuletzt")],
                          ["playtime", pick("Temps", "Time", "Tiempo", "Spielzeit")],
                          ["name", "A–Z"],
                          ["size", pick("Taille", "Size", "Tamaño", "Größe")],
                        ] as [LibrarySortMode, string][]
                      ).map(([id, label]) => {
                        const on = (settings.default_sort ?? "recent") === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() =>
                              void onUpdatePreferences({ default_sort: id })
                            }
                            className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${
                              on
                                ? "bg-accent text-zinc-950"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Sélectionner au survol",
                          "Select on hover",
                          "Seleccionar al pasar el ratón",
                          "Beim Überfahren auswählen",
                          "Zaznaczaj po najechaniu"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Survoler un jeu le sélectionne dans la bibliothèque et le mode plein écran",
                          "Hovering a game selects it in the library and fullscreen mode",
                          "Pasar el ratón sobre un juego lo selecciona en la biblioteca y el modo pantalla completa",
                          "Überfahren wählt ein Spiel in der Bibliothek und im Vollbildmodus aus",
                          "Najechanie na grę zaznacza ją w bibliotece i trybie pełnoekranowym"
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.hover_select ?? false}
                      label={pick("Sélectionner au survol", "Select on hover", "Seleccionar al pasar el ratón", "Beim Überfahren auswählen", "Zaznaczaj po najechaniu")}
                      onChange={(next) => void onUpdatePreferences({ hover_select: next })}
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Masquer les jeux jamais lancés (liste rapide)",
                          "Hide unplayed games (quick list)",
                          "Ocultar juegos nunca jugados (lista rápida)",
                          "Ungespielte Spiele ausblenden (Schnellliste)"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Conserve uniquement vos jeux actifs à droite de l'accueil",
                          "Keeps only your active games on the right of home",
                          "Mantiene solo tus juegos activos a la derecha del inicio",
                          "Zeigt rechts auf der Startseite nur aktive Spiele"
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.hide_unplayed_quick ?? false}
                      label={pick(
                        "Masquer les jeux jamais lancés",
                        "Hide unplayed games",
                        "Ocultar juegos nunca jugados",
                        "Ungespielte Spiele ausblenden"
                      )}
                      onChange={(next) =>
                        void onUpdatePreferences({ hide_unplayed_quick: next })
                      }
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Réduire le launcher au lancement d'un jeu",
                          "Minimize launcher on game launch",
                          "Minimizar el launcher al iniciar un juego",
                          "Launcher beim Spielstart minimieren"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Minimise automatiquement la fenêtre quand vous cliquez sur JOUER",
                          "Automatically minimizes the window when you click PLAY",
                          "Minimiza automáticamente la ventana al pulsar JUGAR",
                          "Minimiert das Fenster automatisch beim Klick auf SPIELEN"
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.minimize_on_launch ?? false}
                      label={pick(
                        "Réduire au lancement",
                        "Minimize on launch",
                        "Minimizar al iniciar",
                        "Beim Start minimieren"
                      )}
                      onChange={(next) =>
                        void onUpdatePreferences({ minimize_on_launch: next })
                      }
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Fermer le launcher une fois le jeu lancé",
                          "Close the launcher once the game is running",
                          "Cerrar el launcher cuando el juego esté abierto",
                          "Launcher schließen, sobald das Spiel läuft",
                          "Zamknij launcher po uruchomieniu gry"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5 max-w-xl">
                        {pick(
                          "Libère de la mémoire pendant la partie : Battle.net, GOG Galaxy, HoYoPlay et l'appli Xbox sont fermés 45 s après le lancement. Steam, Epic, EA, Ubisoft, Rockstar et Riot restent ouverts : leurs jeux en ont besoin (DRM, anti-triche, succès, sauvegardes cloud).",
                          "Frees memory while you play: Battle.net, GOG Galaxy, HoYoPlay and the Xbox app close 45 s after the game starts. Steam, Epic, EA, Ubisoft, Rockstar and Riot stay open: their games need them (DRM, anti-cheat, achievements, cloud saves).",
                          "Libera memoria: Battle.net, GOG Galaxy, HoYoPlay y la app de Xbox se cierran 45 s después. Steam, Epic, EA, Ubisoft, Rockstar y Riot siguen abiertos.",
                          "Gibt Speicher frei: Battle.net, GOG Galaxy, HoYoPlay und die Xbox-App schließen 45 s nach dem Start. Steam, Epic, EA, Ubisoft, Rockstar und Riot bleiben offen.",
                          "Zwalnia pamięć: Battle.net, GOG Galaxy, HoYoPlay i aplikacja Xbox zamykają się 45 s po starcie. Steam, Epic, EA, Ubisoft, Rockstar i Riot zostają otwarte."
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.close_launcher_after_launch ?? false}
                      label={pick("Fermer le launcher", "Close launcher", "Cerrar launcher", "Launcher schließen", "Zamknij launcher")}
                      onChange={(next) => void onUpdatePreferences({ close_launcher_after_launch: next })}
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Continuer en arrière-plan à la fermeture",
                          "Keep running in the background when closed",
                          "Seguir en segundo plano al cerrar",
                          "Beim Schließen im Hintergrund weiterlaufen",
                          "Działaj w tle po zamknięciu"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "La croix range Kuro près de l'horloge : clips, boost et téléchargements continuent. Clic droit sur l'icône pour quitter.",
                          "The close button tucks Kuro next to the clock: clips, boost and downloads keep going. Right-click the icon to quit.",
                          "La X deja Kuro junto al reloj: clips, boost y descargas siguen. Clic derecho en el icono para salir.",
                          "Das X legt Kuro neben die Uhr: Clips, Boost und Downloads laufen weiter. Rechtsklick auf das Symbol zum Beenden.",
                          "X chowa Kuro obok zegara: klipy, boost i pobieranie działają dalej. Prawy klik na ikonie, aby wyjść."
                        )}
                      </div>
                    </div>
                    <CorbelSwitch
                      on={settings.close_to_tray ?? true}
                      label={pick(
                        "Arrière-plan",
                        "Background",
                        "Segundo plano",
                        "Hintergrund",
                        "W tle"
                      )}
                      onChange={(next) =>
                        void onUpdatePreferences({ close_to_tray: next })
                      }
                    />
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Fréquence de détection des jeux actifs",
                          "Active game detection frequency",
                          "Frecuencia de detección de juegos activos",
                          "Erkennungsfrequenz aktiver Spiele"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Intervalle de vérification des processus en cours",
                          "Check interval for running processes",
                          "Intervalo de comprobación de procesos activos",
                          "Prüfintervall für laufende Prozesse"
                        )}
                      </div>
                    </div>
                    <div className="inline-flex rounded-full bg-white/[0.06] p-1 gap-1">
                      {[3, 5, 10].map((sec) => {
                        const on = (settings.process_poll_secs ?? 3) === sec;
                        return (
                          <button
                            key={sec}
                            type="button"
                            onClick={() =>
                              void onUpdatePreferences({ process_poll_secs: sec })
                            }
                            className={`px-3.5 h-7 rounded-full text-xs font-semibold transition ${
                              on
                                ? "bg-accent text-zinc-950"
                                : "text-white/65 hover:text-white"
                            }`}
                          >
                            {sec}s
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <GamepadSettingsCard
                  enabled={settings.gamepad_enabled ?? true}
                  homeShortcut={settings.gamepad_home_shortcut ?? true}
                  onChange={onUpdateGamepadSettings}
                />

                <UpdaterSettingsCard
                  autoUpdate={settings.auto_update ?? true}
                  onChange={(next) => onUpdatePreferences({ auto_update: next })}
                  channel={settings.update_channel ?? "stable"}
                  onChannelChange={(next) => onUpdatePreferences({ update_channel: next })}
                />

                {/* Intégrations Discord */}
                <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
                      {pick(
                        "Intégrations Discord",
                        "Discord Integrations",
                        "Integraciones de Discord",
                        "Discord-Integrationen"
                      )}
                    </div>
                    {rpcStatus && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium ${
                          rpcStatus.connected
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-white/[0.08] text-white/60"
                        }`}
                      >
                        {rpcStatus.status}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Discord Rich Presence intégré",
                          "Built-in Discord Rich Presence",
                          "Discord Rich Presence integrado",
                          "Integrierte Discord Rich Presence"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Toujours actif automatiquement sur votre profil Discord (Dans Kuro + jeu en cours)",
                          "Always active automatically on your Discord profile (In Kuro + current game)",
                          "Siempre activo automáticamente en tu perfil de Discord (En Kuro + juego actual)",
                          "Automatisch immer auf deinem Discord-Profil aktiv (In Kuro + aktuelles Spiel)"
                        )}
                      </div>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/15 text-emerald-300 shrink-0">
                      {pick("Toujours actif", "Always active", "Siempre activo", "Immer aktiv")}
                    </span>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label className="text-xs font-medium text-white/75">
                      {pick(
                        "URL Webhook Discord (envoi clips 1 clic)",
                        "Discord Webhook URL (1-click clip sharing)",
                        "URL Webhook de Discord (envío de clips en 1 clic)",
                        "Discord-Webhook-URL (1-Klick-Clip-Versand)"
                      )}
                    </label>
                    <input
                      type="url"
                      value={webhookUrl}
                      onChange={(e) => setWebhookUrl(e.target.value)}
                      placeholder="https://discord.com/api/webhooks/..."
                      className="h-9 px-3.5 rounded-xl bg-white/[0.06] border border-white/10 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-white/30 transition"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={savingDiscord}
                      onClick={async () => {
                        setSavingDiscord(true);
                        try {
                          await onUpdateDiscordSettings(true, "", webhookUrl);
                          const st = await api.getDiscordRpcStatus();
                          setRpcStatus(st);
                        } finally {
                          setSavingDiscord(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-zinc-950 font-semibold text-xs hover:bg-zinc-100 transition disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>
                        {savingDiscord
                          ? pick(
                              "Enregistrement...",
                              "Saving...",
                              "Guardando...",
                              "Speichern..."
                            )
                          : pick(
                              "Enregistrer Webhook",
                              "Save Webhook",
                              "Guardar Webhook",
                              "Webhook speichern"
                            )}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Plateformes & Maintenance */}
                <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-5">
                  <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
                    {pick(
                      "Plateformes & Maintenance",
                      "Platforms & Maintenance",
                      "Plataformas y Mantenimiento",
                      "Plattformen & Wartung"
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Installation Steam détectée",
                          "Detected Steam installation",
                          "Instalación de Steam detectada",
                          "Erkannte Steam-Installation"
                        )}
                      </div>
                      <div className="text-xs text-white/55 mt-0.5 truncate">
                        {steamPath ??
                          pick("Non détecté", "Not detected", "No detectado", "Nicht erkannt")}
                        {steamGamesCount > 0
                          ? ` · ${steamGamesCount} ${pick("jeux", "games", "juegos", "Spiele")}`
                          : ""}
                        {profile
                          ? ` · ${pick("Compte actif", "Active account", "Cuenta activa", "Aktives Konto")} : ${profile.persona_name}`
                          : ""}
                      </div>
                    </div>
                    <button
                      onClick={onRescanSteam}
                      className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white text-zinc-950 font-semibold text-xs hover:bg-zinc-100 transition"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>{pick("Rescanner", "Rescan", "Reescanear", "Neu scannen")}</span>
                    </button>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Installation Epic Games détectée",
                          "Detected Epic Games installation",
                          "Instalación de Epic Games detectada",
                          "Erkannte Epic Games-Installation"
                        )}
                      </div>
                      <div className="text-xs text-white/55 mt-0.5 truncate">
                        {epicPath ??
                          pick("Non détecté", "Not detected", "No detectado", "Nicht erkannt")}
                        {epicPath
                          ? ` · ${epicGamesCount} ${pick("jeu(x) détecté(s)", "game(s) detected", "juego(s) detectado(s)", "Spiel(e) erkannt")}`
                          : ""}
                      </div>
                    </div>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Autres launchers PC (Riot, Battle.net, Ubisoft, EA, GOG, Xbox)",
                          "Other PC launchers (Riot, Battle.net, Ubisoft, EA, GOG, Xbox)",
                          "Otros launchers de PC (Riot, Battle.net, Ubisoft, EA, GOG, Xbox)",
                          "Andere PC-Launcher (Riot, Battle.net, Ubisoft, EA, GOG, Xbox)"
                        )}
                      </div>
                      <div className="text-xs text-white/55 mt-0.5 truncate">
                        {otherPlatformsList.length > 0
                          ? otherPlatformsList
                              .map((p) => `${p.label} (${p.count})`)
                              .join(" · ")
                          : pick(
                              "Aucun jeu tiers détecté",
                              "No third-party games detected",
                              "No se detectaron juegos de terceros",
                              "Keine Drittanbieter-Spiele erkannt"
                            )}
                      </div>
                    </div>
                  </div>

                  <LauncherDiagnosticsPanel />

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Fonds d'écran personnalisés",
                          "Custom wallpapers",
                          "Fondos de pantalla personalizados",
                          "Benutzerdefinierte Hintergründe"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {customHeroCount > 0
                          ? pick(
                              `${customHeroCount} fond(s) personnalisé(s) enregistré(s)`,
                              `${customHeroCount} custom wallpaper(s) saved`,
                              `${customHeroCount} fondo(s) personalizado(s) guardado(s)`,
                              `${customHeroCount} benutzerdefinierte(r) Hintergrund(e) gespeichert`,
`Zapisane własne tapety: ${customHeroCount}`
                            )
                          : pick(
                              "Aucun fond personnalisé enregistré",
                              "No custom wallpapers saved",
                              "No hay fondos personalizados guardados",
                              "Keine benutzerdefinierten Hintergründe gespeichert"
                            )}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={customHeroCount === 0}
                      onClick={() => void onResetCustomHeroes()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white transition disabled:opacity-40"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{pick("Réinitialiser", "Reset", "Restablecer", "Zurücksetzen")}</span>
                    </button>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Données & configuration locale",
                          "Local data & configuration",
                          "Datos y configuración local",
                          "Lokale Daten & Konfiguration"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Ouvrir le dossier contenant settings.json et vos journaux",
                          "Open the folder containing settings.json and logs",
                          "Abrir la carpeta con settings.json y registros",
                          "Ordner mit settings.json und Protokollen öffnen"
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void api.openAppDataFolder()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white transition"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>
                        {pick(
                          "Ouvrir le dossier",
                          "Open folder",
                          "Abrir carpeta",
                          "Ordner öffnen"
                        )}
                      </span>
                    </button>
                  </div>

                  <div className="border-t border-white/10 pt-4 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {pick(
                          "Désinstaller Kuro",
                          "Uninstall Kuro",
                          "Desinstalar Kuro",
                          "Kuro deinstallieren"
                        )}
                      </div>
                      <div className="text-xs text-white/50 mt-0.5">
                        {pick(
                          "Supprime les données locales et désinstalle l'application",
                          "Removes local data and uninstalls the application",
                          "Elimina los datos locales y desinstala la aplicación",
                          "Löscht lokale Daten und deinstalliert die Anwendung"
                        )}
                      </div>
                    </div>
                    {confirmUninstall ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmUninstall(false)}
                          className="px-3.5 py-2 rounded-full bg-white/[0.08] hover:bg-white/[0.15] text-xs font-medium text-white/80 transition"
                        >
                          {pick("Annuler", "Cancel", "Cancelar", "Abbrechen")}
                        </button>
                        <button
                          type="button"
                          onClick={() => void api.uninstallApp()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-rose-500 hover:bg-rose-400 text-xs font-semibold text-white transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>
                            {pick(
                              "Confirmer la désinstallation",
                              "Confirm uninstall",
                              "Confirmar desinstalación",
                              "Deinstallation bestätigen"
                            )}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmUninstall(true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-rose-500/15 hover:bg-rose-500/25 text-xs font-semibold text-rose-300 border border-rose-500/25 transition"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>
                          {pick(
                            "Désinstaller",
                            "Uninstall",
                            "Desinstalar",
                            "Deinstallieren"
                          )}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </AnimatePresence>
        </div>
      </div>
      </div>
    </motion.section>
  );
}

/** Installs missing capture deps (ffmpeg) and restarts the replay buffer from scratch. */
function CaptureRepairCard() {
  const { pick } = useI18n();
  const [state, setState] = useState<"idle" | "busy" | { ok: string } | { error: string }>("idle");
  const run = async () => {
    setState("busy");
    try {
      const status = await api.repairCapture();
      await refreshPlatformInfo();
      setState({
        ok: pick(
          `Replay actif (${status.encoder})`,
          `Replay running (${status.encoder})`,
          `Repetición activa (${status.encoder})`,
          `Replay läuft (${status.encoder})`,
          `Replay działa (${status.encoder})`
        ),
      });
    } catch (e) {
      setState({ error: String(e) });
    }
  };
  return (
    <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-wrap items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-white">
          {pick("Dépendances de capture", "Capture dependencies", "Dependencias de captura", "Aufnahme-Abhängigkeiten", "Zależności nagrywania")}
        </p>
        <p className={`mt-1 text-xs leading-relaxed ${typeof state === "object" && "error" in state ? "text-amber-300" : "text-white/50"}`}>
          {typeof state === "object"
            ? "error" in state
              ? state.error
              : state.ok
            : pick(
                "Installe FFmpeg s'il manque et relance le replay de zéro.",
                "Installs FFmpeg if it's missing and restarts replay from scratch.",
                "Instala FFmpeg si falta y reinicia la repetición desde cero.",
                "Installiert FFmpeg falls nötig und startet Replay neu.",
                "Instaluje FFmpeg, jeśli go brakuje, i uruchamia replay od nowa."
              )}
        </p>
      </div>
      <button
        type="button"
        disabled={state === "busy"}
        onClick={() => void run()}
        className="h-10 px-5 rounded-full bg-white text-zinc-950 text-sm font-semibold hover:bg-zinc-200 transition disabled:opacity-60"
      >
        {state === "busy"
          ? pick("Réparation…", "Repairing…", "Reparando…", "Repariere…", "Naprawianie…")
          : pick("Installer et réparer", "Install & repair", "Instalar y reparar", "Installieren & reparieren", "Zainstaluj i napraw")}
      </button>
    </div>
  );
}

function DevThemesSection() {
  const { pick } = useI18n();
  const { unlocked } = useDevTheme();
  const { overhauls } = usePluginRegistry();
  if (!unlocked && overhauls.length === 0) return null;
  return (
    <div className="rounded-2xl bg-white/[0.03] p-5 flex flex-col gap-3">
      <div className="text-xs font-medium text-white/35 uppercase tracking-wider">
        {pick("Thèmes dev", "Dev themes", "Temas dev", "Dev-Themes", "Motywy dev")}
      </div>
      <ThemeList />
    </div>
  );
}

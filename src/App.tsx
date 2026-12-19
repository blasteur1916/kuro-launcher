import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import type {
  AppSettings,
  BoostPreset,
  BoostSettings,
  CaptureItem,
  CaptureSettings,
  Game,
  LauncherPreferences,
  PlaytimeAnalytics,
  ProfileCustomization,
  ReplayStatus,
  SteamSocialData,
  ViewMode,
} from "./types";
import { api, playCaptureChime, type UpdateCheckResult } from "./lib/tauri";
import { checkForUpdates, hasPendingUpdate, installPendingUpdate } from "./lib/updater";
import { detectSystemLanguage, getActiveLanguage, I18nProvider, normalizeLang, pickText } from "./lib/i18n";
import { useGamepadNavigation } from "./lib/gamepadNav";
import { installSmoothWheelScroll } from "./lib/smoothScroll";
import { HeroBackdrop } from "./components/HeroBackdrop";
import { HeroDetails } from "./components/HeroDetails";
import { HomeShelf } from "./components/HomeShelf";
import { isHiddenFromHome, sortForHome, type HomeSort } from "./lib/homeVisibility";
import { FriendsButton, NavBar } from "./components/NavBar";
import { ClassicLeftDock } from "./components/classic/ClassicLeftDock";
import { ClassicTopBar } from "./components/classic/ClassicTopBar";
import { ClassicFriendsDock } from "./components/classic/ClassicFriendsDock";
import { ClassicHeroDetails } from "./components/classic/ClassicHeroDetails";
import { loadUiDesign, saveUiDesign, type UiDesign } from "./lib/uiDesign";
import { SteamAccountMenu } from "./components/SteamAccountMenu";
import { TopBar } from "./components/TopBar";
import type { SettingsTab } from "./components/SettingsView";
import { GameDossier } from "./components/GameDossier";
import { BrandLogo } from "./components/BrandLogo";
import { Download, X } from "lucide-react";
import { Toast, toastKind, type ToastMessage } from "./components/Toast";
import { dlog, watchFrames } from "./lib/debug";
import { refreshPlatformInfo } from "./lib/platformInfo";
import { DevThemeProvider, useDevThemeController } from "./themes/DevThemeContext";
import { ThemePicker, useLogoTaps } from "./themes/ThemePicker";
import type { ThemeLaunch } from "./themes/types";
import { syncLauncher, syncPlugins, usePluginRegistry } from "./plugins/host";
import { PluginTabView } from "./plugins/PluginTabView";

/** `--accent` (r g b) per palette: the colour of selected pills, tabs and chips. */
/** Polled data that didn't change keeps its old object: no re-render. */
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const ACCENT_RGB: Record<string, string> = {
  mono: "255 255 255",
  ocean: "86 163 217",
  sage: "143 209 173",
  amber: "246 201 108",
};

/** "r g b" for the --accent variable: a preset, or a custom "#rrggbb" color. */
const accentRgb = (palette: string): string => {
  if (/^#[0-9a-f]{6}$/i.test(palette)) {
    const n = parseInt(palette.slice(1), 16);
    return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
  }
  return ACCENT_RGB[palette] ?? ACCENT_RGB.mono;
};

// Settings (charts, plugins…) and Captures (video editor) are most of the UI
// code: split out so startup only parses the home screen, then preloaded once idle.
const EMPTY_IMAGES: Record<string, string> = {};

const loadSettingsView = () => import("./components/SettingsView");
const loadCapturesView = () => import("./components/CapturesView");
const SettingsView = lazy(() => loadSettingsView().then((m) => ({ default: m.SettingsView })));
const CapturesView = lazy(() => loadCapturesView().then((m) => ({ default: m.CapturesView })));
// Library and game pages: not needed for the first frame either.
const loadLibraryGrid = () => import("./components/LibraryGrid");
const loadGameDetails = () => import("./components/GameDetailsView");
const LibraryGrid = lazy(() => loadLibraryGrid().then((m) => ({ default: m.LibraryGrid })));
const GameDetailsView = lazy(() => loadGameDetails().then((m) => ({ default: m.GameDetailsView })));
const CatalogView = lazy(() => import("./components/CatalogView").then((m) => ({ default: m.CatalogView })));
const DownloadsView = lazy(() => import("./components/DownloadsView").then((m) => ({ default: m.DownloadsView })));
const BigScreenView = lazy(() => import("./components/BigScreenView").then((m) => ({ default: m.BigScreenView })));

export default function App() {
  const [games, setGames] = useState<Game[]>([]);
  const [runningGameIds, setRunningGameIds] = useState<Set<string>>(new Set());
  const [bigScreen, setBigScreen] = useState(false);
  const [detailsGameId, setDetailsGameId] = useState<string | null>(null);
  const [activeDownloads, setActiveDownloads] = useState(0);
  // Badge on "Downloads": a light check every 15 s while Kuro is visible.
  useEffect(() => {
    const check = () => {
      if (document.hidden) return;
      void api
        .getDownloads()
        .then((list) => setActiveDownloads(list.filter((d) => d.state === "downloading" || d.state === "installing" || d.state === "verifying").length))
        .catch(() => {});
    };
    check();
    const t = window.setInterval(check, 15_000);
    return () => window.clearInterval(t);
  }, []);
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const [customizeOnOpen, setCustomizeOnOpen] = useState(false);
  // Only for the page that just opened: any game opened later starts closed.
  useEffect(() => {
    if (!customizeOnOpen) return;
    const t = window.setTimeout(() => setCustomizeOnOpen(false), 0);
    return () => window.clearTimeout(t);
  }, [customizeOnOpen]);
  const [viewMode, setViewMode] = useState<ViewMode>("hero");
  // Switching page from the top bar leaves the game page.
  useEffect(() => {
    setDetailsGameId(null);
  }, [viewMode]);
  const [libraryFilter, setLibraryFilter] = useState<"all" | "favorites">("all");
  const [settings, setSettings] = useState<AppSettings>({
    steam_api_key: "",
    steam_id: "",
    favorites: [],
    custom_games: [],
    activity_log: {},
    game_daily_playtime: {},
    accent_palette: "mono",
    show_friends: true,
    show_favorites_bar: true,
    show_profile_pill: true,
    show_hero_teaser: true,
    right_list_count: 6,
    glass_intensity: "normal",
    hero_vignette: "normal",
    reduced_motion: false,
    default_sort: "recent",
    hide_unplayed_quick: false,
    minimize_on_launch: false,
    process_poll_secs: 3,
    auto_update: true,
    update_channel: "stable",
    language: detectSystemLanguage(),
    custom_heroes: {},
    capture: {
      clip_hotkey: "F9",
      screenshot_hotkey: "F8",
      bookmark_hotkey: "F10",
      replay_duration: 30,
      fps: 60,
      codec: "h264",
      quality: "medium",
      resolution: "native",
      include_cursor: true,
      auto_start_replay: false,
      auto_record_on_game: true,
      auto_clip_achievements: true,
      auto_clip_cs2_gsi: false,
      auto_clip_dota2_gsi: false,
      auto_clip_ocr: true,
      auto_clip_lol_api: true,
      auto_clip_cooldown_secs: 25,
      sound_feedback: true,
      custom_captures_dir: "",
      audio_device: "auto",
      mic_device: "none",
      mic_noise_suppression: true,
      max_storage_gb: 0,
      overlay_enabled: true,
      overlay_position: "top-right",
      clips_enabled: true,
    },
  });
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("activity");
  const prevViewRef = useRef<ViewMode>("hero");
  // Overlay -> overlay swaps are instant; only hero <-> overlay fades
  const [nav, setNav] = useState({ cur: "hero" as ViewMode, instant: false });
  if (nav.cur !== viewMode) {
    setNav({ cur: viewMode, instant: nav.cur !== "hero" && viewMode !== "hero" });
  }
  useEffect(() => {
    const from = prevViewRef.current;
    if (from !== viewMode) {
      dlog("nav", `view ${from} -> ${viewMode}`, { settingsTab });
      watchFrames(`${from}->${viewMode}`);
      prevViewRef.current = viewMode;
    }
  }, [viewMode, settingsTab]);
  useEffect(() => {
    dlog("nav", `settingsTab = ${settingsTab}`);
  }, [settingsTab]);
  const [analytics, setAnalytics] = useState<PlaytimeAnalytics>({
    daily_totals: {},
    game_daily_minutes: {},
    hourly_matrix: [
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
    ],
    total_sessions: 0,
    avg_session_mins: 0,
    recent_sessions: [],
  });
  const [steamPath, setSteamPath] = useState<string | null>(null);
  const [epicPath, setEpicPath] = useState<string | null>(null);
  const [social, setSocial] = useState<SteamSocialData | null>(null);
  const [refreshingLibrary, setRefreshingLibrary] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [justLaunched, setJustLaunched] = useState(false);
  const [themeLaunch, setThemeLaunch] = useState<ThemeLaunch | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [bootMessage, setBootMessage] = useState("");
  const [captures, setCaptures] = useState<CaptureItem[]>([]);
  const [replayStatus, setReplayStatus] = useState<ReplayStatus>({
    active: false,
    encoder: "",
    ffmpeg_available: true,
    replay_duration: 30,
    fps: 60,
    clip_hotkey: "F9",
    screenshot_hotkey: "F8",
    bookmark_hotkey: "F10",
    buffered_secs: 0,
    audio_active: false,
    mic_active: false,
    audio_device: "",
    active_game: null,
    last_error: null,
    last_event: null,
  });
  const [togglingReplay, setTogglingReplay] = useState(false);
  const [savingClip, setSavingClip] = useState(false);
  const [takingScreen, setTakingScreen] = useState(false);
  const [heroSelectionNonce, setHeroSelectionNonce] = useState(0);
  const [heroScrolled, setHeroScrolled] = useState(false);
  // "classic": the 1.x look (left dock, quick games top right, friends on the right).
  const [uiDesign, setUiDesign] = useState<UiDesign>(loadUiDesign);
  const classic = uiDesign === "classic";
  const changeUiDesign = useCallback((next: UiDesign) => {
    setUiDesign(next);
    saveUiDesign(next);
  }, []);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [installingUpdate, setInstallingUpdate] = useState(false);
  const [showUninstalledSteam, setShowUninstalledSteam] = useState<boolean>(() => {
    try {
      return localStorage.getItem("kuro_show_uninstalled_steam") === "1";
    } catch {
      return false;
    }
  });
  const [uninstalledSteamGames, setUninstalledSteamGames] = useState<Game[]>([]);
  const [loadingUninstalled, setLoadingUninstalled] = useState(false);
  const heroScrollRef = useRef<HTMLDivElement>(null);

  const lang = normalizeLang(settings.language);
  // Messages written by the backend (errors, Discord presence, tags) follow the UI language.
  useEffect(() => {
    void api.setUiLanguage(lang).catch(() => {});
  }, [lang]);
  const pick = (fr: string, en: string, es?: string, de?: string, pl?: string) =>
    pickText(lang, fr, en, es, de, pl);

  const showToast = useCallback((message: string) => {
    const kind = toastKind(message);
    // Errors stay a bit longer: they usually need reading.
    const durationMs = kind === "error" ? 5500 : Math.min(6000, 2800 + message.length * 25);
    const id = Date.now() + Math.random();
    setToast({ id, text: message, kind, durationMs });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, durationMs);
  }, []);

  const loadLibrary = useCallback(async () => {
    setRefreshingLibrary(true);
    try {
      const [
        fetchedGames,
        fetchedSettings,
        detectedPath,
        detectedEpicPath,
        fetchedAnalytics,
      ] = await Promise.all([
        api.getGames(),
        api.getSettings(),
        api.getSteamPath(),
        api.getEpicPath(),
        api.getPlaytimeAnalytics(),
      ]);
      setGames(fetchedGames);
      setSettings(fetchedSettings);
      setSteamPath(detectedPath);
      setEpicPath(detectedEpicPath);
      setAnalytics(fetchedAnalytics);
      setSelectedGameId((prev) => {
        if (prev && fetchedGames.some((g) => g.id === prev)) return prev;
        return fetchedGames[0]?.id ?? null;
      });
    } catch (err) {
      showToast(
        `${pick("Erreur de scan", "Scan error", "Error de escaneo", "Scan-Fehler", "Błąd skanowania")}: ${String(err)}`
      );
    } finally {
      setRefreshingLibrary(false);
    }
  }, [showToast]);

  const loadRunningGames = useCallback(async () => {
    try {
      const ids = await api.getRunningGames();
      // Same games as before (nearly every poll): keep the same Set, so the
      // whole app doesn't re-render every few seconds for nothing.
      setRunningGameIds((prev) => (prev.size === ids.length && ids.every((id) => prev.has(id)) ? prev : new Set(ids)));
    } catch {
      // Ignore transient process polling errors
    }
  }, []);

  const loadSocial = useCallback(async () => {
    try {
      const data = await api.getSteamSocial();
      setSocial((prev) => (sameJson(prev, data) ? prev : data));
    } catch {
      // Silently ignore network issues; local info remains available
    }
  }, []);

  const loadCaptures = useCallback(async () => {
    try {
      const [items, status] = await Promise.all([
        api.listCaptures(),
        api.getReplayStatus(),
      ]);
      dlog("captures", "list loaded", { count: items.length, replayActive: status.active });
      setCaptures(items);
      setReplayStatus(status);
    } catch (e) {
      dlog("captures", "list load failed", e);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const boot = async () => {
      const minDelay = new Promise<void>((resolve) => setTimeout(resolve, 650));
      setBootMessage(
        pick(
          "Scan des bibliothèques PC...",
          "Scanning PC game libraries...",
          "Escaneando bibliotecas de PC...",
          "PC-Bibliotheken werden gescannt..."
        )
      );
      await Promise.all([loadLibrary(), minDelay]);
      if (!active) return;
      setBootMessage(
        pick(
          "Préparation de l'interface...",
          "Preparing interface...",
          "Preparando la interfaz...",
          "Oberfläche wird vorbereitet..."
        )
      );
      setInitialLoading(false);
      window.setTimeout(() => {
        void loadLibraryGrid();
        void loadSettingsView();
        void loadCapturesView();
        void loadGameDetails();
      }, 1500);
    };
    void boot();
    void loadSocial();
    void loadRunningGames();
    void loadCaptures();
    return () => {
      active = false;
    };
  }, [loadLibrary, loadSocial, loadRunningGames, loadCaptures]);

  // Inertial wheel smoothing across every scrollable container
  useEffect(() => {
    return installSmoothWheelScroll(!(settings.reduced_motion ?? false));
  }, [settings.reduced_motion]);

  useEffect(() => {
    document.documentElement.style.setProperty(
      "--accent",
      accentRgb(settings.accent_palette ?? "mono")
    );
  }, [settings.accent_palette]);

  // The fullscreen mode also takes the whole screen; leaving it restores the window.
  const bigScreenMounted = useRef(false);
  useEffect(() => {
    if (!bigScreenMounted.current) {
      bigScreenMounted.current = true;
      return;
    }
    void getCurrentWindow().setFullscreen(bigScreen).catch(() => {});
  }, [bigScreen]);
  const exitBigScreen = useCallback(() => setBigScreen(false), []);

  // Escape closes the active overlay
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || viewMode === "hero") return;
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        (e.target as HTMLElement).blur();
        return;
      }
      setViewMode("hero");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [viewMode]);

  // Listen to global hotkey captures & runtime events emitted from Rust
  useEffect(() => {
    const unlistenCreated = listen<CaptureItem>("capture-created", (event) => {
      setCaptures((prev) => {
        if (prev.some((c) => c.id === event.payload.id)) return prev;
        return [event.payload, ...prev];
      });
    });

    // A kill-streak clip replaced by the longer one of the same fight.
    const unlistenDeleted = listen<string>("capture-deleted", (event) => {
      setCaptures((prev) => prev.filter((c) => c.path !== event.payload));
    });

    const unlistenNotice = listen<{
      message: string;
      kind: string;
      play_sound: boolean;
    }>("capture-notice", (event) => {
      showToast(event.payload.message);
      if (event.payload.play_sound) {
        if (event.payload.kind === "clip") playCaptureChime("clip");
        else if (event.payload.kind === "screenshot") playCaptureChime("screenshot");
      }
    });

    // Every minute while a game runs: only the play times changed. Refreshed
    // quietly (no full rescan, no spinner), and not at all while Kuro is
    // hidden behind the game: once, when it shows again.
    let playtimeStale = false;
    const refreshPlaytime = () => {
      playtimeStale = false;
      void Promise.all([api.getGames(), api.getPlaytimeAnalytics()])
        .then(([fetchedGames, fetchedAnalytics]) => {
          setGames((prev) => (sameJson(prev, fetchedGames) ? prev : fetchedGames));
          setAnalytics((prev) => (sameJson(prev, fetchedAnalytics) ? prev : fetchedAnalytics));
        })
        .catch(() => {});
    };
    const onVisibleAgain = () => {
      if (!document.hidden && playtimeStale) refreshPlaytime();
    };
    document.addEventListener("visibilitychange", onVisibleAgain);
    const unlistenPlaytime = listen("playtime-updated", () => {
      if (document.hidden) playtimeStale = true;
      else refreshPlaytime();
    });
    // A game was installed or removed in a launcher while Kuro is open.
    const unlistenLibrary = listen("library-changed", () => {
      void loadLibrary();
    });

    // Thumbnails finished generating in the background: swap them in without the refresh spinner
    const unlistenThumbs = listen("thumbs-updated", () => {
      void api.getGames().then(setGames).catch(() => {});
      void api.getUninstalledSteamGames().then(setUninstalledSteamGames).catch(() => {});
    });

    // Clipping toggled from the tray menu.
    const unlistenCaptureSettings = listen<AppSettings>("capture-settings-changed", (event) => {
      setSettings(event.payload);
    });

    const unlistenReplay = listen<ReplayStatus>(
      "replay-status-changed",
      (event) => {
        setReplayStatus(event.payload);
      }
    );

    // Tray menu: open a page directly.
    const unlistenVoice = listen<string>("voice-status", (event) => {
      showToast(
        event.payload === "listening"
          ? pick(
              "Commandes vocales actives : dites « Kuro clip »",
              "Voice commands on: say \"Kuro clip that\"",
              "Comandos de voz activos: di «Kuro clip that»",
              "Sprachbefehle aktiv: sag „Kuro clip that“",
              "Polecenia głosowe włączone: powiedz „Kuro clip that”"
            )
          : pick(`Commandes vocales : ${event.payload}`, `Voice commands: ${event.payload}`, `Comandos de voz: ${event.payload}`, `Sprachbefehle: ${event.payload}`, `Polecenia głosowe: ${event.payload}`)
      );
    });

    const unlistenOpenView = listen<string>("open-view", (event) => {
      if (event.payload === "downloads") setViewMode("downloads");
    });

    return () => {
      void unlistenOpenView.then((fn) => fn());
      void unlistenVoice.then((fn) => fn());
      void unlistenCreated.then((fn) => fn());
      void unlistenDeleted.then((fn) => fn());
      void unlistenNotice.then((fn) => fn());
      void unlistenPlaytime.then((fn) => fn());
      document.removeEventListener("visibilitychange", onVisibleAgain);
      void unlistenLibrary.then((fn) => fn());
      void unlistenReplay.then((fn) => fn());
      void unlistenCaptureSettings.then((fn) => fn());
      void unlistenThumbs.then((fn) => fn());
    };
  }, [showToast, loadLibrary]);

  // Poll running Steam / local .exe processes at user-configured interval
  useEffect(() => {
    const pollMs = Math.max(2, Math.min(15, settings.process_poll_secs ?? 3)) * 1000;
    // Paused while Kuro is minimized or hidden (usually: a game is being played).
    const interval = setInterval(() => {
      if (!document.hidden) void loadRunningGames();
    }, pollMs);
    const onVisible = () => {
      if (!document.hidden) void loadRunningGames();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadRunningGames, settings.process_poll_secs]);

  // Auto-refresh Steam profile & friends every 60 seconds
  useEffect(() => {
    // Skipped while Kuro is hidden: no network while a game is being played.
    const interval = setInterval(() => {
      if (!document.hidden) void loadSocial();
    }, 60_000);
    return () => clearInterval(interval);
  }, [loadSocial]);

  // Live telemetry polling while Captures overlay is open (buffered seconds, active game, audio state)
  useEffect(() => {
    if (viewMode !== "captures") return;
    const sync = () => {
      void api
        .getReplayStatus()
        .then((st) => {
          dlog("captures", "status poll", { active: st.active, buffered: st.buffered_secs, event: st.last_event });
          setReplayStatus((prev) => (sameJson(prev, st) ? prev : st));
        })
        .catch((e) => dlog("captures", "status poll failed", e));
    };
    sync();
    const interval = setInterval(() => {
      if (!document.hidden) sync();
    }, 4_000);
    return () => clearInterval(interval);
  }, [viewMode]);

  const sortedGames = useMemo(() => {
    const mode = settings.default_sort ?? "recent";
    const copy = [...games];
    copy.sort((a, b) => {
      if (mode === "name") return a.name.localeCompare(b.name);
      if (mode === "playtime") {
        return b.playtime_minutes - a.playtime_minutes || a.name.localeCompare(b.name);
      }
      if (mode === "size") {
        return b.size_on_disk - a.size_on_disk || a.name.localeCompare(b.name);
      }
      return b.last_played - a.last_played || a.name.localeCompare(b.name);
    });
    return copy;
  }, [games, settings.default_sort]);

  const customCoverIds = useMemo(() => new Set(Object.keys(settings.custom_covers ?? {})), [settings.custom_covers]);

  const detailsGame = useMemo(
    () =>
      detailsGameId
        ? sortedGames.find((g) => g.id === detailsGameId) ??
          uninstalledSteamGames.find((g) => g.id === detailsGameId) ??
          null
        : null,
    [detailsGameId, sortedGames, uninstalledSteamGames]
  );

  const selectedGame = useMemo(
    () =>
      sortedGames.find((g) => g.id === selectedGameId) ??
      uninstalledSteamGames.find((g) => g.id === selectedGameId) ??
      sortedGames.find((g) => !isHiddenFromHome(g, settings)) ??
      sortedGames[0] ??
      null,
    [sortedGames, uninstalledSteamGames, selectedGameId, settings]
  );

  const [homeSort, setHomeSort] = useState<HomeSort>(() => {
    try {
      const v = localStorage.getItem("kuro_home_sort");
      return v === "favorites" || v === "playtime" ? v : "recent";
    } catch {
      return "recent";
    }
  });
  // Home only shows the games the user wants there (tools like Wallpaper Engine stay off).
  const homeGames = useMemo(() => games.filter((g) => !isHiddenFromHome(g, settings)), [games, settings]);
  const recentGames = useMemo(() => {
    const list = sortForHome(homeGames, homeSort);
    return (list.length > 0 ? list : sortForHome(homeGames, "favorites")).slice(0, 14);
  }, [homeGames, homeSort]);

  const setHomeVisibility = async (game: Game, visible: boolean) => {
    try {
      setSettings(await api.setHomeVisibility(game.id, visible));
      showToast(
        visible
          ? pick(`${game.name} est de retour sur l'accueil`, `${game.name} is back on Home`, `${game.name} vuelve al inicio`, `${game.name} ist wieder auf der Startseite`, `${game.name} wraca na stronę główną`)
          : pick(
              `${game.name} masqué de l'accueil (toujours dans la bibliothèque)`,
              `${game.name} hidden from Home (still in your library)`,
              `${game.name} oculto del inicio (sigue en la biblioteca)`,
              `${game.name} auf der Startseite ausgeblendet (bleibt in der Bibliothek)`,
              `${game.name} ukryte na stronie głównej (nadal w bibliotece)`
            )
      );
    } catch (err) {
      showToast(String(err));
    }
  };

  // Classic design: favorites first, then recent games, in the top-right dock.
  const quickDockGames = useMemo(() => {
    const favs = homeGames.filter((g) => g.is_favorite);
    const seen = new Set(favs.map((g) => g.id));
    const merged = [...favs, ...sortForHome(homeGames, "recent").filter((g) => !seen.has(g.id))];
    const limit = Math.min(16, Math.max(4, settings.right_list_count ?? 10));
    return merged.slice(0, Math.max(favs.length, limit));
  }, [homeGames, settings.right_list_count]);

  // Classic design: the friends dock can be folded to a tab (remembered).
  const [friendsCollapsed, setFriendsCollapsed] = useState(() => {
    try {
      return localStorage.getItem("kuro.friendsDockCollapsed") === "1";
    } catch {
      return false;
    }
  });
  const toggleFriendsCollapsed = useCallback(() => {
    setFriendsCollapsed((prev) => {
      try {
        localStorage.setItem("kuro.friendsDockCollapsed", prev ? "0" : "1");
      } catch {
        // Storage unavailable: only this session remembers it.
      }
      return !prev;
    });
  }, []);
  const showFriends = classic && (settings.show_friends ?? true) && (social?.friends?.length ?? 0) > 0;
  // Pages leave room for the dock only while it's open.
  const hasFriendsDock = showFriends && !friendsCollapsed;

  const loadUninstalledSteam = useCallback(
    async (notify = false) => {
      setLoadingUninstalled(true);
      try {
        const list = await api.getUninstalledSteamGames();
        setUninstalledSteamGames(list);
        if (notify) {
          showToast(
            list.length > 0
              ? pick(
                  `${list.length} jeu(x) Steam non installé(s) trouvé(s)`,
                  `Found ${list.length} uninstalled Steam game(s)`
                )
              : pick(
                  "Aucun jeu Steam non installé détecté (profil privé ou tout est déjà installé)",
                  "No uninstalled Steam games found (private profile or all installed)"
                )
          );
        }
      } catch {
        // Ignore network/private profile errors silently
      } finally {
        setLoadingUninstalled(false);
      }
    },
    [pick, showToast]
  );

  useEffect(() => {
    if (showUninstalledSteam && uninstalledSteamGames.length === 0) {
      void loadUninstalledSteam(false);
    }
  }, [showUninstalledSteam, uninstalledSteamGames.length, loadUninstalledSteam]);

  // Playtime stats cover every owned game, not only installed ones.
  const triedUninstalledForStats = useRef(false);
  useEffect(() => {
    if (viewMode === "settings" && uninstalledSteamGames.length === 0 && !triedUninstalledForStats.current) {
      triedUninstalledForStats.current = true;
      void loadUninstalledSteam(false);
    }
  }, [viewMode, uninstalledSteamGames.length, loadUninstalledSteam]);

  const activityGames = useMemo(() => {
    const ids = new Set(games.map((g) => g.id));
    const played = uninstalledSteamGames.filter(
      (g) => !ids.has(g.id) && (g.playtime_minutes > 0 || g.last_played > 0)
    );
    return played.length > 0 ? [...games, ...played] : games;
  }, [games, uninstalledSteamGames]);

  const handleToggleShowUninstalled = () => {
    setShowUninstalledSteam((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("kuro_show_uninstalled_steam", next ? "1" : "0");
      } catch {
        // Ignore
      }
      if (next) {
        void loadUninstalledSteam(true);
      }
      return next;
    });
  };

  const handlePlay = async (game: Game) => {
    if (game.source === "steam" && !game.install_dir && game.appid) {
      try {
        await api.installSteamGame(game.appid);
        showToast(
          pick(
            `Installation Steam ouverte pour ${game.name}`,
            `Opened Steam install for ${game.name}`,
            `Instalación de Steam abierta para ${game.name}`,
            `Steam-Installation für ${game.name} geöffnet`
          )
        );
      } catch (err) {
        showToast(`${pick("Erreur", "Error", "Error", "Fehler")}: ${String(err)}`);
      }
      return;
    }

    setLaunching(true);
    const nonce = Date.now();
    setThemeLaunch({ game, status: "running", nonce });
    try {
      await api.launchGame(game.id, game.source, game.exe_path);
      setThemeLaunch({ game, status: "ok", nonce });
      setJustLaunched(true);
      showToast(
        pick(
          `Lancement de ${game.name}`,
          `Launching ${game.name}`,
          `Iniciando ${game.name}`,
          `Starte ${game.name}`,
          `Uruchamianie: ${game.name}`
        )
      );
      setTimeout(() => setJustLaunched(false), 2500);
      setTimeout(() => void loadRunningGames(), 1500);
      const updatedSettings = await api.getSettings();
      setSettings(updatedSettings);
      if (updatedSettings.minimize_on_launch) {
        void getCurrentWindow().minimize();
      }
    } catch (err) {
      setThemeLaunch({ game, status: "error", message: String(err), nonce });
      showToast(
        `${pick("Erreur", "Error", "Error", "Fehler")}: ${String(err)}`
      );
    } finally {
      setLaunching(false);
    }
  };

  const handleStop = async (game: Game) => {
    setStopping(true);
    try {
      await api.stopGame(game.id, game.source, game.exe_path);
      showToast(
        pick(
          `${game.name} arrêté`,
          `${game.name} stopped`,
          `${game.name} detenido`,
          `${game.name} beendet`,
          `Zatrzymano: ${game.name}`
        )
      );
      await loadRunningGames();
    } catch (err) {
      showToast(
        `${pick("Erreur arrêt", "Stop error", "Error al detener", "Stopp-Fehler")}: ${String(err)}`
      );
    } finally {
      setStopping(false);
    }
  };

  const handleToggleFavorite = async (game: Game) => {
    try {
      const updatedFavs = await api.toggleFavorite(game.id);
      const favSet = new Set(updatedFavs);
      setGames((prev) =>
        prev.map((g) => ({ ...g, is_favorite: favSet.has(g.id) }))
      );
      setSettings((prev) => ({ ...prev, favorites: updatedFavs }));
    } catch (err) {
      showToast(
        `${pick("Erreur favoris", "Favorites error", "Error de favoritos", "Favoriten-Fehler")}: ${String(err)}`
      );
    }
  };

  const handleUpdatePreferences = async (patch: Partial<LauncherPreferences>) => {
    const nextPrefs: LauncherPreferences = {
      accent_palette: patch.accent_palette ?? settings.accent_palette ?? "mono",
      show_friends: patch.show_friends ?? settings.show_friends ?? true,
      show_favorites_bar:
        patch.show_favorites_bar ?? settings.show_favorites_bar ?? true,
      show_profile_pill:
        patch.show_profile_pill ?? settings.show_profile_pill ?? true,
      show_hero_teaser: patch.show_hero_teaser ?? settings.show_hero_teaser ?? true,
      right_list_count: patch.right_list_count ?? settings.right_list_count ?? 6,
      glass_intensity: patch.glass_intensity ?? settings.glass_intensity ?? "normal",
      hero_vignette: patch.hero_vignette ?? settings.hero_vignette ?? "normal",
      reduced_motion: patch.reduced_motion ?? settings.reduced_motion ?? false,
      default_sort: patch.default_sort ?? settings.default_sort ?? "recent",
      hide_unplayed_quick:
        patch.hide_unplayed_quick ?? settings.hide_unplayed_quick ?? false,
      hover_select: patch.hover_select ?? settings.hover_select ?? false,
      minimize_on_launch:
        patch.minimize_on_launch ?? settings.minimize_on_launch ?? false,
      close_to_tray: patch.close_to_tray ?? settings.close_to_tray ?? true,
      close_launcher_after_launch: patch.close_launcher_after_launch ?? settings.close_launcher_after_launch ?? false,
      process_poll_secs: patch.process_poll_secs ?? settings.process_poll_secs ?? 3,
      language: patch.language ?? settings.language ?? detectSystemLanguage(),
      auto_update: patch.auto_update ?? settings.auto_update ?? true,
      update_channel: patch.update_channel ?? settings.update_channel,
    };
    // Show the change right away; the saved settings replace it when they arrive.
    setSettings((prev) => ({ ...prev, ...nextPrefs }));
    try {
      setSettings(await api.updatePreferences(nextPrefs));
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleUpdateProfileCustom = async (profile: ProfileCustomization) => {
    const updated = await api.updateProfileCustomization(profile);
    setSettings(updated);
    showToast(
      pick(
        "Profil mis à jour",
        "Profile updated",
        "Perfil actualizado",
        "Profil aktualisiert"
      )
    );
  };

  const handleResetCustomHeroes = async () => {
    const updated = await api.resetCustomHeroes();
    setSettings(updated);
    await loadLibrary();
    showToast(
      pick(
        "Fonds d'écran personnalisés réinitialisés",
        "Custom wallpapers reset",
        "Fondos personalizados restablecidos",
        "Benutzerdefinierte Hintergründe zurückgesetzt"
      )
    );
  };

  const handleUpdateCaptureSettings = async (capture: CaptureSettings) => {
    const updated = await api.updateCaptureSettings(capture);
    setSettings(updated);
    const status = await api.getReplayStatus();
    setReplayStatus(status);
    showToast(
      pick(
        "Paramètres de capture mis à jour",
        "Capture settings updated",
        "Ajustes de captura actualizados",
        "Aufnahmeeinstellungen aktualisiert"
      )
    );
  };

  const handleUpdateBoostSettings = async (boost: BoostSettings) => {
    const updated = await api.updateBoostSettings(boost);
    setSettings(updated);
    showToast(
      pick(
        "Paramètres Kuro Boost mis à jour",
        "Kuro Boost settings updated",
        "Ajustes de Kuro Boost actualizados",
        "Kuro Boost-Einstellungen aktualisiert"
      )
    );
  };

  const handleApplyBoostPreset = async (preset: BoostPreset) => {
    const updated = await api.applyBoostPreset(preset);
    setSettings(updated);
    showToast(
      pick(
        `Profil ${preset} activé`,
        `${preset} profile activated`,
        `Perfil ${preset} activado`,
        `Profil ${preset} aktiviert`,
        `Aktywowano profil ${preset}`
      )
    );
  };

  const handleUpdateGamepadSettings = async (enabled: boolean, homeShortcut: boolean) => {
    try {
      setSettings(await api.updateGamepadSettings(enabled, homeShortcut));
    } catch (err) {
      showToast(`${pick("Erreur", "Error", "Error", "Fehler", "Błąd")}: ${String(err)}`);
    }
  };

  useGamepadNavigation(settings.gamepad_enabled ?? true, {
    onMenu: () => setViewMode(viewMode === "settings" ? "hero" : "settings"),
    onHome: () => setViewMode("hero"),
  });

  const handleUpdateDiscordSettings = async (
    enabled: boolean,
    clientId: string,
    webhookUrl: string
  ) => {
    try {
      const updated = await api.updateDiscordSettings(enabled, clientId, webhookUrl);
      setSettings(updated);
      showToast(
        pick(
          "Paramètres Discord enregistrés",
          "Discord settings saved",
          "Ajustes de Discord guardados",
          "Discord-Einstellungen gespeichert"
        )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur Discord", "Discord error", "Error de Discord", "Discord-Fehler")}: ${String(err)}`
      );
    }
  };

  const handleSetCustomCover = async (gameId: string, url: string) => {
    try {
      setSettings(await api.setCustomCover(gameId, url));
      await loadLibrary();
      showToast(
        url
          ? pick("Image du jeu mise à jour", "Game image updated", "Imagen del juego actualizada", "Spielbild aktualisiert", "Zaktualizowano obraz gry")
          : pick("Image d'origine restaurée", "Original image restored", "Imagen original restaurada", "Originalbild wiederhergestellt", "Przywrócono oryginalny obraz")
      );
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleSetCustomLogo = async (gameId: string, url: string) => {
    try {
      setSettings(await api.setCustomLogo(gameId, url));
      await loadLibrary();
      showToast(
        url
          ? pick("Logo mis à jour", "Logo updated", "Logo actualizado", "Logo aktualisiert", "Zaktualizowano logo")
          : pick("Logo d'origine restauré", "Original logo restored", "Logo original restaurado", "Originallogo wiederhergestellt", "Przywrócono oryginalne logo")
      );
    } catch (err) {
      showToast(String(err));
    }
  };

  const handleSetCustomHero = async (gameId: string, heroUrl: string) => {
    const updated = await api.setCustomHero(gameId, heroUrl);
    setSettings(updated);
    await loadLibrary();
    showToast(
      heroUrl.trim()
        ? pick(
            "Fond d'écran mis à jour",
            "Wallpaper updated",
            "Fondo de pantalla actualizado",
            "Hintergrundbild aktualisiert"
          )
        : pick(
            "Fond d'écran par défaut restauré",
            "Default wallpaper restored",
            "Fondo predeterminado restaurado",
            "Standard-Hintergrund wiederhergestellt"
          )
    );
  };

  const handleOpenFolder = async (game: Game) => {
    try {
      await api.openGameFolder(game.id, game.source, game.exe_path);
    } catch (err) {
      showToast(
        `${pick("Erreur", "Error", "Error", "Fehler")}: ${String(err)}`
      );
    }
  };

  const handleRepairCapture = async () => {
    const status = await api.repairCapture();
    setReplayStatus(status);
    await refreshPlatformInfo();
    showToast(
      pick(
        `Replay réparé (${status.encoder})`,
        `Replay repaired (${status.encoder})`,
        `Repetición reparada (${status.encoder})`,
        `Replay repariert (${status.encoder})`,
        `Replay naprawiony (${status.encoder})`
      )
    );
  };

  const handleToggleReplay = async () => {
    setTogglingReplay(true);
    try {
      // Turned off in Settings: switching it back on goes through the setting.
      if (!replayStatus.active && settings.capture.clips_enabled === false) {
        setSettings(await api.updateCaptureSettings({ ...settings.capture, clips_enabled: true }));
        setReplayStatus(await api.getReplayStatus());
        return;
      }
      const status = replayStatus.active
        ? await api.stopReplayBuffer()
        : await api.startReplayBuffer();
      setReplayStatus(status);
      showToast(
        status.active
          ? pick(
              `Replay ${status.replay_duration}s activé (${status.encoder})`,
              `Replay ${status.replay_duration}s enabled (${status.encoder})`,
              `Repetición ${status.replay_duration}s activada (${status.encoder})`,
              `Replay ${status.replay_duration}s aktiv (${status.encoder})`,
              `Replay ${status.replay_duration} s włączony (${status.encoder})`
            )
          : pick(
              "Replay désactivé",
              "Replay disabled",
              "Repetición desactivada",
              "Replay deaktiviert"
            )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur Replay", "Replay error", "Error de repetición", "Replay-Fehler")}: ${String(err)}`
      );
    } finally {
      setTogglingReplay(false);
    }
  };

  const handleSaveClip = async () => {
    setSavingClip(true);
    try {
      const clip = await api.saveReplayClip();
      setCaptures((prev) => [clip, ...prev]);
      if (settings.capture.sound_feedback) playCaptureChime("clip");
      showToast(
        pick(
          "Clip sauvegardé",
          "Clip saved",
          "Clip guardado",
          "Clip gespeichert"
        )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur clip", "Clip error", "Error de clip", "Clip-Fehler")}: ${String(err)}`
      );
    } finally {
      setSavingClip(false);
    }
  };

  const handleTakeScreenshot = async () => {
    setTakingScreen(true);
    try {
      const shot = await api.takeScreenshot();
      setCaptures((prev) => [shot, ...prev]);
      if (settings.capture.sound_feedback) playCaptureChime("screenshot");
      showToast(
        pick(
          "Capture d'écran enregistrée",
          "Screenshot saved",
          "Captura de pantalla guardada",
          "Screenshot gespeichert"
        )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur capture", "Screenshot error", "Error de captura", "Aufnahmefehler")}: ${String(err)}`
      );
    } finally {
      setTakingScreen(false);
    }
  };

  const handleDeleteCapture = async (path: string) => {
    try {
      await api.deleteCapture(path);
      setCaptures((prev) => prev.filter((c) => c.path !== path));
      showToast(
        pick(
          "Capture supprimée",
          "Capture deleted",
          "Captura eliminada",
          "Aufnahme gelöscht"
        )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur suppression", "Delete error", "Error al eliminar", "Löschfehler")}: ${String(err)}`
      );
    }
  };

  const handleOpenCapturesFolder = async () => {
    try {
      await api.openCapturesFolder();
    } catch (err) {
      showToast(
        `${pick("Erreur", "Error", "Error", "Fehler")}: ${String(err)}`
      );
    }
  };

  const handleTogglePinCapture = async (filename: string) => {
    try {
      const pinned = await api.togglePinCapture(filename);
      setCaptures((prev) =>
        prev.map((c) => (c.filename === filename ? { ...c, pinned } : c))
      );
      showToast(
        pinned
          ? pick("Clip épinglé", "Clip pinned", "Clip fijado", "Clip angeheftet")
          : pick(
              "Épingle retirée",
              "Pin removed",
              "Fijación quitada",
              "Anheftung entfernt"
            )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur", "Error", "Error", "Fehler")}: ${String(err)}`
      );
    }
  };

  const handleCopyCapture = async (path: string) => {
    try {
      await api.copyCaptureToClipboard(path);
      showToast(
        pick(
          "Copié — faites Ctrl+V sur Discord",
          "Copied — press Ctrl+V on Discord",
          "Copiado — pulsa Ctrl+V en Discord",
          "Kopiert — drücke Strg+V in Discord"
        )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur copie", "Copy error", "Error al copiar", "Kopierfehler")}: ${String(err)}`
      );
    }
  };

  const handleSendToDiscord = async (path: string) => {
    if (!settings.discord_webhook_url?.trim()) {
      showToast(
        pick(
          "Configurez votre Webhook Discord dans Paramètres → Système",
          "Configure your Discord Webhook in Settings → System",
          "Configura tu Webhook de Discord en Ajustes → Sistema",
          "Konfiguriere deinen Discord-Webhook unter Einstellungen → System"
        )
      );
      setSettingsTab("system");
      setViewMode("settings");
      return;
    }
    try {
      const msg = await api.sendCaptureToDiscordWebhook(path);
      showToast(msg);
    } catch (err) {
      showToast(
        `${pick("Erreur Discord", "Discord error", "Error de Discord", "Discord-Fehler")}: ${String(err)}`
      );
    }
  };

  const handleAddBookmark = async () => {
    try {
      await api.addTimelineBookmark(
        pick(
          "Marqueur manuel",
          "Manual bookmark",
          "Marcador manual",
          "Manuelle Markierung"
        )
      );
      showToast(
        pick(
          "Marqueur posé sur le replay",
          "Bookmark placed on replay",
          "Marcador colocado en la repetición",
          "Markierung im Replay gesetzt"
        )
      );
    } catch (err) {
      showToast(
        `${pick("Erreur marqueur", "Bookmark error", "Error de marcador", "Markierungsfehler")}: ${String(err)}`
      );
    }
  };

  const handleAddCustomGame = async (
    name: string,
    exePath: string,
    heroUrl?: string,
    coverUrl?: string
  ) => {
    const created = await api.addCustomGame(name, exePath, heroUrl, coverUrl);
    await loadLibrary();
    setSelectedGameId(created.id);
    // No art given: open its page with the image picker (SteamGridDB) right away.
    if (!heroUrl && !coverUrl) {
      setCustomizeOnOpen(true);
      setDetailsGameId(created.id);
    }
    showToast(
      pick(
        `${created.name} ajouté à la bibliothèque`,
        `${created.name} added to library`,
        `${created.name} añadido a la biblioteca`,
        `${created.name} zur Bibliothek hinzugefügt`,
        `Dodano do biblioteki: ${created.name}`
      )
    );
  };

  const handleRemoveCustomGame = async (gameId: string) => {
    await api.removeCustomGame(gameId);
    await loadLibrary();
    showToast(
      pick(
        "Jeu local supprimé",
        "Local game removed",
        "Juego local eliminado",
        "Lokales Spiel entfernt"
      )
    );
  };

  const autoUpdateRef = useRef(settings.auto_update ?? true);
  autoUpdateRef.current = settings.auto_update ?? true;
  const runningGameIdsRef = useRef(runningGameIds);
  runningGameIdsRef.current = runningGameIds;

  const isUpdateDismissed = (version: string) => {
    try {
      return localStorage.getItem("kuro_dismissed_update") === version;
    } catch {
      return false;
    }
  };

  /** Pre-updater releases (no latest.json) and .deb/.rpm installs: GitHub API + installer download. */
  const runLegacyUpdateCheck = useCallback(async () => {
    try {
      const res = await api.checkForUpdate();
      if (res.update_available && !isUpdateDismissed(res.latest_version)) {
        setAvailableUpdate(res);
      }
    } catch {
      // Offline or GitHub rate limit: fail silently
    }
  }, []);

  const runUpdateCheck = useCallback(async () => {
    let update;
    try {
      update = await checkForUpdates();
    } catch {
      await runLegacyUpdateCheck();
      return;
    }
    if (!update) return;
    const bannerInfo: UpdateCheckResult = {
      current_version: update.currentVersion,
      latest_version: update.version,
      update_available: true,
      release_url:
        update.channel === "dev"
          ? "https://github.com/Kurolauncher/kuro-launcher/releases/tag/dev-latest"
          : `https://github.com/Kurolauncher/kuro-launcher/releases/tag/v${update.version}`,
      download_url: null,
      asset_name: null,
      notes: update.body ?? "",
    };
    // Never restart Kuro under a running game: it tracks playtime and boosts.
    const gameRunning = await api
      .getRunningGames()
      .then((ids) => ids.length > 0)
      .catch(() => runningGameIdsRef.current.size > 0);
    if (autoUpdateRef.current && !gameRunning && !update.downgrade) {
      showToast(
        pickText(
          getActiveLanguage(),
          `Mise à jour vers Kuro v${update.version} en arrière-plan…`,
          `Updating to Kuro v${update.version} in the background…`,
          `Actualizando a Kuro v${update.version} en segundo plano…`,
          `Kuro v${update.version} wird im Hintergrund installiert…`,
          `Aktualizacja do Kuro v${update.version} w tle…`
        )
      );
      try {
        await installPendingUpdate();
        return;
      } catch {
        // .deb/.rpm installs can't self-update: offer the package instead
        await runLegacyUpdateCheck();
        return;
      }
    }
    if (!isUpdateDismissed(update.version)) setAvailableUpdate(bannerInfo);
  }, [runLegacyUpdateCheck, showToast]);

  useEffect(() => {
    if (initialLoading) return;
    const first = window.setTimeout(() => void runUpdateCheck(), 2500);
    const periodic = window.setInterval(() => void runUpdateCheck(), 6 * 60 * 60 * 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(periodic);
    };
  }, [initialLoading, runUpdateCheck]);

  const handleInstallUpdate = async () => {
    if (!availableUpdate) return;
    if (!availableUpdate.download_url && hasPendingUpdate()) {
      setInstallingUpdate(true);
      try {
        await installPendingUpdate();
      } catch {
        // .deb/.rpm installs can't self-update: swap in the package download
        setAvailableUpdate(null);
        await runLegacyUpdateCheck();
      } finally {
        setInstallingUpdate(false);
      }
      return;
    }
    if (!availableUpdate.download_url || !availableUpdate.asset_name) {
      void api.openReleasePage(availableUpdate.release_url).catch(() => {});
      return;
    }
    setInstallingUpdate(true);
    try {
      showToast(
        pick(
          `Téléchargement de Kuro v${availableUpdate.latest_version}...`,
          `Downloading Kuro v${availableUpdate.latest_version}...`
        )
      );
      await api.downloadAndInstallUpdate(
        availableUpdate.download_url,
        availableUpdate.asset_name
      );
      showToast(
        pick(
          "Installeur lancé !",
          "Installer launched!"
        )
      );
    } catch (err) {
      showToast(
        pick(
          `Mise à jour impossible: ${String(err)}`,
          `Update failed: ${String(err)}`
        )
      );
    } finally {
      setInstallingUpdate(false);
    }
  };

  const handleDismissUpdate = () => {
    if (availableUpdate) {
      try {
        localStorage.setItem("kuro_dismissed_update", availableUpdate.latest_version);
      } catch {
        // Ignore
      }
    }
    setAvailableUpdate(null);
  };

  const devTheme = useDevThemeController(
    {
      theme: settings.dev_theme ?? "",
      unlocked: settings.dev_themes_unlocked ?? false,
      options: settings.dev_theme_options ?? {},
    },
    (next) => {
      setSettings((prev) => ({
        ...prev,
        dev_theme: next.theme,
        dev_themes_unlocked: next.unlocked,
        dev_theme_options: next.options,
      }));
      void api.updateDevTheme(next.theme, next.unlocked, next.options).then(setSettings).catch(() => {});
    }
  );
  const logoTaps = useLogoTaps(() => {
    devTheme.unlock();
    devTheme.setPickerOpen(true);
  });
  const ThemeNav = devTheme.theme?.components?.NavBar ?? NavBar;
  const ThemeHome = devTheme.theme?.components?.Home;
  const ThemeLibrary = devTheme.theme?.components?.Library;
  const ThemeLaunchOverlay = devTheme.theme?.components?.LaunchOverlay;
  const ThemeOverlay = devTheme.theme?.components?.Overlay;
  const pluginTabs = usePluginRegistry().tabs;
  const activePluginTab = pluginTabs.find((t) => t.view === viewMode);
  const navTabs = useMemo(() => pluginTabs.map(({ view, label }) => ({ view, label })), [pluginTabs]);

  useEffect(() => {
    void syncPlugins();
  }, []);

  // Community plugins read the launcher through this bridge (src/plugins/host.ts).
  useEffect(() => {
    syncLauncher(
      {
        games: sortedGames,
        runningGameIds,
        selectedGame,
        activeView: viewMode,
        language: lang,
        customCovers: settings.custom_covers ?? EMPTY_IMAGES,
        customHeroes: settings.custom_heroes ?? EMPTY_IMAGES,
        customLogos: settings.custom_logos ?? EMPTY_IMAGES,
      },
      {
        play: (g) => void handlePlay(g),
        stop: (g) => void handleStop(g),
        select: handleSelectGame,
        openDetails: (g) => setDetailsGameId(g.id),
        navigate: (mode) => {
          if (mode === "library") setLibraryFilter("all");
          setViewMode(mode);
        },
        toast: showToast,
        setCover: (g, url) => handleSetCustomCover(g.id, url),
        setHero: (g, url) => handleSetCustomHero(g.id, url),
        setLogo: (g, url) => handleSetCustomLogo(g.id, url),
      }
    );
  });

  // Tray menu: "Recent games" launches, the quick links open a page.
  const trayActions = useRef({ games: sortedGames, play: handlePlay, navigate: (_: ViewMode) => {} });
  trayActions.current = {
    games: sortedGames,
    play: handlePlay,
    navigate: (mode) => {
      if (mode === "library") setLibraryFilter("all");
      setViewMode(mode);
    },
  };
  useEffect(() => {
    const unlisten = listen<{ action: "play"; id: string } | { action: "navigate"; view: ViewMode }>("tray-action", ({ payload }) => {
      const t = trayActions.current;
      if (payload.action === "navigate") t.navigate(payload.view);
      else {
        const game = t.games.find((g) => g.id === payload.id);
        if (game) void t.play(game);
      }
    });
    return () => void unlisten.then((fn) => fn());
  }, []);
  const trayRecent = useMemo(
    () =>
      sortedGames
        .filter((g) => g.last_played > 0)
        .sort((a, b) => b.last_played - a.last_played)
        .slice(0, 8)
        .map((g) => ({ id: g.id, name: g.name })),
    [sortedGames]
  );
  useEffect(() => {
    void api.setTrayRecent(trayRecent).catch(() => {});
  }, [trayRecent]);

  // A plugin tab that disappears (plugin turned off) sends the user home.
  useEffect(() => {
    if (viewMode.startsWith("plugin:") && !activePluginTab) setViewMode("hero");
  }, [viewMode, activePluginTab]);
  const openLibrary = () => {
    setLibraryFilter("all");
    setViewMode("library");
  };

  const handleSelectGame = (game: Game) => {
    setSelectedGameId(game.id);
    setHeroSelectionNonce((n) => n + 1);
    if (viewMode !== "hero") {
      setViewMode("hero");
    }
    heroScrollRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <I18nProvider language={lang}>
      <DevThemeProvider value={devTheme}>
      <MotionConfig reducedMotion={settings.reduced_motion ? "always" : "user"}>
      <div className={`relative h-screen w-screen overflow-hidden bg-zinc-950 text-white select-none ${settings.reduced_motion ? "perf-eco" : ""} ${classic ? "kuro-classic" : ""}`}>
        {/* Dynamic Hero Background (randomized on selection unless custom, plus slideshow) */}
        {!ThemeHome && <HeroBackdrop
          game={selectedGame}
          dimmed={viewMode !== "hero"}
          vignette={settings.hero_vignette ?? "normal"}
          hasCustomHero={Boolean(
            selectedGame && settings.custom_heroes?.[selectedGame.id]
          )}
          reducedMotion={settings.reduced_motion ?? false}
          selectionNonce={heroSelectionNonce}
        />}

        {/* Left Navigation Dock */}
        {classic ? (
          <>
            <ClassicLeftDock
              activeView={viewMode}
              activeDownloads={activeDownloads}
              onSelectView={(mode) => {
                setDetailsGameId(null);
                if (mode === "library") setLibraryFilter("all");
                if (mode === "settings") setSettingsTab("activity");
                setViewMode(mode);
              }}
              onRefresh={() => void loadLibrary()}
              refreshing={refreshingLibrary}
            />
            <ClassicTopBar
              quickGames={quickDockGames}
              allGames={sortedGames}
              selectedGameId={selectedGame?.id ?? null}
              profile={social?.profile ?? null}
              profileCustom={settings.profile_custom}
              socialLoading={false}
              showGameAndProfile={viewMode === "hero"}
              showFavorites={settings.show_favorites_bar ?? true}
              showProfile={settings.show_profile_pill ?? true}
              heroScrolled={heroScrolled}
              onSelectGame={handleSelectGame}
              onPlayGame={(g) => void handlePlay(g)}
              onOpenLibrary={() => {
                setLibraryFilter("all");
                setViewMode("library");
              }}
              onRefreshSocial={() => void loadSocial()}
              onUpdateProfileCustom={handleUpdateProfileCustom}
            />
            {showFriends && (
              <ClassicFriendsDock
                friends={social?.friends ?? []}
                collapsed={friendsCollapsed}
                onToggleCollapsed={toggleFriendsCollapsed}
              />
            )}
          </>
        ) : (
          <ThemeNav
            activeView={viewMode}
            activeDownloads={activeDownloads}
            onSelectView={(mode) => {
              setDetailsGameId(null);
              if (mode === "library") setLibraryFilter("all");
              if (mode === "settings") setSettingsTab("activity");
              setViewMode(mode);
            }}
            onLogoTap={logoTaps.tap}
            logoGlitch={logoTaps.glitch}
            pluginTabs={navTabs}
          />
        )}

        {/* Frameless Title Bar + Top-Right Quick Game Dock & Profile */}
        {!classic && <TopBar
          allGames={sortedGames}
          profile={social?.profile ?? null}
          profileCustom={settings.profile_custom}
          showGameAndProfile={viewMode === "hero"}
          showProfile={settings.show_profile_pill ?? true}
          onSelectGame={handleSelectGame}
          onPlayGame={(g) => void handlePlay(g)}
          onOpenLibrary={() => {
            setLibraryFilter("all");
            setViewMode("library");
          }}
          onRefreshSocial={() => void loadSocial()}
          onUpdateProfileCustom={handleUpdateProfileCustom}
          onEnterBigScreen={() => setBigScreen(true)}
          extra={
            <>
              <SteamAccountMenu
                onSwitched={(persona) => {
                  showToast(
                    pick(
                      `Steam redémarre sur ${persona}…`,
                      `Steam is restarting on ${persona}…`,
                      `Steam se reinicia en ${persona}…`,
                      `Steam startet neu mit ${persona}…`,
                      `Steam uruchamia się na ${persona}…`
                    )
                  );
                  // Steam needs a few seconds to sign in before its data is fresh.
                  window.setTimeout(() => {
                    void loadLibrary();
                    void loadSocial();
                  }, 8000);
                }}
              />
              {(settings.show_friends ?? true) && <FriendsButton friends={social?.friends ?? []} />}
            </>
          }
        />}

        {/* Main Hero Foreground View + Scrollable Game Dossier below */}
        {viewMode === "hero" && ThemeHome && (
          <div className="relative z-10 h-full w-full overflow-y-auto no-scrollbar">
            <ThemeHome
              games={sortedGames}
              recentGames={recentGames}
              selectedGame={selectedGame}
              runningGameIds={runningGameIds}
              launching={launching}
              onSelect={handleSelectGame}
              onPlay={(g) => void handlePlay(g)}
              onStop={(g) => void handleStop(g)}
              onToggleFavorite={(g) => void handleToggleFavorite(g)}
              onOpenDetails={(g) => setDetailsGameId(g.id)}
              onOpenLibrary={openLibrary}
            />
          </div>
        )}
        {viewMode === "hero" && !ThemeHome && (
          <div
            ref={heroScrollRef}
            onScroll={(e) => {
              const scrolled = e.currentTarget.scrollTop > 60;
              if (scrolled !== heroScrolled) setHeroScrolled(scrolled);
            }}
            className="relative z-10 h-full w-full overflow-y-auto no-scrollbar"
          >
            {classic ? (
              <main
                className={`relative h-screen w-full flex items-center justify-between pl-28 pt-16 pb-20 ${
                  hasFriendsDock ? "pr-28" : "pr-10"
                }`}
              >
                {(!initialLoading || selectedGame) && (
                  <ClassicHeroDetails
                    game={selectedGame}
                    launching={launching}
                    stopping={stopping}
                    isRunning={selectedGame ? runningGameIds.has(selectedGame.id) : false}
                    justLaunched={justLaunched}
                    onPlay={(g) => void handlePlay(g)}
                    onStop={(g) => void handleStop(g)}
                    onToggleFavorite={(g) => void handleToggleFavorite(g)}
                    onOpenSettings={() => setViewMode("settings")}
                  />
                )}
              </main>
            ) : (
            <main
              className={`relative h-screen w-full flex flex-col justify-end gap-[5vh] pl-[4vw] pt-24 pb-8 ${
                "pr-[4vw]"
              }`}
            >
              {(!initialLoading || selectedGame) && (
                <HeroDetails
                  game={selectedGame}
                  launching={launching}
                  stopping={stopping}
                  isRunning={
                    selectedGame ? runningGameIds.has(selectedGame.id) : false
                  }
                  justLaunched={justLaunched}
                  onPlay={(g) => void handlePlay(g)}
                  onStop={(g) => void handleStop(g)}
                  onToggleFavorite={(g) => void handleToggleFavorite(g)}
                  onOpenSettings={() => setViewMode("settings")}
                  onOpenDetails={(g) => setDetailsGameId(g.id)}
                />
              )}
              <HomeShelf
                games={(settings.show_favorites_bar ?? true) ? recentGames : []}
                selectedId={selectedGame?.id ?? null}
                runningGameIds={runningGameIds}
                sort={homeSort}
                onSort={(s) => {
                  setHomeSort(s);
                  try {
                    localStorage.setItem("kuro_home_sort", s);
                  } catch {
                    // Ignore storage errors
                  }
                }}
                onHide={(g) => void setHomeVisibility(g, false)}
                onSelect={handleSelectGame}
                onPlay={(g) => void handlePlay(g)}
                onOpenLibrary={() => {
                  setLibraryFilter("all");
                  setViewMode("library");
                }}
              />
            </main>
            )}

            <GameDossier
              game={selectedGame}
              gameDailyMinutes={
                selectedGame
                  ? analytics.game_daily_minutes?.[selectedGame.id]
                  : undefined
              }
              hasCustomHero={Boolean(
                selectedGame && settings.custom_heroes?.[selectedGame.id]
              )}
              hasFriendsDock={hasFriendsDock}
              onSetCustomHero={handleSetCustomHero}
              onOpenFolder={handleOpenFolder}
            />
          </div>
        )}

        {/* Full-screen overlays: one at a time, so a leaving view never shows through the next */}
        <AnimatePresence
          custom={nav.instant}
          onExitComplete={() => dlog("nav", "overlay exit complete", { viewMode })}
        >
          {viewMode === "library" && ThemeLibrary && (
            <Suspense key="library-theme" fallback={null}>
              <ThemeLibrary
                games={sortedGames}
                uninstalledGames={uninstalledSteamGames}
                runningGameIds={runningGameIds}
                onSelect={handleSelectGame}
                onPlay={(g) => void handlePlay(g)}
                onStop={(g) => void handleStop(g)}
                onToggleFavorite={(g) => void handleToggleFavorite(g)}
                onOpenDetails={(g) => setDetailsGameId(g.id)}
                onClose={() => setViewMode("hero")}
              />
            </Suspense>
          )}

          {/* Full Library Grid Overlay */}
          {viewMode === "library" && !ThemeLibrary && (
            <Suspense key="library" fallback={null}>
            <LibraryGrid
              hoverSelect={settings.hover_select ?? false}
              games={sortedGames}
              uninstalledGames={showUninstalledSteam ? uninstalledSteamGames : []}
              showUninstalled={showUninstalledSteam}
              loadingUninstalled={loadingUninstalled}
              onToggleShowUninstalled={handleToggleShowUninstalled}
              runningGameIds={runningGameIds}
              initialFilter={libraryFilter}
              defaultSort={settings.default_sort ?? "recent"}
              hasFriendsDock={hasFriendsDock}
              onSelectGame={handleSelectGame}
              onOpenDetails={(g) => setDetailsGameId(g.id)}
              onPlayGame={(g) => void handlePlay(g)}
              onStopGame={(g) => void handleStop(g)}
              onToggleFavorite={(g) => void handleToggleFavorite(g)}
              collections={settings.collections ?? []}
              onChangeCollections={(next) => {
                setSettings((prev) => ({ ...prev, collections: next }));
                void api.saveCollections(next).then(setSettings).catch(() => {});
              }}
              onOpenSettings={() => {
                setSettingsTab("local");
                setViewMode("settings");
              }}
              onClose={() => setViewMode("hero")}
              onRefresh={() => void loadLibrary()}
              refreshing={refreshingLibrary}
              customCoverIds={customCoverIds}
              onSetCover={handleSetCustomCover}
            />
            </Suspense>
          )}

          {/* Captures & Clips Overlay */}
          {viewMode === "catalog" && (
            <Suspense key="catalog" fallback={null}>
              <CatalogView
                games={sortedGames}
                onClose={() => setViewMode("hero")}
                onPlay={(g) => void handlePlay(g)}
                onOpenDownloads={() => setViewMode("downloads")}
              />
            </Suspense>
          )}

          {viewMode === "downloads" && (
            <Suspense key="downloads" fallback={null}>
              <DownloadsView
                games={sortedGames}
                onClose={() => setViewMode("hero")}
                onPlay={(g) => void handlePlay(g)}
                onOpenDetails={(g) => setDetailsGameId(g.id)}
              />
            </Suspense>
          )}

          {viewMode === "captures" && (
            <Suspense key="captures" fallback={null}>
              <CapturesView
                captures={captures}
                replayStatus={replayStatus}
                togglingReplay={togglingReplay}
                savingClip={savingClip}
                takingScreen={takingScreen}
                hasFriendsDock={hasFriendsDock}
                hasDiscordWebhook={Boolean(settings.discord_webhook_url?.trim())}
                onToggleReplay={handleToggleReplay}
                onRepairCapture={handleRepairCapture}
                onSaveClip={handleSaveClip}
                onAddBookmark={handleAddBookmark}
                onTogglePin={handleTogglePinCapture}
                onCopyCapture={handleCopyCapture}
                onSendToDiscord={handleSendToDiscord}
                onTakeScreenshot={handleTakeScreenshot}
                onDeleteCapture={handleDeleteCapture}
                onTrimClip={async (path, start, end) => {
                  try {
                    const item = await api.trimClip(path, start, end);
                    setCaptures((prev) => [item, ...prev]);
                    showToast(pick("Clip découpé enregistré", "Trimmed clip saved", "Clip recortado guardado", "Geschnittener Clip gespeichert", "Przycięty klip zapisany"));
                  } catch (err) {
                    showToast(String(err));
                  }
                }}
                onShareLink={async (path) => {
                  try {
                    const res = await api.shareClipLink(path, 4320);
                    showToast(pick("Lien de partage copié", "Share link copied", "Enlace copiado", "Freigabelink kopiert", "Link skopiowany"));
                    return res.url;
                  } catch (err) {
                    showToast(String(err));
                    return null;
                  }
                }}
                onOpenFolder={handleOpenCapturesFolder}
                onOpenCaptureSettings={() => {
                  setSettingsTab("captures");
                  setViewMode("settings");
                }}
                onClose={() => setViewMode("hero")}
              />
            </Suspense>
          )}

          {activePluginTab && (
            <PluginTabView key={activePluginTab.view} tab={activePluginTab} onClose={() => setViewMode("hero")} />
          )}

          {/* Settings & Activity Overlay */}
          {viewMode === "settings" && (
            <Suspense key="settings" fallback={null}>
              <SettingsView
                uiDesign={uiDesign}
                onChangeUiDesign={changeUiDesign}
                settings={settings}
                analytics={analytics}
                initialTab={settingsTab}
                games={games}
                activityGames={activityGames}
                steamPath={steamPath}
                epicPath={epicPath}
                profile={social?.profile ?? null}
                hasFriendsDock={hasFriendsDock}
                onUpdatePreferences={handleUpdatePreferences}
                onUpdateCaptureSettings={handleUpdateCaptureSettings}
                onUpdateBoostSettings={handleUpdateBoostSettings}
                onApplyBoostPreset={handleApplyBoostPreset}
                onUpdateDiscordSettings={handleUpdateDiscordSettings}
                onUpdateStreamable={async (email, password) => {
                  try {
                    setSettings(await api.setStreamableAccount(email, password));
                    showToast(
                      email
                        ? pick("Compte Streamable enregistré", "Streamable account saved", "Cuenta de Streamable guardada", "Streamable-Konto gespeichert", "Zapisano konto Streamable")
                        : pick("Streamable déconnecté", "Signed out of Streamable", "Sesión de Streamable cerrada", "Von Streamable abgemeldet", "Wylogowano ze Streamable")
                    );
                  } catch (err) {
                    showToast(String(err));
                  }
                }}
                onUpdateGamepadSettings={handleUpdateGamepadSettings}
                onResetCustomHeroes={handleResetCustomHeroes}
                onRefreshBoostStatus={() => void loadRunningGames()}
                onAddCustomGame={handleAddCustomGame}
                onRemoveCustomGame={handleRemoveCustomGame}
                onRescanSteam={() => void loadLibrary()}
                onSettingsChanged={setSettings}
                onClose={() => setViewMode("hero")}
              />
            </Suspense>
          )}
        </AnimatePresence>

        {/* Startup Loading Screen */}
        <AnimatePresence>
          {initialLoading && (
            <motion.div
              data-tauri-drag-region
              initial={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-0 z-[120] bg-black flex flex-col items-center justify-center gap-6 select-none"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                className="flex items-center justify-center text-white pointer-events-none"
              >
                <BrandLogo className="w-14 h-14" />
              </motion.div>

              <div className="flex flex-col items-center gap-3 pointer-events-none">
                <div className="w-40 h-[2px] rounded-full bg-white/10 overflow-hidden relative">
                  <motion.div
                    className="absolute inset-y-0 w-16 rounded-full bg-white"
                    initial={{ x: -64 }}
                    animate={{ x: 160 }}
                    transition={{
                      repeat: Infinity,
                      duration: 1.05,
                      ease: "easeInOut",
                    }}
                  />
                </div>
                <span className="text-[11px] uppercase tracking-[0.2em] text-white/45 font-medium">
                  {bootMessage}
                </span>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Automatic Update Notification */}
        <AnimatePresence>
          {availableUpdate && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              className="fixed bottom-6 left-[4vw] z-50 flex items-center gap-3 pl-3 pr-4 py-3 rounded-2xl bg-zinc-900 shadow-[0_20px_50px_rgba(0,0,0,0.6)] text-xs text-white"
            >
              <span className="w-7 h-7 rounded-full bg-white text-zinc-950 flex items-center justify-center shrink-0">
                <Download className="w-4 h-4" />
              </span>
              <div className="flex flex-col">
                <span className="font-semibold">
                  {pick(
                    `Mise à jour disponible : v${availableUpdate.latest_version}`,
                    `Update available: v${availableUpdate.latest_version}`,
                    `Actualización disponible: v${availableUpdate.latest_version}`,
                    `Update verfügbar: v${availableUpdate.latest_version}`,
                    `Dostępna aktualizacja: v${availableUpdate.latest_version}`
                  )}
                </span>
                <span className="text-[11px] text-white/50">
                  {pick(
                    `Version actuelle v${availableUpdate.current_version}`,
                    `Current v${availableUpdate.current_version}`,
                    `Versión actual v${availableUpdate.current_version}`,
                    `Aktuell v${availableUpdate.current_version}`,
                    `Obecna v${availableUpdate.current_version}`
                  )}
                </span>
              </div>
              <button
                type="button"
                disabled={installingUpdate}
                onClick={() => void handleInstallUpdate()}
                className="ml-1 h-7 px-3 rounded-full bg-white text-zinc-950 font-semibold hover:bg-zinc-100 transition disabled:opacity-60"
              >
                {installingUpdate
                  ? pick("Téléchargement...", "Downloading...", "Descargando...", "Wird geladen...", "Pobieranie...")
                  : pick("Mettre à jour", "Update", "Actualizar", "Aktualisieren", "Aktualizuj")}
              </button>
              <button
                type="button"
                onClick={() => void api.openReleasePage(availableUpdate.release_url).catch(() => {})}
                className="h-7 px-3 rounded-full text-[11px] font-medium text-white/70 hover:text-white hover:bg-white/[0.08] transition"
              >
                {pick("Notes", "Notes", "Notas", "Notizen", "Notatki")}
              </button>
              <button
                type="button"
                onClick={handleDismissUpdate}
                aria-label={pick("Ignorer", "Dismiss", "Ignorar", "Ausblenden", "Odrzuć")}
                className="w-7 h-7 rounded-full flex items-center justify-center text-white/45 hover:text-white hover:bg-white/[0.08] transition"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Game details page (over Home or the library) */}
        <Suspense fallback={null}>
        <AnimatePresence>
          {detailsGame && (
            <GameDetailsView
              key={detailsGame.id}
              game={detailsGame}
              customizeOnOpen={customizeOnOpen}
              running={runningGameIds.has(detailsGame.id)}
              collections={settings.collections ?? []}
              onChangeCollections={(next) => {
                setSettings((prev) => ({ ...prev, collections: next }));
                void api.saveCollections(next).then(setSettings).catch(() => {});
              }}
              onPlay={(g) => void handlePlay(g)}
              onStop={(g) => void handleStop(g)}
              onToggleFavorite={(g) => void handleToggleFavorite(g)}
              onOpenFolder={(g) => void handleOpenFolder(g)}
              onHome={isHiddenFromHome(detailsGame, settings) ? false : true}
              onToggleHome={(g, visible) => void setHomeVisibility(g, visible)}
              onClose={() => setDetailsGameId(null)}
            />
          )}
        </AnimatePresence>
        </Suspense>

        {/* Fullscreen mode (window button next to minimize) */}
        <Suspense fallback={null}>
          <AnimatePresence>
            {bigScreen && (
              <BigScreenView
                hoverSelect={settings.hover_select ?? false}
                games={sortedGames}
                collections={settings.collections ?? []}
                runningGameIds={runningGameIds}
                profile={social?.profile ?? null}
                onPlay={(g) => void handlePlay(g)}
                onStop={(g) => void handleStop(g)}
                onToggleFavorite={(g) => void handleToggleFavorite(g)}
                onExit={exitBigScreen}
              />
            )}
          </AnimatePresence>
        </Suspense>

        {ThemeLaunchOverlay && <ThemeLaunchOverlay launch={themeLaunch} />}
        {ThemeOverlay && (
          <ThemeOverlay
            games={sortedGames}
            activeView={viewMode}
            navigate={(mode) => {
              if (mode === "library") setLibraryFilter("all");
              setViewMode(mode);
            }}
            play={(g) => void handlePlay(g)}
            select={handleSelectGame}
          />
        )}
        <ThemePicker />

        {/* Notification */}
        <Toast toast={toast} onDismiss={() => setToast(null)} />
      </div>
    </MotionConfig>
    </DevThemeProvider>
    </I18nProvider>
  );
}
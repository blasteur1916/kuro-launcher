import { invoke, convertFileSrc } from "@tauri-apps/api/core";
import type {
  RobloxExperience,
  AppSettings,
  BoostSettings,
  BoostStatus,
  CacheCleanResult,
  CaptureItem,
  CaptureSettings,
  CustomGame,
  DiscordRpcStatus,
  Game,
  GameAchievementsSummary,
  GameDetails,
  GameSource,
  LauncherPreferences,
  OverlayToastPayload,
  PlatformInfo,
  PlaytimeAnalytics,
  PluginInfo,
  UserPluginInfo,
  UserPluginSource,
  WineRunner,
  ProfileCustomization,
  ReplayStatus,
  ShareLinkResult,
  SteamSocialData,
  GameCollection,
} from "../types";
import { getActiveLanguage, LOCALE_BY_LANG, pickText } from "./i18n";

export interface UpdateCheckResult {
  current_version: string;
  latest_version: string;
  update_available: boolean;
  release_url: string;
  download_url: string | null;
  asset_name: string | null;
  notes: string;
}

export interface LauncherDiagnostics {
  text: string;
  report: {
    launchers: {
      id: string;
      name: string;
      supported: boolean;
      detected: boolean;
      games: number;
      hint: string;
      probes: { kind: string; target: string; found: boolean }[];
    }[];
  };
}

/** One store's price for a catalog game. price < 0: unknown (open the store). */
export interface CatalogOffer {
  store: string;
  price: number;
  regular: number;
  discount: number;
  currency: string;
  url: string;
}

/** A game from the store catalog (any store, owned or not). */
export interface CatalogItem {
  id: string;
  title: string;
  steam_appid: string | null;
  image: string;
  offers: CatalogOffer[];
  /** "riot", "battlenet", "hoyo", "recomp"; empty for PC stores. */
  source: string;
  subtitle: string;
  note: string;
}

export interface CatalogHome {
  free: CatalogItem[];
  deals: CatalogItem[];
  top_sellers: CatalogItem[];
  new_releases: CatalogItem[];
  specials: CatalogItem[];
  launchers: CatalogItem[];
}

/** A download or update in progress in a store. */
export interface DownloadItem {
  id: string;
  appid: string;
  name: string;
  source: string;
  state: "downloading" | "paused" | "queued" | "installing" | "verifying" | "error";
  is_update: boolean;
  bytes_done: number;
  bytes_total: number;
  error_code: number | null;
}

/** A Steam library folder and the free space on its drive. */
export interface SteamLibrary {
  path: string;
  free_bytes: number;
  total_bytes: number;
}

/** GPU, driver and DLSS 5 availability. */
export interface GpuDlssStatus {
  gpu: string | null;
  driver: string | null;
  rtx_series: number | null;
  dlss5_official: boolean;
  driver_too_old: boolean;
}

/** DLSS in one game. */
export interface GameDlssInfo {
  has_dlss: boolean;
  dlss_version: string | null;
  has_frame_gen: boolean;
  has_ray_reconstruction: boolean;
  ships_dlss5: boolean;
  anti_cheat: string | null;
  dlss5_installed: boolean;
  target_dir: string | null;
}

/** Installed version info for the details page. */
export interface GameInstallInfo {
  build_id: string | null;
  last_updated: number | null;
  install_dir: string | null;
  size_on_disk: number;
}

/** ProtonDB rating (Linux). */
export interface ProtonDbSummary {
  tier: string;
  trending_tier: string | null;
  total: number;
}

/** One half of the FPS test (PresentMon). */
export interface FpsStats {
  app: string;
  frames: number;
  avg_fps: number;
  low_1pct_fps: number;
}

export interface BenchResult {
  boost_off: FpsStats;
  boost_on: FpsStats;
  avg_gain_pct: number;
  low_gain_pct: number;
}

/** A Steam account remembered on this PC. */
export interface SteamAccount {
  steam_id: string;
  account_name: string;
  persona_name: string;
  avatar_path: string | null;
  active: boolean;
  remembered: boolean;
}

/** A game found on the PC outside the launchers. */
export interface FoundGame {
  name: string;
  exe_path: string;
  dir: string;
  engine: string;
}

export interface AchievementOverviewGame {
  id: string;
  appid: string;
  name: string;
  cover_url: string;
  total: number;
  unlocked: number;
  percent: number;
  recent: {
    api_name: string;
    name: string;
    description: string;
    icon_url: string;
    unlocked: boolean;
    unlock_time: number | null;
  }[];
}

export const api = {
  getPlatformInfo: () => invoke<PlatformInfo>("get_platform_info"),
  /** Resolves true when Kuro must restart to pick up the new ffmpeg. */
  installFfmpeg: () => invoke<boolean>("install_ffmpeg"),
  /** Cached JPEG still of a clip (path on disk), made with ffmpeg. */
  clipThumbnail: (path: string) => invoke<string>("clip_thumbnail", { path }),
  getSteamPath: () => invoke<string | null>("get_steam_path"),
  getEpicPath: () => invoke<string | null>("get_epic_path"),
  getLauncherDiagnostics: () =>
    invoke<LauncherDiagnostics>("get_launcher_diagnostics"),
  exportLauncherDiagnostics: (path: string) =>
    invoke<void>("export_launcher_diagnostics", { path }),
  getGames: () => invoke<Game[]>("get_games"),
  getPlaytimeAnalytics: () =>
    invoke<PlaytimeAnalytics>("get_playtime_analytics"),
  launchGame: (id: string, source: GameSource, exePath: string | null) =>
    invoke<void>("launch_game", { id, source, exePath }),
  getRunningGames: () => invoke<string[]>("get_running_games"),
  stopGame: (id: string, source: GameSource, exePath: string | null) =>
    invoke<void>("stop_game", { id, source, exePath }),
  getSettings: () => invoke<AppSettings>("get_settings"),
  getPlugins: () => invoke<PluginInfo[]>("get_plugins"),
  getGamepadStatus: () => invoke<boolean>("get_gamepad_status"),
  steamGridDbGet: <T,>(apiKey: string, path: string) => invoke<T>("steamgriddb_get", { apiKey, path }),
  setTrayRecent: (games: { id: string; name: string }[]) => invoke<void>("set_tray_recent", { games }),
  saveCollections: (collections: GameCollection[]) =>
    invoke<AppSettings>("save_collections", { collections }),
  updateGamepadSettings: (enabled: boolean, homeShortcut: boolean) =>
    invoke<AppSettings>("update_gamepad_settings", { enabled, homeShortcut }),
  setPluginEnabled: (id: string, enabled: boolean) =>
    invoke<PluginInfo[]>("set_plugin_enabled", { id, enabled }),
  listUserPlugins: () => invoke<UserPluginInfo[]>("list_user_plugins"),
  setUserPluginEnabled: (id: string, enabled: boolean) =>
    invoke<UserPluginInfo[]>("set_user_plugin_enabled", { id, enabled }),
  readUserPlugin: (id: string) => invoke<UserPluginSource>("read_user_plugin", { id }),
  openUserPluginsFolder: () => invoke<void>("open_user_plugins_folder"),
  nativePluginCall: <T = unknown>(id: string, method: string, params?: unknown) =>
    invoke<T>("native_plugin_call", { id, method, params: params ?? null }),
  nativePluginStop: (id: string) => invoke<void>("native_plugin_stop", { id }),
  buildNativePlugin: (id: string) => invoke<string>("build_native_plugin", { id }),
  listWineRunners: () => invoke<WineRunner[]>("list_wine_runners"),
  /** `gameId` null sets the default runner. */
  setWineRunner: (gameId: string | null, runner: string) =>
    invoke<AppSettings>("set_wine_runner", { gameId, runner }),
  updatePreferences: (preferences: LauncherPreferences) =>
    invoke<AppSettings>("update_preferences", { preferences }),
  updateProfileCustomization: (profile: ProfileCustomization) =>
    invoke<AppSettings>("update_profile_customization", { profile }),
  updateDiscordSettings: (enabled: boolean, clientId: string, webhookUrl: string) =>
    invoke<AppSettings>("update_discord_settings", { enabled, clientId, webhookUrl }),
  getDiscordRpcStatus: () => invoke<DiscordRpcStatus>("get_discord_rpc_status"),
  getPcGames: (rescan = false) => invoke<FoundGame[]>("get_pc_games", { rescan }),
  getGameInstallInfo: (gameId: string) => invoke<GameInstallInfo>("get_game_install_info", { gameId }),
  getProtonDbSummary: (appid: string) => invoke<ProtonDbSummary | null>("get_protondb_summary", { appid }),
  openLink: (url: string) => invoke<void>("open_link", { url }),
  getCatalogHome: () => invoke<CatalogHome>("get_catalog_home"),
  browseCatalog: (filter: string, tag: number | null, page: number) =>
    invoke<CatalogItem[]>("browse_catalog", { filter, tag, page }),
  searchCatalog: (query: string) => invoke<CatalogItem[]>("search_catalog", { query }),
  openStoreUri: (uri: string) => invoke<void>("open_store_uri", { uri }),
  getGpuDlssStatus: () => invoke<GpuDlssStatus>("get_gpu_dlss_status"),
  getDownloads: () => invoke<DownloadItem[]>("get_downloads"),
  openStoreDownloads: (source: string) => invoke<void>("open_store_downloads", { source }),
  getSteamLibraries: () => invoke<SteamLibrary[]>("get_steam_libraries"),
  startSteamDownload: (appid: string, name: string, library: string) =>
    invoke<void>("start_steam_download", { appid, name, library }),
  resumeSteamDownload: (appid: string) => invoke<void>("resume_steam_download", { appid }),
  getGameDlssInfo: (gameId: string) => invoke<GameDlssInfo>("get_game_dlss_info", { gameId }),
  installDlss5: (gameId: string, reshade: string, addon: string, library: string) =>
    invoke<string | null>("install_dlss5", { gameId, reshade, addon, library }),
  uninstallDlss5: (gameId: string) => invoke<void>("uninstall_dlss5", { gameId }),
  setHomeVisibility: (gameId: string, visible: boolean) =>
    invoke<AppSettings>("set_home_visibility", { gameId, visible }),
  setCustomCover: (gameId: string, coverUrl: string) =>
    invoke<AppSettings>("set_custom_cover", { gameId, coverUrl }),
  searchRobloxExperiences: (query: string) => invoke<RobloxExperience[]>("search_roblox_experiences", { query }),
  addRobloxExperience: (experience: RobloxExperience) => invoke<AppSettings>("add_roblox_experience", { experience }),
  removeRobloxExperience: (placeId: number) => invoke<AppSettings>("remove_roblox_experience", { placeId }),
  setCustomLogo: (gameId: string, logoUrl: string) =>
    invoke<AppSettings>("set_custom_logo", { gameId, logoUrl }),
  getSteamAccounts: () => invoke<SteamAccount[]>("get_steam_accounts"),
  runFpsBenchmark: (secs: number) => invoke<BenchResult>("run_fps_benchmark", { secs }),
  switchSteamAccount: (accountName: string) => invoke<void>("switch_steam_account", { accountName }),
  setStreamableAccount: (email: string, password: string | null) =>
    invoke<AppSettings>("set_streamable_account", { email, password }),
  sendCaptureToDiscordWebhook: (path: string) =>
    invoke<string>("send_capture_to_discord_webhook", { path }),
  getBoostStatus: () => invoke<BoostStatus>("get_boost_status"),
  updateBoostSettings: (boostSettings: BoostSettings) =>
    invoke<AppSettings>("update_boost_settings", { boostSettings }),
  applyBoostPreset: (preset: string) =>
    invoke<AppSettings>("apply_boost_preset", { preset }),
  setGameBoostConfig: (gameId: string, profile: string, launchArgs: string) =>
    invoke<AppSettings>("set_game_boost_config", { gameId, profile, launchArgs }),
  applyWindowsGamingBaseline: () =>
    invoke<BoostStatus>("apply_windows_gaming_baseline"),
  runManualBoost: () => invoke<BoostStatus>("run_manual_boost"),
  restoreBoost: () => invoke<BoostStatus>("restore_boost"),
  cleanShaderAndTempCache: () =>
    invoke<CacheCleanResult>("clean_shader_and_temp_cache"),
  getGameAchievements: (appid: string) =>
    invoke<GameAchievementsSummary | null>("get_game_achievements", { appid }),
  resetCustomHeroes: () => invoke<AppSettings>("reset_custom_heroes"),
  openAppDataFolder: () => invoke<void>("open_app_data_folder"),
  updateCaptureSettings: (captureSettings: CaptureSettings) =>
    invoke<AppSettings>("update_capture_settings", { captureSettings }),
  toggleFavorite: (gameId: string) =>
    invoke<string[]>("toggle_favorite", { gameId }),
  addCustomGame: (
    name: string,
    exePath: string,
    heroUrl?: string,
    coverUrl?: string
  ) =>
    invoke<CustomGame>("add_custom_game", {
      name,
      exePath,
      heroUrl: heroUrl || null,
      coverUrl: coverUrl || null,
    }),
  removeCustomGame: (gameId: string) =>
    invoke<void>("remove_custom_game", { gameId }),
  getSteamSocial: () => invoke<SteamSocialData | null>("get_steam_social"),
  getHdBackdrop: (appid: string) =>
    invoke<string | null>("get_hd_backdrop", { appid }),
  getGameDetails: (appid: string) =>
    invoke<GameDetails | null>("get_game_details", { appid }),
  setCustomHero: (gameId: string, heroUrl: string) =>
    invoke<AppSettings>("set_custom_hero", { gameId, heroUrl }),
  openGameFolder: (id: string, source: GameSource, exePath: string | null) =>
    invoke<void>("open_game_folder", { id, source, exePath }),
  installCs2Gsi: () => invoke<string>("install_cs2_gsi"),
  installDota2Gsi: () => invoke<string>("install_dota2_gsi"),
  listAudioDevices: () => invoke<string[]>("list_audio_devices"),
  getReplayStatus: () => invoke<ReplayStatus>("get_replay_status"),
  startReplayBuffer: () => invoke<ReplayStatus>("start_replay_buffer"),
  /** Installs ffmpeg if needed, clears cached probes and restarts the replay buffer. */
  repairCapture: () => invoke<ReplayStatus>("repair_capture"),
  updateDevTheme: (theme: string, unlocked: boolean, options: Record<string, boolean>) =>
    invoke<AppSettings>("update_dev_theme", { theme, unlocked, options }),
  stopReplayBuffer: () => invoke<ReplayStatus>("stop_replay_buffer"),
  saveReplayClip: () => invoke<CaptureItem>("save_replay_clip"),
  trimClip: (path: string, startSec: number, endSec: number) =>
    invoke<CaptureItem>("trim_clip", { path, startSec, endSec }),
  compressForDiscord: (path: string) =>
    invoke<CaptureItem>("compress_for_discord", { path }),
  shareClipLink: (path: string, expireMinutes: number) =>
    invoke<ShareLinkResult>("share_clip_link", { path, expireMinutes }),
  getClipWaveform: (path: string) =>
    invoke<number[]>("get_clip_waveform", { path }),
  captureClipFrame: (path: string, timeSec: number) =>
    invoke<CaptureItem>("capture_clip_frame", { path, timeSec }),
  renameCapture: (filename: string, title: string) =>
    invoke<string | null>("rename_capture", { filename, title }),
  addTimelineBookmark: (label?: string) =>
    invoke<void>("add_timeline_bookmark", { label: label ?? null }),
  getLatestOverlayToast: () =>
    invoke<OverlayToastPayload | null>("get_latest_overlay_toast"),
  testOverlayNotification: () => invoke<void>("test_overlay_notification"),
  copyCaptureToClipboard: (path: string) =>
    invoke<void>("copy_capture_to_clipboard", { path }),
  togglePinCapture: (filename: string) =>
    invoke<boolean>("toggle_pin_capture", { filename }),
  takeScreenshot: () => invoke<CaptureItem>("take_screenshot"),
  listCaptures: () => invoke<CaptureItem[]>("list_captures"),
  deleteCapture: (path: string) => invoke<void>("delete_capture", { path }),
  openCapturesFolder: () => invoke<void>("open_captures_folder"),
  uninstallApp: () => invoke<void>("uninstall_app"),
  checkForUpdate: () => invoke<UpdateCheckResult>("check_for_update"),
  downloadAndInstallUpdate: (url: string, filename: string) =>
    invoke<string>("download_and_install_update", { url, filename }),
  openReleasePage: (url: string) => invoke<void>("open_release_page", { url }),
  setUiLanguage: (lang: string) => invoke<void>("set_ui_language", { lang }),
  getAchievementOverview: (limit?: number) =>
    invoke<AchievementOverviewGame[]>("get_achievement_overview", { limit }),
  getUninstalledSteamGames: () => invoke<Game[]>("get_uninstalled_steam_games"),
  installSteamGame: (appid: string) => invoke<void>("install_steam_game", { appid }),
};

export function resolveImageSrc(url: string | null | undefined): string {
  if (!url) return "";
  if (url.startsWith("http://") || url.startsWith("https://") || url.startsWith("data:")) {
    return url;
  }
  return convertFileSrc(url);
}

export function formatSize(bytes: number): string {
  const lang = getActiveLanguage();
  if (!bytes || bytes <= 0) {
    return pickText(
      lang,
      "Taille inconnue",
      "Unknown size",
      "Tamaño desconocido",
      "Unbekannte Größe"
    );
  }
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) {
    return `${gb.toFixed(1)} ${pickText(lang, "Go", "GB", "GB", "GB")}`;
  }
  const mb = bytes / (1024 * 1024);
  return `${Math.round(mb)} ${pickText(lang, "Mo", "MB", "MB", "MB")}`;
}

export function formatPlaytime(minutes: number): string {
  if (!minutes || minutes <= 0) return "0 h";
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  return hours >= 100 ? `${Math.round(hours)} h` : `${hours.toFixed(1)} h`;
}

export function formatMinutesShort(minutes: number): string {
  if (!minutes || minutes <= 0) return "0 min";
  if (minutes < 60) return `${Math.round(minutes)} min`;
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return m > 0 ? `${h}h ${String(m).padStart(2, "0")}m` : `${h}h`;
}

export function formatLastPlayed(unixSeconds: number): string {
  const lang = getActiveLanguage();
  if (!unixSeconds || unixSeconds <= 0) {
    return pickText(
      lang,
      "Jamais lancé",
      "Never played",
      "Nunca jugado",
      "Nie gespielt"
    );
  }
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  const days = Math.floor(diffSec / 86400);
  if (days === 0) {
    return pickText(
      lang,
      "Joué aujourd'hui",
      "Played today",
      "Jugado hoy",
      "Heute gespielt"
    );
  }
  if (days === 1) {
    return pickText(
      lang,
      "Joué hier",
      "Played yesterday",
      "Jugado ayer",
      "Gestern gespielt"
    );
  }
  if (days < 30) {
    return pickText(
      lang,
      `Il y a ${days} jours`,
      `${days} days ago`,
      `Hace ${days} días`,
      `Vor ${days} Tagen`,
`${days} dni temu`
    );
  }
  const date = new Date(unixSeconds * 1000);
  return date.toLocaleDateString(LOCALE_BY_LANG[lang], {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function personaStateLabel(state: number, gameExtraInfo: string | null): string {
  const lang = getActiveLanguage();
  if (gameExtraInfo) {
    return `${pickText(lang, "En jeu", "In-Game", "Jugando", "Im Spiel")} : ${gameExtraInfo}`;
  }
  switch (state) {
    case 1:
      return pickText(lang, "En ligne", "Online", "En línea", "Online");
    case 2:
      return pickText(lang, "Occupé", "Busy", "Ocupado", "Beschäftigt");
    case 3:
      return pickText(lang, "Absent", "Away", "Ausente", "Abwesend");
    case 4:
      return pickText(lang, "Assoupi", "Snooze", "Inactivo", "Schlummernd");
    case 5:
    case 6:
      return pickText(lang, "En ligne", "Online", "En línea", "Online");
    default:
      return pickText(lang, "Hors ligne", "Offline", "Desconectado", "Offline");
  }
}

export function playCaptureChime(kind: "clip" | "screenshot") {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = kind === "clip" ? [523.25, 659.25] : [659.25, 880.0];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + i * 0.08);
      gain.gain.setValueAtTime(0.0001, now + i * 0.08);
      gain.gain.exponentialRampToValueAtTime(0.08, now + i * 0.08 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.08 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.08);
      osc.stop(now + i * 0.08 + 0.24);
    });
    setTimeout(() => void ctx.close(), 600);
  } catch {
    // Ignore audio context restriction errors
  }
}

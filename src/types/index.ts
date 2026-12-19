export type UpdateChannel = "stable" | "dev";

/** A Roblox game saved in the library (starts straight into it). */
export interface RobloxExperience {
  place_id: number;
  universe_id: number;
  name: string;
  icon_url: string;
  thumb_url: string;
}

/** A preset palette or any "#rrggbb" color chosen in Settings → Appearance. */
export type AccentPalette = "mono" | "ocean" | "sage" | "amber" | `#${string}`;
export type GlassIntensity = "subtle" | "normal" | "strong";
export type HeroVignette = "light" | "normal" | "dark";
export type LibrarySortMode = "recent" | "playtime" | "name" | "size";
export type AppLanguage = "fr" | "en" | "es" | "de" | "pl";
export type GameSource =
  | "steam"
  | "epic"
  | "riot"
  | "battlenet"
  | "ubisoft"
  | "ea"
  | "rockstar"
  | "recomp"
  | "gog"
  | "xbox"
  | "roblox"
  | "cartridges"
  | "hoyo"
  | "kurogames"
  | "retrac"
  | "amazon"
  | "itch"
  | "humble"
  | "wargaming"
  | "plarium"
  | "legacygames"
  | "battlestate"
  | "prism"
  | "curseforge"
  | "modrinth"
  | "oneclient"
  | "norisk"
  | "atlauncher"
  | "gdlauncher"
  | "mcclient"
  | "thunderstore"
  | "retroarch"
  | "dolphin"
  | "pcsx2"
  | "local";
export type ProfileStatusMode = "auto" | "online" | "busy" | "away" | "offline";
export type ProfileAccentRing =
  | "none"
  | "white"
  | "emerald"
  | "sky"
  | "amber"
  | "violet";

export interface ProfileCustomization {
  display_name: string;
  avatar_path: string;
  banner_path: string;
  status_mode: ProfileStatusMode;
  status_text: string;
  accent_ring: ProfileAccentRing;
}

export interface Game {
  id: string;
  appid: string | null;
  name: string;
  source: GameSource;
  size_on_disk: number;
  last_played: number;
  playtime_minutes: number;
  playtime_2weeks_minutes: number;
  exe_path: string | null;
  install_dir: string | null;
  hero_url: string;
  logo_url: string;
  cover_url: string;
  icon_url: string;
  is_favorite: boolean;
  tag: string;
}

export interface CustomGame {
  id: string;
  name: string;
  exe_path: string;
  hero_url: string | null;
  cover_url: string | null;
  last_played: number;
  /** Linux: runner for a Windows .exe; null = the default one. */
  runner?: string | null;
}

/** Something that can run a Windows .exe on Linux (see src-tauri/src/wine_runners.rs). */
export interface WineRunner {
  id: string;
  name: string;
  kind: "umu" | "wine" | "proton";
  path: string | null;
}

export interface GameDetails {
  appid: string;
  short_description: string;
  developers: string[];
  publishers: string[];
  release_date: string;
  genres: string[];
  metacritic_score: number | null;
  screenshots: string[];
  header_image: string;
  about?: string;
  requirements_min?: string;
  requirements_rec?: string;
  categories?: string[];
  website?: string;
}

export type VideoCodec = "h264" | "hevc" | "av1";
export type OverlayPosition = "top-right" | "top-left" | "bottom-right" | "bottom-left";

export interface CaptureSettings {
  clip_hotkey: string;
  screenshot_hotkey: string;
  bookmark_hotkey: string;
  replay_duration: number;
  fps: number;
  codec: VideoCodec;
  quality: "low" | "medium" | "high";
  resolution: "native" | "1440p" | "1080p" | "720p";
  include_cursor: boolean;
  auto_start_replay: boolean;
  auto_record_on_game: boolean;
  auto_clip_achievements: boolean;
  auto_clip_cs2_gsi: boolean;
  auto_clip_dota2_gsi: boolean;
  auto_clip_ocr: boolean;
  auto_clip_lol_api: boolean;
  auto_clip_cooldown_secs: number;
  sound_feedback: boolean;
  voice_commands?: boolean;
  auto_clip_fortnite?: boolean;
  auto_clip_single_kills?: boolean;
  clip_game_only?: boolean;
  valorant_min_kills?: number;
  custom_captures_dir: string;
  audio_device: string;
  mic_device: string;
  mic_noise_suppression: boolean;
  max_storage_gb: number;
  overlay_enabled: boolean;
  overlay_position: OverlayPosition;
  clips_enabled: boolean;
}

export interface LauncherPreferences {
  accent_palette: AccentPalette;
  show_friends: boolean;
  show_favorites_bar: boolean;
  show_profile_pill: boolean;
  show_hero_teaser: boolean;
  right_list_count: number;
  glass_intensity: GlassIntensity;
  hero_vignette: HeroVignette;
  reduced_motion: boolean;
  default_sort: LibrarySortMode;
  hide_unplayed_quick: boolean;
  hover_select?: boolean;
  minimize_on_launch: boolean;
  close_to_tray?: boolean;
  close_launcher_after_launch?: boolean;
  process_poll_secs: number;
  language?: AppLanguage;
  auto_update?: boolean;
  update_channel?: UpdateChannel;
}

export interface AppSettings {
  steam_api_key: string;
  steam_id: string;
  favorites: string[];
  custom_games: CustomGame[];
  activity_log: Record<string, number>;
  game_daily_playtime: Record<string, Record<string, number>>;
  game_last_played?: Record<string, number>;
  profile_custom?: ProfileCustomization;
  discord_rpc_enabled?: boolean;
  discord_client_id?: string;
  discord_webhook_url?: string;
  streamable_email?: string;
  accent_palette: AccentPalette;
  show_friends: boolean;
  show_favorites_bar: boolean;
  show_profile_pill: boolean;
  show_hero_teaser: boolean;
  right_list_count: number;
  glass_intensity: GlassIntensity;
  hero_vignette: HeroVignette;
  reduced_motion: boolean;
  default_sort: LibrarySortMode;
  hide_unplayed_quick: boolean;
  hover_select?: boolean;
  minimize_on_launch: boolean;
  close_to_tray?: boolean;
  close_launcher_after_launch?: boolean;
  process_poll_secs: number;
  language?: AppLanguage;
  auto_update?: boolean;
  update_channel?: UpdateChannel;
  custom_heroes: Record<string, string>;
  custom_covers?: Record<string, string>;
  custom_logos?: Record<string, string>;
  roblox_experiences?: RobloxExperience[];
  home_hidden?: string[];
  home_shown?: string[];
  capture: CaptureSettings;
  boost?: BoostSettings;
  game_boost_profiles?: Record<string, string>;
  game_launch_args?: Record<string, string>;
  enabled_plugins?: string[];
  enabled_user_plugins?: string[];
  default_runner?: string;
  gamepad_enabled?: boolean;
  gamepad_home_shortcut?: boolean;
  collections?: GameCollection[];
  dev_theme?: string;
  dev_themes_unlocked?: boolean;
  dev_theme_options?: Record<string, boolean>;
}

export interface SteamProfile {
  steam_id: string;
  persona_name: string;
  avatar_url: string;
  persona_state: number;
  game_extra_info: string | null;
  game_id: string | null;
}

export interface SteamSocialData {
  profile: SteamProfile;
  friends: SteamProfile[];
  all_friends: SteamProfile[];
  total_friends: number;
}

export interface ClipMarker {
  time_sec: number;
  label: string;
  kind: "bookmark" | "autoclip" | string;
}

export interface ShareLinkResult {
  url: string;
  direct_url: string;
  provider: string;
  expire_minutes: number;
  expires_at: number;
}

export interface OverlayToastPayload {
  id: number;
  kind: "clip" | "autoclip" | "screenshot" | "bookmark" | "share" | string;
  title: string;
  subtitle: string;
  duration_ms: number;
}

export interface CaptureItem {
  id: string;
  filename: string;
  path: string;
  kind: "screenshot" | "clip";
  created_at: number;
  size_bytes: number;
  game_name: string | null;
  auto_captured: boolean;
  trigger_label: string | null;
  pinned: boolean;
  custom_title: string | null;
  markers: ClipMarker[];
}

export interface ReplayStatus {
  active: boolean;
  encoder: string;
  ffmpeg_available: boolean;
  replay_duration: number;
  fps: number;
  clip_hotkey: string;
  screenshot_hotkey: string;
  bookmark_hotkey: string;
  buffered_secs: number;
  audio_active: boolean;
  mic_active: boolean;
  audio_device: string;
  active_game: string | null;
  last_error: string | null;
  last_event: string | null;
}

export interface PlaySession {
  game_id: string;
  game_name: string;
  date: string;
  start_time: string;
  duration_mins: number;
  started_at: number;
}

export interface PlaytimeAnalytics {
  daily_totals: Record<string, number>;
  game_daily_minutes: Record<string, Record<string, number>>;
  hourly_matrix: number[][];
  total_sessions: number;
  avg_session_mins: number;
  recent_sessions: PlaySession[];
}

export interface DiscordRpcStatus {
  connected: boolean;
  status: string;
  active_game: string | null;
}

export interface SteamAchievementItem {
  api_name: string;
  name: string;
  description: string;
  icon_url: string;
  unlocked: boolean;
  unlock_time: number | null;
}

export interface GameAchievementsSummary {
  appid: string;
  total: number;
  unlocked: number;
  percent: number;
  achievements: SteamAchievementItem[];
  source: string;
}

export type BoostPreset = "balanced" | "competitive" | "extreme";
export type GameBoostProfile = "inherit" | "balanced" | "competitive" | "extreme" | "off";

export interface BoostSettings {
  profile: string;
  realtime_boost: boolean;
  auto_boost_on_launch: boolean;
  high_performance_power: boolean;
  high_cpu_priority: boolean;
  cpu_sets_optimization: boolean;
  eco_qos_background: boolean;
  pro_balance_dynamic: boolean;
  high_res_timer: boolean;
  directx_gpu_optimizations: boolean;
  trim_ram_on_launch: boolean;
  throttle_background_apps: boolean;
  enable_windows_game_mode: boolean;
  disable_game_dvr: boolean;
  disable_mouse_accel: boolean;
}

export interface CpuTopologySummary {
  architecture_kind: "hybrid" | "multi_ccd" | "monolithic" | string;
  label: string;
  physical_cores: number;
  logical_threads: number;
  p_core_threads: number;
  e_core_threads: number;
  l3_clusters: number;
}

export interface BoostStatus {
  active: boolean;
  boosted_game: string | null;
  ram_freed_mb: number;
  ram_used_pct: number;
  ram_available_gb: number;
  ram_total_gb: number;
  cpu_usage_pct: number;
  power_plan_name: string;
  boosted_pids_count: number;
  /** Game processes an anti-cheat shields from priority changes. */
  protected_pids_count?: number;
  throttled_apps_count: number;
  game_mode_enabled: boolean;
  hags_enabled: boolean;
  last_boost_summary: string;
  optimization_score: number;
  timer_resolution_ms: number;
  timer_boost_active: boolean;
  direct_flip_enabled: boolean;
  mouse_accel_disabled: boolean;
  eco_qos_apps_count: number;
  pro_balance_caught_count: number;
  cpu_topology: CpuTopologySummary;
  contained_apps: string[];
  realtime_loop_active: boolean;
  realtime_ticks: number;
  foreground_boosted_app: string | null;
}

export interface CacheCleanResult {
  files_removed: number;
  freed_mb: number;
  sources_cleaned: string[];
}

/** Built-in pages, plus `plugin:<plugin id>/<tab id>` for tabs added by community plugins. */
export type ViewMode = "hero" | "library" | "catalog" | "captures" | "downloads" | "settings" | `plugin:${string}`;

/** A community plugin folder (see src-tauri/src/user_plugins.rs). */
export interface UserPluginInfo {
  id: string;
  name: string;
  version: string;
  author: string;
  description: string;
  kind: "extension" | "overhaul";
  api: number;
  homepage: string | null;
  dir: string;
  enabled: boolean;
  error: string | null;
  /** Present when the plugin ships a Rust crate. */
  native: NativePluginStatus | null;
}

export interface NativePluginStatus {
  crate_dir: string;
  binary: string;
  built: boolean;
  running: boolean;
}

export interface UserPluginSource {
  id: string;
  code: string;
  style: string | null;
}

export interface PluginInfo {
  id: string;
  name: string;
  category: string;
  platforms: string[];
  supported: boolean;
  enabled: boolean;
  detected: boolean;
  data_path: string | null;
  instance_count: number;
  direct_launch: boolean;
}

export interface PlatformInfo {
  os: "windows" | "macos" | "linux";
  launchers: GameSource[];
  hyperboost: boolean;
  timer_resolution: boolean;
  directx: boolean;
  windows_game_mode: boolean;
  game_dvr: boolean;
  mouse_accel: boolean;
  power_profile: boolean;
  ram_trim: boolean;
  eco_qos: boolean;
  cpu_sets: boolean;
  replay_capture: boolean;
  ffmpeg: boolean;
  ocr: boolean;
  screenshot: boolean;
  system_audio_capture: boolean;
}

/** A player-made library category (like a Steam collection). */
export interface GameCollection {
  id: string;
  name: string;
  game_ids: string[];
}

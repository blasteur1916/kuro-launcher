use serde::{Deserialize, Serialize};
use std::collections::HashMap;

fn default_palette() -> String {
    "mono".to_string()
}

fn default_language() -> String {
    String::new()
}

/// Empty means "never chosen": storage::load_settings then follows the
/// installed build (a dev build stays on Dev, a release on Stable).
pub fn default_update_channel() -> String {
    String::new()
}

fn default_min_round_kills() -> u32 {
    2
}

fn default_true() -> bool {
    true
}

fn default_right_list_count() -> u32 {
    6
}

fn default_glass_intensity() -> String {
    "normal".to_string()
}

fn default_hero_vignette() -> String {
    "normal".to_string()
}

fn default_sort() -> String {
    "recent".to_string()
}

fn default_poll_secs() -> u32 {
    3
}

fn default_boost_profile() -> String {
    "competitive".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Game {
    pub id: String,
    pub appid: Option<String>,
    pub name: String,
    pub source: String,
    pub size_on_disk: u64,
    pub last_played: u64,
    pub playtime_minutes: u64,
    pub playtime_2weeks_minutes: u64,
    pub exe_path: Option<String>,
    pub install_dir: Option<String>,
    pub hero_url: String,
    pub logo_url: String,
    pub cover_url: String,
    pub icon_url: String,
    pub is_favorite: bool,
    pub tag: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CustomGame {
    pub id: String,
    pub name: String,
    pub exe_path: String,
    pub hero_url: Option<String>,
    pub cover_url: Option<String>,
    pub last_played: u64,
    /// Steam store id found from the name: artwork and the game page come from it.
    #[serde(default)]
    pub steam_appid: Option<String>,
    /// The store was already searched for this game (found or not).
    #[serde(default)]
    pub metadata_checked: bool,
    /// Linux: runner for a Windows .exe (see wine_runners.rs); None = the default one.
    #[serde(default)]
    pub runner: Option<String>,
}

fn default_clip_hotkey() -> String {
    "F9".to_string()
}

fn default_screen_hotkey() -> String {
    "F8".to_string()
}

fn default_replay_duration() -> u32 {
    30
}

fn default_fps() -> u32 {
    60
}

fn default_quality() -> String {
    "medium".to_string()
}

fn default_resolution() -> String {
    "native".to_string()
}

fn default_cooldown_secs() -> u32 {
    25
}

fn default_audio_device() -> String {
    "auto".to_string()
}

fn default_codec() -> String {
    "h264".to_string()
}

fn default_mic_device() -> String {
    "none".to_string()
}

fn default_bookmark_hotkey() -> String {
    "F10".to_string()
}

fn default_overlay_position() -> String {
    "top-right".to_string()
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct CaptureSettings {
    #[serde(default = "default_clip_hotkey")]
    pub clip_hotkey: String,
    #[serde(default = "default_screen_hotkey")]
    pub screenshot_hotkey: String,
    #[serde(default = "default_bookmark_hotkey")]
    pub bookmark_hotkey: String,
    #[serde(default = "default_replay_duration")]
    pub replay_duration: u32,
    #[serde(default = "default_fps")]
    pub fps: u32,
    #[serde(default = "default_codec")]
    pub codec: String,
    #[serde(default = "default_quality")]
    pub quality: String,
    #[serde(default = "default_resolution")]
    pub resolution: String,
    #[serde(default = "default_true")]
    pub include_cursor: bool,
    #[serde(default)]
    pub auto_start_replay: bool,
    #[serde(default = "default_true")]
    pub auto_record_on_game: bool,
    #[serde(default = "default_true")]
    pub auto_clip_achievements: bool,
    #[serde(default)]
    pub auto_clip_cs2_gsi: bool,
    #[serde(default)]
    pub auto_clip_dota2_gsi: bool,
    #[serde(default = "default_true")]
    pub auto_clip_ocr: bool,
    #[serde(default = "default_true")]
    pub auto_clip_lol_api: bool,
    #[serde(default = "default_cooldown_secs")]
    pub auto_clip_cooldown_secs: u32,
    #[serde(default = "default_true")]
    pub sound_feedback: bool,
    /// "Kuro, clip" / "Kuro, lance Overwatch": offline voice commands (Windows speech).
    #[serde(default)]
    pub voice_commands: bool,
    /// Fortnite: clips cut from the match replay once it ends (multi-kills, long shots).
    #[serde(default = "default_true")]
    pub auto_clip_fortnite: bool,
    /// Also clip single eliminations / kills (Medal skips them by default).
    #[serde(default)]
    pub auto_clip_single_kills: bool,
    /// Clips leave out what was recorded while another window was in front
    /// (alt-tab): only the game is kept (Windows).
    #[serde(default)]
    pub clip_game_only: bool,
    /// VALORANT: kills in one round needed for a clip (2 = Double Kill, 3 = 3K like Medal).
    #[serde(default = "default_min_round_kills")]
    pub valorant_min_kills: u32,
    /// One-time switch to CS2 auto-clips on by default (set once applied).
    #[serde(default)]
    pub cs2_auto_enabled_once: bool,
    #[serde(default)]
    pub custom_captures_dir: String,
    #[serde(default = "default_audio_device")]
    pub audio_device: String,
    #[serde(default = "default_mic_device")]
    pub mic_device: String,
    #[serde(default = "default_true")]
    pub mic_noise_suppression: bool,
    #[serde(default)]
    pub max_storage_gb: u32,
    #[serde(default = "default_true")]
    pub overlay_enabled: bool,
    #[serde(default = "default_overlay_position")]
    pub overlay_position: String,
    /// Master switch for everything clip-related: replay buffer, clip and
    /// bookmark hotkeys, auto-clips. Screenshots keep working.
    #[serde(default = "default_true")]
    pub clips_enabled: bool,
}

impl Default for CaptureSettings {
    fn default() -> Self {
        Self {
            clip_hotkey: default_clip_hotkey(),
            screenshot_hotkey: default_screen_hotkey(),
            bookmark_hotkey: default_bookmark_hotkey(),
            replay_duration: default_replay_duration(),
            fps: default_fps(),
            codec: default_codec(),
            quality: default_quality(),
            resolution: default_resolution(),
            include_cursor: true,
            auto_start_replay: false,
            auto_record_on_game: true,
            auto_clip_achievements: true,
            auto_clip_cs2_gsi: true,
            auto_clip_dota2_gsi: false,
            auto_clip_ocr: true,
            auto_clip_lol_api: true,
            auto_clip_cooldown_secs: default_cooldown_secs(),
            sound_feedback: true,
            voice_commands: false,
            auto_clip_fortnite: true,
            auto_clip_single_kills: false,
            clip_game_only: false,
            valorant_min_kills: default_min_round_kills(),
            cs2_auto_enabled_once: true,
            custom_captures_dir: String::new(),
            audio_device: default_audio_device(),
            mic_device: default_mic_device(),
            mic_noise_suppression: true,
            max_storage_gb: 0,
            overlay_enabled: true,
            overlay_position: default_overlay_position(),
            clips_enabled: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct ProfileCustomization {
    pub display_name: String,
    pub avatar_path: String,
    pub banner_path: String,
    pub status_mode: String,
    pub status_text: String,
    pub accent_ring: String,
}

impl Default for ProfileCustomization {
    fn default() -> Self {
        Self {
            display_name: String::new(),
            avatar_path: String::new(),
            banner_path: String::new(),
            status_mode: "auto".to_string(),
            status_text: String::new(),
            accent_ring: "none".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    pub steam_api_key: String,
    pub steam_id: String,
    pub favorites: Vec<String>,
    pub custom_games: Vec<CustomGame>,
    /// Roblox experiences added to the library (they start straight into the game).
    #[serde(default)]
    pub roblox_experiences: Vec<crate::roblox_games::RobloxExperience>,
    pub activity_log: HashMap<String, u32>,
    #[serde(default)]
    pub game_daily_playtime: HashMap<String, HashMap<String, u32>>,
    #[serde(default)]
    pub game_last_played: HashMap<String, u64>,
    #[serde(default)]
    pub tracked_sessions: Vec<PlaySession>,
    #[serde(default)]
    pub profile_custom: ProfileCustomization,
    #[serde(default = "default_true")]
    pub discord_rpc_enabled: bool,
    #[serde(default)]
    pub discord_client_id: String,
    #[serde(default)]
    pub discord_webhook_url: String,
    /// Streamable account for share links (password encrypted, see protect.rs).
    #[serde(default)]
    pub streamable_email: String,
    #[serde(default)]
    pub streamable_password: String,
    #[serde(default = "default_palette")]
    pub accent_palette: String,
    #[serde(default = "default_true")]
    pub show_friends: bool,
    #[serde(default = "default_true")]
    pub show_favorites_bar: bool,
    #[serde(default = "default_true")]
    pub show_profile_pill: bool,
    #[serde(default = "default_true")]
    pub show_hero_teaser: bool,
    #[serde(default = "default_right_list_count")]
    pub right_list_count: u32,
    #[serde(default = "default_glass_intensity")]
    pub glass_intensity: String,
    #[serde(default = "default_hero_vignette")]
    pub hero_vignette: String,
    #[serde(default)]
    pub reduced_motion: bool,
    #[serde(default = "default_sort")]
    pub default_sort: String,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default)]
    pub hide_unplayed_quick: bool,
    /// Hovering a game card selects it (swaps the backdrop / focus). Off by default.
    #[serde(default)]
    pub hover_select: bool,
    #[serde(default)]
    pub minimize_on_launch: bool,
    /// Closing the window keeps Kuro running in the system tray.
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    /// Once a game has started, close its launcher when that is harmless
    /// (Battle.net, GOG Galaxy, HoYoPlay, Xbox app), to free memory.
    #[serde(default)]
    pub close_launcher_after_launch: bool,
    #[serde(default = "default_poll_secs")]
    pub process_poll_secs: u32,
    /// Download and install new releases silently in the background.
    #[serde(default = "default_true")]
    pub auto_update: bool,
    /// "stable" (published releases) or "dev" (every build of the dev branch).
    #[serde(default = "default_update_channel")]
    pub update_channel: String,
    #[serde(default)]
    pub custom_heroes: HashMap<String, String>,
    /// Library cover chosen by the user, per game id (image path or URL).
    #[serde(default)]
    pub custom_covers: HashMap<String, String>,
    /// Logo (title art over the background) chosen by the user, per game id.
    #[serde(default)]
    pub custom_logos: HashMap<String, String>,
    /// Games kept off the home screen (game ids).
    #[serde(default)]
    pub home_hidden: Vec<String>,
    /// Tools hidden from home by default that the user brought back.
    #[serde(default)]
    pub home_shown: Vec<String>,
    #[serde(default)]
    pub capture: CaptureSettings,
    #[serde(default)]
    pub boost: BoostSettings,
    #[serde(default)]
    pub game_boost_profiles: HashMap<String, String>,
    #[serde(default)]
    pub game_launch_args: HashMap<String, String>,
    /// Optional plugins turned on by the user (see plugins.rs).
    #[serde(default)]
    pub enabled_plugins: Vec<String>,
    /// Community plugins turned on by the user (see user_plugins.rs).
    #[serde(default)]
    pub enabled_user_plugins: Vec<String>,
    /// Linux: default runner for Windows .exe custom games ("" = auto).
    #[serde(default)]
    pub default_runner: String,
    /// Controller navigation in the launcher UI.
    #[serde(default = "default_true")]
    pub gamepad_enabled: bool,
    /// Guide button (or View + Menu) brings Kuro to the front.
    #[serde(default = "default_true")]
    pub gamepad_home_shortcut: bool,
    /// The player's own library categories, like Steam collections.
    #[serde(default)]
    pub collections: Vec<GameCollection>,
    /// Active dev theme id (src/themes/dev/<id>); empty = default look.
    #[serde(default)]
    pub dev_theme: String,
    #[serde(default)]
    pub dev_themes_unlocked: bool,
    /// Per-theme toggles, keyed "<theme>.<option>".
    #[serde(default)]
    pub dev_theme_options: HashMap<String, bool>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct GameCollection {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub game_ids: Vec<String>,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            steam_api_key: String::new(),
            steam_id: String::new(),
            favorites: Vec::new(),
            custom_games: Vec::new(),
            roblox_experiences: Vec::new(),
            activity_log: HashMap::new(),
            game_daily_playtime: HashMap::new(),
            game_last_played: HashMap::new(),
            tracked_sessions: Vec::new(),
            profile_custom: ProfileCustomization::default(),
            discord_rpc_enabled: true,
            discord_client_id: String::new(),
            discord_webhook_url: String::new(),
            streamable_email: String::new(),
            streamable_password: String::new(),
            accent_palette: default_palette(),
            show_friends: true,
            show_favorites_bar: true,
            show_profile_pill: true,
            show_hero_teaser: true,
            right_list_count: default_right_list_count(),
            glass_intensity: default_glass_intensity(),
            hero_vignette: default_hero_vignette(),
            reduced_motion: false,
            default_sort: default_sort(),
            language: default_language(),
            hide_unplayed_quick: false,
            hover_select: false,
            minimize_on_launch: false,
            close_to_tray: true,
            close_launcher_after_launch: false,
            process_poll_secs: default_poll_secs(),
            auto_update: true,
            update_channel: default_update_channel(),
            custom_heroes: HashMap::new(),
            custom_covers: HashMap::new(),
            custom_logos: HashMap::new(),
            home_hidden: Vec::new(),
            home_shown: Vec::new(),
            capture: CaptureSettings::default(),
            boost: BoostSettings::default(),
            game_boost_profiles: HashMap::new(),
            game_launch_args: HashMap::new(),
            enabled_plugins: Vec::new(),
            enabled_user_plugins: Vec::new(),
            default_runner: String::new(),
            gamepad_enabled: true,
            gamepad_home_shortcut: true,
            collections: Vec::new(),
            dev_theme: String::new(),
            dev_themes_unlocked: false,
            dev_theme_options: HashMap::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PreferencesPayload {
    pub accent_palette: String,
    pub show_friends: bool,
    pub show_favorites_bar: bool,
    pub show_profile_pill: bool,
    pub show_hero_teaser: bool,
    pub right_list_count: u32,
    pub glass_intensity: String,
    pub hero_vignette: String,
    pub reduced_motion: bool,
    pub default_sort: String,
    pub hide_unplayed_quick: bool,
    #[serde(default)]
    pub hover_select: bool,
    pub minimize_on_launch: bool,
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    /// Once a game has started, close its launcher when that is harmless
    /// (Battle.net, GOG Galaxy, HoYoPlay, Xbox app), to free memory.
    #[serde(default)]
    pub close_launcher_after_launch: bool,
    pub process_poll_secs: u32,
    #[serde(default = "default_language")]
    pub language: String,
    #[serde(default = "default_true")]
    pub auto_update: bool,
    #[serde(default = "default_update_channel")]
    pub update_channel: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct GameDetails {
    pub appid: String,
    pub short_description: String,
    pub developers: Vec<String>,
    pub publishers: Vec<String>,
    pub release_date: String,
    pub genres: Vec<String>,
    pub metacritic_score: Option<u32>,
    pub screenshots: Vec<String>,
    pub header_image: String,
    /// Long description, plain text.
    #[serde(default)]
    pub about: String,
    /// PC requirements, plain text (one line per item).
    #[serde(default)]
    pub requirements_min: String,
    #[serde(default)]
    pub requirements_rec: String,
    /// Store features: "Single-player", "Online PvP", "Full controller support"…
    #[serde(default)]
    pub categories: Vec<String>,
    #[serde(default)]
    pub website: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SteamProfile {
    pub steam_id: String,
    pub persona_name: String,
    pub avatar_url: String,
    pub persona_state: u32,
    pub game_extra_info: Option<String>,
    pub game_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SteamSocialData {
    pub profile: SteamProfile,
    pub friends: Vec<SteamProfile>,
    #[serde(default)]
    pub all_friends: Vec<SteamProfile>,
    pub total_friends: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClipMarker {
    pub time_sec: f64,
    pub label: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ShareLinkResult {
    pub url: String,
    pub direct_url: String,
    pub provider: String,
    pub expire_minutes: u32,
    pub expires_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaptureItem {
    pub id: String,
    pub filename: String,
    pub path: String,
    pub kind: String,
    pub created_at: u64,
    pub size_bytes: u64,
    #[serde(default)]
    pub game_name: Option<String>,
    #[serde(default)]
    pub auto_captured: bool,
    #[serde(default)]
    pub trigger_label: Option<String>,
    #[serde(default)]
    pub pinned: bool,
    #[serde(default)]
    pub custom_title: Option<String>,
    #[serde(default)]
    pub markers: Vec<ClipMarker>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ReplayStatus {
    pub active: bool,
    pub encoder: String,
    pub ffmpeg_available: bool,
    pub replay_duration: u32,
    pub fps: u32,
    pub clip_hotkey: String,
    pub screenshot_hotkey: String,
    #[serde(default)]
    pub bookmark_hotkey: String,
    #[serde(default)]
    pub buffered_secs: u32,
    #[serde(default)]
    pub audio_active: bool,
    #[serde(default)]
    pub mic_active: bool,
    #[serde(default)]
    pub audio_device: String,
    #[serde(default)]
    pub active_game: Option<String>,
    #[serde(default)]
    pub last_error: Option<String>,
    #[serde(default)]
    pub last_event: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlaySession {
    pub game_id: String,
    pub game_name: String,
    pub date: String,
    pub start_time: String,
    pub duration_mins: u32,
    pub started_at: u64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PlaytimeAnalytics {
    pub daily_totals: HashMap<String, u32>,
    pub game_daily_minutes: HashMap<String, HashMap<String, u32>>,
    pub hourly_matrix: [[u32; 7]; 4],
    pub total_sessions: usize,
    pub avg_session_mins: u32,
    pub recent_sessions: Vec<PlaySession>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiscordRpcStatus {
    pub connected: bool,
    pub status: String,
    pub active_game: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SteamAchievementItem {
    pub api_name: String,
    pub name: String,
    pub description: String,
    pub icon_url: String,
    pub unlocked: bool,
    pub unlock_time: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GameAchievementsSummary {
    pub appid: String,
    pub total: usize,
    pub unlocked: usize,
    pub percent: u32,
    pub achievements: Vec<SteamAchievementItem>,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct BoostSettings {
    #[serde(default = "default_boost_profile")]
    pub profile: String,
    #[serde(default = "default_true")]
    pub realtime_boost: bool,
    #[serde(default = "default_true")]
    pub auto_boost_on_launch: bool,
    #[serde(default = "default_true")]
    pub high_performance_power: bool,
    #[serde(default = "default_true")]
    pub high_cpu_priority: bool,
    #[serde(default = "default_true")]
    pub cpu_sets_optimization: bool,
    #[serde(default = "default_true")]
    pub eco_qos_background: bool,
    #[serde(default = "default_true")]
    pub pro_balance_dynamic: bool,
    #[serde(default = "default_true")]
    pub high_res_timer: bool,
    #[serde(default = "default_true")]
    pub directx_gpu_optimizations: bool,
    #[serde(default = "default_true")]
    pub trim_ram_on_launch: bool,
    #[serde(default = "default_true")]
    pub throttle_background_apps: bool,
    #[serde(default = "default_true")]
    pub enable_windows_game_mode: bool,
    #[serde(default)]
    pub disable_game_dvr: bool,
    #[serde(default)]
    pub disable_mouse_accel: bool,
}

impl Default for BoostSettings {
    fn default() -> Self {
        Self {
            profile: default_boost_profile(),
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
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CpuTopologySummary {
    pub architecture_kind: String,
    pub label: String,
    pub physical_cores: usize,
    pub logical_threads: usize,
    pub p_core_threads: usize,
    pub e_core_threads: usize,
    pub l3_clusters: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoostStatus {
    pub active: bool,
    pub boosted_game: Option<String>,
    pub ram_freed_mb: u64,
    pub ram_used_pct: f32,
    pub ram_available_gb: f32,
    pub ram_total_gb: f32,
    pub cpu_usage_pct: f32,
    pub power_plan_name: String,
    pub boosted_pids_count: usize,
    /// Game processes an anti-cheat shields from priority changes.
    #[serde(default)]
    pub protected_pids_count: usize,
    pub throttled_apps_count: usize,
    pub game_mode_enabled: bool,
    pub hags_enabled: bool,
    pub last_boost_summary: String,
    pub optimization_score: u32,
    pub timer_resolution_ms: f32,
    pub timer_boost_active: bool,
    pub direct_flip_enabled: bool,
    pub mouse_accel_disabled: bool,
    pub eco_qos_apps_count: usize,
    pub pro_balance_caught_count: usize,
    pub cpu_topology: CpuTopologySummary,
    pub contained_apps: Vec<String>,
    pub realtime_loop_active: bool,
    pub realtime_ticks: u64,
    pub foreground_boosted_app: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CacheCleanResult {
    pub files_removed: u64,
    pub freed_mb: f64,
    pub sources_cleaned: Vec<String>,
}

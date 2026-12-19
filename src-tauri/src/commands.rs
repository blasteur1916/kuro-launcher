use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tauri::{AppHandle, Manager};

use crate::capture;
use crate::discord_rpc;
use crate::epic_local::{
    detect_epic_data_path, epic_known_process_names, find_epic_direct_launch,
    get_epic_game_details, is_ignored_epic_helper_process, launch_legendary_game, scan_epic_games,
};
use crate::launchers_local::{
    curated_external_artwork, get_external_game_details, is_external_launcher_source,
    is_ignored_launcher_helper, known_external_process_names, launch_external_launcher_game,
    scan_other_launcher_games,
};
use crate::models::{
    AppSettings, BoostSettings, BoostStatus, CacheCleanResult, CaptureItem, CaptureSettings,
    CustomGame, DiscordRpcStatus, Game, GameAchievementsSummary, GameDetails, PlaytimeAnalytics,
    PreferencesPayload, ProfileCustomization, ReplayStatus, ShareLinkResult, SteamSocialData,
};
use crate::optimizer;
use crate::overlay::{self, OverlayToastPayload};
use crate::plugins::{self, PluginInfo};
use crate::proc_scan::{is_launcher_frontend, ProcSnapshot};
use crate::steam_api::{
    fetch_auto_steam_social, fetch_game_achievements, fetch_game_details, fetch_hd_backdrop,
};
use crate::steam_local::{
    detect_active_steam_account, detect_running_steam_appid, detect_steam_path,
    read_local_playtime, read_steam_playtime_analytics, scan_steam_games,
};
use crate::storage::{load_settings, save_settings_to_disk};
use crate::watcher;

/// Installed libraries, reused by the running-game poll: it runs every few
/// seconds (UI + background watcher), even mid-game, and re-reading every
/// manifest, registry key and launcher database each time is the costliest
/// thing Kuro does while a game is running.
struct LibrarySnapshot {
    steam: Vec<Game>,
    epic: Vec<Game>,
    other: Vec<Game>,
    plugins: Vec<Game>,
    plugins_for: Vec<String>,
}

static LIBRARY_CACHE: Mutex<Option<(Instant, Arc<LibrarySnapshot>)>> = Mutex::new(None);
const LIBRARY_CACHE_TTL: Duration = Duration::from_secs(30);

/// `force` rescans now (library refresh); otherwise a snapshot under 30s old is reused.
fn library_snapshot(enabled_plugins: &[String], force: bool) -> Arc<LibrarySnapshot> {
    // Held while scanning so concurrent callers share one scan.
    let mut cache = LIBRARY_CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if !force {
        if let Some((at, snap)) = cache.as_ref() {
            if at.elapsed() < LIBRARY_CACHE_TTL && snap.plugins_for == enabled_plugins {
                return Arc::clone(snap);
            }
        }
    }
    let snap = Arc::new(LibrarySnapshot {
        steam: scan_steam_games(),
        epic: scan_epic_games(),
        other: scan_other_launcher_games(),
        plugins: plugins::scan_plugin_games(enabled_plugins),
        plugins_for: enabled_plugins.to_vec(),
    });
    *cache = Some((Instant::now(), Arc::clone(&snap)));
    snap
}

/// Cheap signature of what the launchers have installed: modification times of
/// the files and folders they update when a game is installed or removed. The
/// watcher compares it every few seconds, so new games show up without a restart.
pub fn library_fingerprint() -> u64 {
    use std::hash::{Hash, Hasher};
    let mut paths: Vec<PathBuf> = Vec::new();
    if let Some(steam) = detect_steam_path() {
        for lib in crate::steam_local::get_library_folders(&steam) {
            paths.push(lib.join("steamapps"));
        }
    }
    if let Some(epic) = detect_epic_data_path() {
        paths.push(epic.join("Manifests"));
    }
    #[cfg(target_os = "windows")]
    {
        let pd = std::env::var("PROGRAMDATA").unwrap_or_else(|_| r"C:\ProgramData".to_string());
        paths.push(PathBuf::from(&pd).join(r"Epic\EpicOnlineServicesShared\InstallHelper\InstalledItems"));
        paths.push(PathBuf::from(&pd).join(r"Epic\UnrealEngineLauncher\LauncherInstalled.dat"));
        if let Some(appdata) = std::env::var_os("APPDATA") {
            paths.push(PathBuf::from(appdata).join(r"com.recomplauncher.app\library.json"));
        }
    }
    #[cfg(any(target_os = "windows", target_os = "linux"))]
    if let Some(eglv2) = crate::epic_local::native_linux_dir() {
        paths.push(eglv2.join("installations.jsonl"));
    }
    #[cfg(not(target_os = "windows"))]
    if let Some(home) = crate::platform::home_dir() {
        for rel in [
            "Library/Application Support/com.recomplauncher.app/library.json",
            ".local/share/com.recomplauncher.app/library.json",
            ".config/heroic/legendaryConfig/legendary/installed.json",
            ".config/heroic/gog_store/installed.json",
        ] {
            paths.push(home.join(rel));
        }
    }
    #[cfg(target_os = "linux")]
    for dir in crate::cartridges::data_dirs() {
        paths.push(dir.join("games"));
    }
    #[cfg(target_os = "linux")]
    paths.extend(crate::an_anime::config_paths());

    let secs = |m: &fs::Metadata| {
        m.modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0)
    };
    let stamp = |p: &Path| -> (u64, u64) {
        let Ok(meta) = fs::metadata(p) else { return (0, 0) };
        if !meta.is_dir() {
            return (secs(&meta), meta.len());
        }
        // A folder: newest entry and entry count (Steam rewrites appmanifests in place).
        let mut newest = secs(&meta);
        let mut count = 0u64;
        for e in fs::read_dir(p).into_iter().flatten().flatten() {
            count += 1;
            if let Ok(m) = e.metadata() {
                newest = newest.max(secs(&m));
            }
        }
        (newest, count)
    };
    let mut h = std::collections::hash_map::DefaultHasher::new();
    for p in &paths {
        p.hash(&mut h);
        stamp(p).hash(&mut h);
    }
    h.finish()
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn today_ymd() -> String {
    let days = (now_unix() / 86_400) as i64;
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };
    format!("{year:04}-{m:02}-{d:02}")
}

fn normalize_win_path(p: &str) -> String {
    p.replace('/', "\\").trim().to_ascii_lowercase()
}

fn debug_log_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_local_data_dir().ok()?;
    fs::create_dir_all(&dir).ok()?;
    Some(dir.join("debug.log"))
}

/// Appends one UI debug line to `debug.log` (truncated once it passes 1 MB).
#[tauri::command]
pub fn debug_log(app: AppHandle, line: String) {
    use std::io::Write;
    let Some(path) = debug_log_path(&app) else {
        return;
    };
    if fs::metadata(&path).map(|m| m.len() > 1_048_576).unwrap_or(false) {
        let _ = fs::remove_file(&path);
    }
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "{line}");
    }
}

#[tauri::command]
pub fn get_debug_log_path(app: AppHandle) -> Option<String> {
    debug_log_path(&app).map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
pub fn get_platform_info() -> crate::platform::PlatformInfo {
    crate::platform::platform_info()
}

#[tauri::command]
pub async fn install_ffmpeg() -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(crate::platform::install_ffmpeg)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn get_steam_path() -> Option<String> {
    detect_steam_path().map(|p| p.to_string_lossy().to_string())
}

#[tauri::command]
pub fn get_epic_path() -> Option<String> {
    detect_epic_data_path()
        .or_else(|| {
            #[cfg(any(target_os = "windows", target_os = "linux"))]
            return crate::epic_local::native_linux_dir();
            #[cfg(target_os = "macos")]
            None
        })
        .or_else(|| {
            // Linux: Heroic / Legendary config folder.
            crate::epic_local::legendary_sources()
                .into_iter()
                .next()
                .map(|s| s.config_dir)
        })
        .map(|p| p.to_string_lossy().to_string())
}

#[derive(serde::Serialize)]
pub struct LauncherDiagnostics {
    report: crate::diagnostics::DiagnosticsReport,
    /// Sanitized plain-text version, ready to share.
    text: String,
}

fn collect_diagnostics() -> LauncherDiagnostics {
    let mut games = scan_steam_games();
    games.extend(scan_epic_games());
    games.extend(scan_other_launcher_games());
    let report = crate::diagnostics::build_report(&games);
    let text = crate::diagnostics::render_text(&report);
    LauncherDiagnostics { report, text }
}

#[tauri::command]
pub fn get_launcher_diagnostics() -> LauncherDiagnostics {
    collect_diagnostics()
}

#[tauri::command]
pub fn export_launcher_diagnostics(path: String) -> Result<(), String> {
    fs::write(&path, collect_diagnostics().text).map_err(|e| e.to_string())
}

fn normalize_game_title(name: &str) -> String {
    name.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| c.to_ascii_lowercase())
        .collect()
}

#[tauri::command]
pub fn get_games(app: AppHandle) -> Vec<Game> {
    build_games(&app, true)
}

/// Same as `get_games` but may reuse a library scan up to 30s old (background use).
pub fn get_games_cached(app: &AppHandle) -> Vec<Game> {
    build_games(app, false)
}

/// Launchers that must start their own games even when a store also lists them.
fn prefers_own_launcher(source: &str) -> bool {
    matches!(source, "riot" | "rockstar" | "ubisoft" | "ea" | "battlenet")
}

fn build_games(app: &AppHandle, rescan: bool) -> Vec<Game> {
    let settings = load_settings(app);
    let library = library_snapshot(&settings.enabled_plugins, rescan);
    if rescan && settings.boost.directx_gpu_optimizations {
        // Before the first launch, so Windows starts each game on the dedicated GPU.
        let exes: Vec<String> = library
            .epic
            .iter()
            .chain(&library.other)
            .chain(&library.steam)
            .filter_map(|g| g.exe_path.clone())
            .collect();
        std::thread::spawn(move || optimizer::preassign_games_to_dgpu(&exes));
    }
    let fav_set: HashSet<String> = settings.favorites.into_iter().collect();

    let mut games = library.steam.clone();
    let mut seen_ids: HashSet<String> = games.iter().map(|g| g.id.clone()).collect();
    let mut title_index: HashMap<String, usize> = HashMap::new();
    for (idx, g) in games.iter().enumerate() {
        let key = normalize_game_title(&g.name);
        if !key.is_empty() {
            title_index.entry(key).or_insert(idx);
        }
    }

    for g in library.epic.iter().chain(&library.other).cloned() {
        if !seen_ids.insert(g.id.clone()) {
            continue;
        }
        let title_key = normalize_game_title(&g.name);
        if let Some(&existing_idx) = title_index.get(&title_key) {
            let existing = &games[existing_idx];
            // A game sold on Epic but run by its publisher's launcher (Valorant,
            // LoL, GTA…): the publisher's entry launches it, Epic's may not.
            if existing.source == "epic" && prefers_own_launcher(&g.source) {
                let mut native = g;
                if native.cover_url.is_empty() && native.hero_url.is_empty() {
                    native.cover_url = existing.cover_url.clone();
                    native.hero_url = existing.hero_url.clone();
                    native.logo_url = existing.logo_url.clone();
                }
                games[existing_idx] = native;
                continue;
            }
            // Replace only if the existing entry lacks cover art while the new one has valid art
            let existing_has_art = !existing.cover_url.is_empty() || !existing.hero_url.is_empty();
            let new_has_art = !g.cover_url.is_empty() || !g.hero_url.is_empty();
            if !existing_has_art && new_has_art {
                games[existing_idx] = g;
            }
            continue;
        }
        if !title_key.is_empty() {
            title_index.insert(title_key, games.len());
        }
        games.push(g);
    }
    // Plugin games (e.g. Minecraft instances) are never merged by title: two
    // launchers can hold instances with the same name.
    for g in library.plugins.iter().cloned() {
        if seen_ids.insert(g.id.clone()) {
            games.push(g);
        }
    }
    let steam_path_opt = detect_steam_path();
    let playtime_map = match (&steam_path_opt, detect_active_steam_account()) {
        (Some(path), Some(acc)) => read_local_playtime(path, acc.account_id),
        _ => HashMap::new(),
    };

    let empty_lookup = HashMap::new();
    let log_analytics = steam_path_opt
        .as_ref()
        .map(|p| read_steam_playtime_analytics(p, &empty_lookup))
        .unwrap_or_default();

    let cutoff_14d_secs = now_unix().saturating_sub(14 * 86_400);
    let cutoff_14d_ymd = {
        let days = (cutoff_14d_secs / 86_400) as i64;
        let z = days + 719_468;
        let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
        let doe = (z - era * 146_097) as u64;
        let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
        let y = (yoe as i64) + era * 400;
        let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
        let mp = (5 * doy + 2) / 153;
        let d = doy - (153 * mp + 2) / 5 + 1;
        let m = if mp < 10 { mp + 3 } else { mp - 9 };
        let year = if m <= 2 { y + 1 } else { y };
        format!("{year:04}-{m:02}-{d:02}")
    };

    for exp in &settings.roblox_experiences {
        games.push(crate::roblox_games::to_game(exp));
    }

    for custom in settings.custom_games {
        let size_on_disk = fs::metadata(&custom.exe_path).map(|m| m.len()).unwrap_or(0);
        let steam_id = custom.steam_appid.filter(|id| !id.is_empty());
        let cdn = |file: &str| {
            steam_id
                .as_deref()
                .map(|id| format!("https://cdn.cloudflare.steamstatic.com/steam/apps/{id}/{file}"))
                .unwrap_or_default()
        };
        let hero_url = custom.hero_url.filter(|u| !u.is_empty()).unwrap_or_else(|| cdn("library_hero.jpg"));
        let cover_url = custom.cover_url.filter(|u| !u.is_empty()).unwrap_or_else(|| cdn("library_600x900.jpg"));
        let logo_url = cdn("logo.png");
        games.push(Game {
            id: custom.id,
            // The Steam id makes the game page load the store's description and screenshots.
            appid: steam_id.clone(),
            name: custom.name,
            source: "local".to_string(),
            size_on_disk,
            last_played: custom.last_played,
            playtime_minutes: 0,
            playtime_2weeks_minutes: 0,
            exe_path: Some(custom.exe_path),
            install_dir: None,
            hero_url: hero_url.clone(),
            logo_url,
            cover_url: cover_url.clone(),
            icon_url: cover_url,
            is_favorite: false,
            tag: "Local".to_string(),
        });
    }

    for g in &mut games {
        g.is_favorite = fav_set.contains(&g.id);
        // Library lists only need small art; swap in cached thumbnails (generated in the background)
        g.cover_url = crate::thumbs::cached_or_queue(app, &g.cover_url, crate::thumbs::COVER_WIDTH);
        g.icon_url = crate::thumbs::cached_or_queue(app, &g.icon_url, crate::thumbs::ICON_WIDTH);

        if g.source == "steam" {
            if let Some(pt) = playtime_map.get(&g.id) {
                g.playtime_minutes = pt.playtime_minutes;
                g.playtime_2weeks_minutes = pt.playtime_2weeks_minutes;
                if pt.last_played > g.last_played {
                    g.last_played = pt.last_played;
                }
            }
        }

        if let Some(&tracked_last) = settings.game_last_played.get(&g.id) {
            if tracked_last > g.last_played {
                g.last_played = tracked_last;
            }
        }

        let tracked_total: u64 = settings
            .game_daily_playtime
            .get(&g.id)
            .map(|m| m.values().map(|&v| v as u64).sum())
            .unwrap_or(0);
        if tracked_total > g.playtime_minutes {
            g.playtime_minutes = tracked_total;
        }

        if g.playtime_2weeks_minutes == 0 {
            let log_14d: u64 = log_analytics
                .game_daily_minutes
                .get(&g.id)
                .map(|m| {
                    m.iter()
                        .filter(|(d, _)| d.as_str() >= cutoff_14d_ymd.as_str())
                        .map(|(_, &v)| v as u64)
                        .sum()
                })
                .unwrap_or(0);
            let live_14d: u64 = settings
                .game_daily_playtime
                .get(&g.id)
                .map(|m| {
                    m.iter()
                        .filter(|(d, _)| d.as_str() >= cutoff_14d_ymd.as_str())
                        .map(|(_, &v)| v as u64)
                        .sum()
                })
                .unwrap_or(0);
            g.playtime_2weeks_minutes = log_14d.max(live_14d);
        }

        if let Some(custom_hero) = settings.custom_heroes.get(&g.id) {
            if !custom_hero.trim().is_empty() {
                g.hero_url = custom_hero.clone();
            }
        }
        if let Some(cover) = settings.custom_covers.get(&g.id).filter(|c| !c.trim().is_empty()) {
            g.cover_url = cover.clone();
        }
        if let Some(logo) = settings.custom_logos.get(&g.id).filter(|l| !l.trim().is_empty()) {
            g.logo_url = logo.clone();
        }
    }

    games.sort_by(|a, b| {
        b.last_played
            .cmp(&a.last_played)
            .then_with(|| a.name.to_ascii_lowercase().cmp(&b.name.to_ascii_lowercase()))
    });

    let top_played_id = games
        .iter()
        .filter(|g| g.playtime_minutes > 0)
        .max_by_key(|g| g.playtime_minutes)
        .or_else(|| games.iter().filter(|g| g.last_played > 0).max_by_key(|g| g.last_played))
        .map(|g| g.id.clone());

    for g in &mut games {
        if Some(g.id.as_str()) == top_played_id.as_deref() {
            g.tag = crate::tr!("Le plus joué", "Most played");
        } else if g.source == "epic" {
            g.tag = "Epic".to_string();
        } else if g.source == "riot" {
            g.tag = "Riot".to_string();
        } else if g.source == "battlenet" {
            g.tag = "Battle.net".to_string();
        } else if g.source == "ubisoft" {
            g.tag = "Ubisoft".to_string();
        } else if g.source == "ea" {
            g.tag = "EA".to_string();
        } else if g.source == "gog" {
            g.tag = "GOG".to_string();
        } else if g.source == "xbox" {
            g.tag = "Xbox".to_string();
        } else if g.source == "local" {
            g.tag = "Local".to_string();
        } else if plugins::is_plugin_source(&g.source) {
            // Keep the plugin's own tag (e.g. "Prism · 1.20.1 · Fabric").
        } else if g.last_played > 0 {
            g.tag = crate::tr!("Récent", "Recent");
        } else {
            g.tag = crate::tr!("Installé", "Installed");
        }
    }

    games
}

fn trigger_launch_boost_if_enabled(
    settings: &AppSettings,
    game_id: &str,
    game_label: String,
    exe_path: Option<String>,
) {
    let override_profile = settings.game_boost_profiles.get(game_id).map(|s| s.as_str());
    if let Some(effective) =
        optimizer::resolve_effective_boost_settings(&settings.boost, override_profile)
    {
        std::thread::spawn(move || {
            let _ = optimizer::activate_boost_for_launch(
                &effective,
                &game_label,
                exe_path.as_deref(),
            );
        });
    }
}

#[tauri::command]
pub fn launch_game(
    app: AppHandle,
    id: String,
    source: String,
    exe_path: Option<String>,
) -> Result<(), String> {
    let mut settings = load_settings(&app);
    let custom_args = settings
        .game_launch_args
        .get(&id)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    if source == "steam" {
        trigger_launch_boost_if_enabled(&settings, &id, crate::tr!("Jeu {id}", "Game {id}"), exe_path.clone());
        let uri = if let Some(ref args) = custom_args {
            format!("steam://run/{id}//{}/", args.replace(' ', "%20"))
        } else {
            format!("steam://rungameid/{id}")
        };
        crate::platform::open_uri(&uri)
            .map_err(|e| crate::tr!("Impossible de lancer Steam ({uri}): {e}", "Couldn't start Steam ({uri}): {e}"))?;
        settings.game_last_played.insert(id, now_unix());
        let entry = settings.activity_log.entry(today_ymd()).or_insert(0);
        *entry = entry.saturating_add(1);
        let _ = save_settings_to_disk(&app, &settings);
        return Ok(());
    }

    if source == "epic" {
        let epic_games = scan_epic_games();
        let gname = epic_games
            .iter()
            .find(|g| g.id == id)
            .map(|g| g.name.clone())
            .unwrap_or_else(|| id.clone());

        // Linux: games installed through Heroic / Legendary.
        if let Some(result) = launch_legendary_game(&id, custom_args.as_deref()) {
            trigger_launch_boost_if_enabled(&settings, &id, gname, exe_path.clone());
            result?;
            settings.game_last_played.insert(id, now_unix());
            let entry = settings.activity_log.entry(today_ymd()).or_insert(0);
            *entry = entry.saturating_add(1);
            let _ = save_settings_to_disk(&app, &settings);
            return Ok(());
        }

        if let Some((exe, dir, mut args)) = find_epic_direct_launch(&id) {
            trigger_launch_boost_if_enabled(
                &settings,
                &id,
                gname,
                Some(exe.to_string_lossy().to_string()),
            );
            if let Some(ref extra) = custom_args {
                for tok in extra.split_whitespace() {
                    args.push(tok.to_string());
                }
            }
            let mut cmd = Command::new(&exe);
            cmd.args(&args).current_dir(&dir);
            cmd.spawn()
                .map_err(|e| crate::tr!("Impossible de lancer {}: {e}", "Couldn't start {}: {e}", exe.display()))?;
        } else {
            trigger_launch_boost_if_enabled(&settings, &id, gname, exe_path.clone());
            let launch_id = epic_games
                .into_iter()
                .find(|g| g.id == id)
                .and_then(|g| g.appid)
                .unwrap_or_else(|| id.strip_prefix("epic_").unwrap_or(&id).to_string());
            // Native launcher ids look like "namespace:item:app"; Heroic ids are bare.
            #[cfg(target_os = "linux")]
            let uri = if launch_id.contains(':') {
                crate::epic_local::epic_launch_uri(&launch_id)
            } else {
                crate::heroic_local::heroic_launch_uri("legendary", &launch_id)
            };
            #[cfg(not(target_os = "linux"))]
            let uri = crate::epic_local::epic_launch_uri(&launch_id);
            crate::platform::open_uri(&uri)
                .map_err(|e| crate::tr!("Impossible de lancer Epic Games ({uri}): {e}", "Couldn't start Epic Games ({uri}): {e}"))?;
        }
        settings.game_last_played.insert(id, now_unix());
        let entry = settings.activity_log.entry(today_ymd()).or_insert(0);
        *entry = entry.saturating_add(1);
        let _ = save_settings_to_disk(&app, &settings);
        return Ok(());
    }

    if plugins::is_plugin_source(&source) {
        let game = plugins::scan_plugin_games(&settings.enabled_plugins)
            .into_iter()
            .find(|g| g.id == id)
            .ok_or_else(|| crate::tr!("Instance introuvable (plugin désactivé ?)", "Instance not found (plugin turned off?)"))?;
        trigger_launch_boost_if_enabled(&settings, &id, game.name.clone(), None);
        plugins::launch_plugin_game(&game)?;
        settings.game_last_played.insert(id, now_unix());
        let entry = settings.activity_log.entry(today_ymd()).or_insert(0);
        *entry = entry.saturating_add(1);
        let _ = save_settings_to_disk(&app, &settings);
        return Ok(());
    }

    if is_external_launcher_source(&source) {
        let found = scan_other_launcher_games()
            .into_iter()
            .find(|g| g.id == id);
        let gname = found
            .as_ref()
            .map(|g| g.name.clone())
            .unwrap_or_else(|| id.clone());
        // Paths come from our own scan, never from the webview: it must not be able to
        // start an arbitrary program.
        let resolved_exe = found.and_then(|g| g.exe_path);
        trigger_launch_boost_if_enabled(&settings, &id, gname, resolved_exe.clone());
        launch_external_launcher_game(
            &id,
            &source,
            resolved_exe.as_deref(),
            custom_args.as_deref(),
        )?;
        settings.game_last_played.insert(id, now_unix());
        let entry = settings.activity_log.entry(today_ymd()).or_insert(0);
        *entry = entry.saturating_add(1);
        let _ = save_settings_to_disk(&app, &settings);
        return Ok(());
    }

    // Only games the user added themselves; the path is read from the settings,
    // not taken from the webview.
    let _ = exe_path;
    let path_str = settings
        .custom_games
        .iter()
        .find(|g| g.id == id)
        .map(|g| g.exe_path.clone())
        .ok_or_else(|| crate::tr!("Jeu introuvable", "Game not found"))?;
    let path = Path::new(&path_str);
    if !path.exists() {
        return Err(crate::tr!("Exécutable introuvable: {path_str}", "Program not found: {path_str}"));
    }

    let custom_name = settings
        .custom_games
        .iter()
        .find(|g| g.id == id)
        .map(|g| g.name.clone())
        .unwrap_or_else(|| id.clone());
    trigger_launch_boost_if_enabled(&settings, &id, custom_name, Some(path_str.clone()));

    // Linux: Windows executables go through the runner picked for this game
    // (or the default one): umu-run, wine or a specific Proton.
    #[cfg(target_os = "linux")]
    let mut cmd = if path_str.to_ascii_lowercase().ends_with(".exe") {
        let runner = settings
            .custom_games
            .iter()
            .find(|g| g.id == id)
            .and_then(|g| g.runner.clone())
            .unwrap_or_else(|| settings.default_runner.clone());
        let prefix = app
            .path()
            .app_data_dir()
            .map(|d| d.join("prefixes").join(&id))
            .map_err(|e| crate::tr!("Dossier introuvable: {e}", "Folder not found: {e}"))?;
        crate::wine_runners::command_for(&runner, path, &prefix)
    } else {
        Command::new(path)
    };
    #[cfg(not(target_os = "linux"))]
    let mut cmd = Command::new(path);
    if let Some(parent) = path.parent() {
        cmd.current_dir(parent);
    }
    if let Some(ref extra) = custom_args {
        cmd.args(extra.split_whitespace());
    }
    cmd.spawn()
        .map_err(|e| crate::tr!("Impossible de lancer {path_str}: {e}", "Couldn't start {path_str}: {e}"))?;

    if let Some(custom) = settings.custom_games.iter_mut().find(|g| g.id == id) {
        custom.last_played = now_unix();
    }
    let key = today_ymd();
    let entry = settings.activity_log.entry(key).or_insert(0);
    *entry = entry.saturating_add(1);
    let _ = save_settings_to_disk(&app, &settings);

    Ok(())
}

const IGNORED_UTILITY_APPIDS: &[&str] = &[
    "431960",  // Wallpaper Engine
    "250820",  // SteamVR
    "388080",  // Borderless Gaming
    "993090",  // Lossless Scaling
    "228980",  // Steamworks Common Redistributables
    "1009850", // Proton Experimental
    "1493710", // Proton Experimental
    "1070560", // Steam Linux Runtime
    "1391110", // Steam Linux Runtime
];

/// Per process (pid, start time): its Wine/Proton exe and Steam app id hints.
type ProcHints = HashMap<(u32, u64), (Option<PathBuf>, Option<String>)>;
static PROC_HINTS: std::sync::LazyLock<Mutex<ProcHints>> = std::sync::LazyLock::new(|| Mutex::new(HashMap::new()));

pub fn collect_running_games_and_pids(app: &AppHandle) -> (Vec<String>, Vec<u32>) {
    let settings = load_settings(app);
    let library = library_snapshot(&settings.enabled_plugins, false);
    let steam_games = &library.steam;
    let epic_games = &library.epic;
    let other_games = &library.other;

    let mut running_ids = HashSet::new();
    let mut matched_pids: HashSet<u32> = HashSet::new();

    if let Some(running_appid) = detect_running_steam_appid() {
        if !IGNORED_UTILITY_APPIDS.contains(&running_appid.as_str())
            && steam_games.iter().any(|g| g.id == running_appid)
        {
            running_ids.insert(running_appid);
        }
    }

    let procs = crate::proc_scan::processes();

    let steam_dirs: Vec<(String, String)> = steam_games
        .iter()
        .filter(|g| !IGNORED_UTILITY_APPIDS.contains(&g.id.as_str()))
        .filter_map(|g| {
            g.install_dir.as_ref().map(|dir| {
                (
                    g.id.clone(),
                    format!("{}\\", normalize_win_path(dir).trim_end_matches('\\')),
                )
            })
        })
        .collect();

    let epic_targets: Vec<(
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        &'static [&'static str],
    )> = epic_games
        .iter()
        .map(|g| {
            let dir_prefix = g
                .install_dir
                .as_ref()
                .map(|dir| format!("{}\\", normalize_win_path(dir).trim_end_matches('\\')));
            let exe_norm = g.exe_path.as_ref().map(|p| normalize_win_path(p));
            let exe_fname = g
                .exe_path
                .as_ref()
                .and_then(|p| Path::new(p).file_name())
                .map(|n| n.to_string_lossy().to_ascii_lowercase());
            let known = epic_known_process_names(&g.name);
            (g.id.clone(), dir_prefix, exe_norm, exe_fname, known)
        })
        .collect();

    let other_targets: Vec<(
        String,
        Option<String>,
        Option<String>,
        &'static [&'static str],
    )> = other_games
        .iter()
        .map(|g| {
            // Retrac's launcher stays open in the background: only the Fortnite
            // client it starts (known process names) means a match is played.
            let dir_prefix = (g.source != "retrac").then_some(()).and(g
                .install_dir
                .as_ref()
                .map(|dir| format!("{}\\", normalize_win_path(dir).trim_end_matches('\\'))));
            let exe_norm = if g.source == "riot" || g.source == "battlenet" || g.source == "retrac" {
                None
            } else {
                g.exe_path.as_ref().map(|p| normalize_win_path(p))
            };
            let known = known_external_process_names(&g.id, &g.name);
            (g.id.clone(), dir_prefix, exe_norm, known)
        })
        .collect();

    let local_exes: Vec<(String, String, Option<String>)> = settings
        .custom_games
        .iter()
        .map(|cg| {
            let norm = normalize_win_path(&cg.exe_path);
            let fname = Path::new(&cg.exe_path)
                .file_name()
                .map(|n| n.to_string_lossy().to_ascii_lowercase());
            (cg.id.clone(), norm, fname)
        })
        .collect();

    let steam_ids: HashSet<&str> = steam_games.iter().map(|g| g.id.as_str()).collect();
    let mut proc_entries: Vec<(u32, PathBuf)> = Vec::new();
    // Linux: what a process's /proc entries say never changes while it runs:
    // read once per process, not for every process on every scan.
    let mut hints = PROC_HINTS.lock().unwrap_or_else(|e| e.into_inner());
    hints.retain(|key, _| procs.iter().any(|p| (p.pid, p.start_time) == *key));
    for proc_info in procs.iter() {
        let pid_u32 = proc_info.pid;
        if let Some(exe) = &proc_info.exe {
            proc_entries.push((pid_u32, exe.clone()));
        }
        // Linux: Proton/Wine games run under a wine preloader; recover the real .exe and Steam app id
        let (wine_hint, steam_app) = hints
            .entry((pid_u32, proc_info.start_time))
            .or_insert_with(|| (crate::platform::wine_exe_hint(pid_u32), crate::platform::steam_app_id_of(pid_u32)))
            .clone();
        if let Some(hint) = wine_hint {
            proc_entries.push((pid_u32, hint));
        }
        if let Some(app_id) = steam_app {
            if !IGNORED_UTILITY_APPIDS.contains(&app_id.as_str()) && steam_ids.contains(app_id.as_str()) {
                running_ids.insert(app_id);
                matched_pids.insert(pid_u32);
            }
        }
    }

    for (pid_u32, exe) in &proc_entries {
        let pid_u32 = *pid_u32;
        let proc_path = normalize_win_path(&exe.to_string_lossy());
        let proc_name = exe
            .file_name()
            .map(|n| n.to_string_lossy().to_ascii_lowercase());

        for (id, dir_prefix) in &steam_dirs {
            if proc_path.starts_with(dir_prefix) {
                running_ids.insert(id.clone());
                matched_pids.insert(pid_u32);
            }
        }

        let is_epic_helper = proc_name
            .as_deref()
            .map(is_ignored_epic_helper_process)
            .unwrap_or(false);
        if !is_epic_helper {
            for (id, dir_prefix, exe_norm, exe_fname, known_names) in &epic_targets {
                let by_dir = dir_prefix
                    .as_ref()
                    .map(|p| proc_path.starts_with(p))
                    .unwrap_or(false);
                let by_exe = exe_norm
                    .as_ref()
                    .map(|p| proc_path == *p)
                    .unwrap_or(false);
                let by_fname = exe_fname.is_some() && *exe_fname == proc_name;
                let by_known = proc_name
                    .as_deref()
                    .map(|pn| known_names.contains(&pn))
                    .unwrap_or(false);
                if by_dir || by_exe || by_fname || by_known {
                    running_ids.insert(id.clone());
                    matched_pids.insert(pid_u32);
                }
            }
        }

        let is_other_helper = proc_name
            .as_deref()
            .map(is_ignored_launcher_helper)
            .unwrap_or(false);
        if !is_other_helper {
            for (id, dir_prefix, exe_norm, known_names) in &other_targets {
                let by_dir = dir_prefix
                    .as_ref()
                    .map(|p| proc_path.starts_with(p))
                    .unwrap_or(false);
                let by_exe = exe_norm
                    .as_ref()
                    .map(|p| proc_path == *p)
                    .unwrap_or(false);
                let by_known = proc_name
                    .as_deref()
                    .map(|pn| known_names.contains(&pn))
                    .unwrap_or(false);
                if by_dir || by_exe || by_known {
                    running_ids.insert(id.clone());
                    matched_pids.insert(pid_u32);
                }
            }
        }

        for (id, norm_exe, fname) in &local_exes {
            if proc_path == *norm_exe || (fname.is_some() && *fname == proc_name) {
                running_ids.insert(id.clone());
                matched_pids.insert(pid_u32);
            }
        }
    }

    // Games only identifiable by command line: Minecraft instances (Java) and,
    // on Linux, Epic games running under Wine/Proton via Heroic/Legendary.
    let plugin_games = &library.plugins;
    let cmdline_epic: Vec<&Game> = if cfg!(target_os = "linux") {
        epic_games.iter().filter(|g| g.install_dir.is_some()).collect()
    } else {
        Vec::new()
    };
    if !plugin_games.is_empty() || !cmdline_epic.is_empty() {
        let snapshot = ProcSnapshot::capture();
        for g in plugin_games {
            let pids = plugins::plugin_game_pids(g, &snapshot);
            if !pids.is_empty() {
                running_ids.insert(g.id.clone());
                matched_pids.extend(pids);
            }
        }
        for g in cmdline_epic {
            let pids = cmdline_game_pids(g, &snapshot);
            if !pids.is_empty() {
                running_ids.insert(g.id.clone());
                matched_pids.extend(pids);
            }
        }
    }

    (running_ids.into_iter().collect(), matched_pids.into_iter().collect())
}


/// Processes whose command line / cwd points inside the game's install folder,
/// excluding launcher front-ends (Heroic, Legendary, wineserver...).
fn cmdline_game_pids(game: &Game, snapshot: &ProcSnapshot) -> Vec<u32> {
    let Some(dir) = game.install_dir.as_deref() else {
        return Vec::new();
    };
    snapshot.pids_referencing_dir(Path::new(dir), |e| !is_launcher_frontend(e))
}

#[tauri::command]
pub fn get_gamepad_status() -> bool {
    crate::gamepad::is_connected()
}

#[tauri::command]
pub fn update_gamepad_settings(
    app: AppHandle,
    enabled: bool,
    home_shortcut: bool,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.gamepad_enabled = enabled;
    settings.gamepad_home_shortcut = home_shortcut;
    save_settings_to_disk(&app, &settings)?;
    crate::gamepad::apply_settings(enabled, home_shortcut);
    Ok(settings)
}

#[tauri::command]
pub fn get_plugins(app: AppHandle) -> Vec<PluginInfo> {
    plugins::list_plugins(&load_settings(&app).enabled_plugins)
}

#[tauri::command]
pub fn set_plugin_enabled(
    app: AppHandle,
    id: String,
    enabled: bool,
) -> Result<Vec<PluginInfo>, String> {
    if !plugins::is_known_plugin(&id) {
        return Err(format!("Unknown plugin: {id}"));
    }
    let mut settings = load_settings(&app);
    settings.enabled_plugins.retain(|p| p != &id);
    if enabled {
        settings.enabled_plugins.push(id);
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(plugins::list_plugins(&settings.enabled_plugins))
}

#[tauri::command]
pub fn list_wine_runners() -> Vec<crate::wine_runners::WineRunner> {
    crate::wine_runners::list_runners()
}

/// Runner for one custom game, or the default when `game_id` is None.
/// `runner` = "" means auto / use the default.
#[tauri::command]
pub fn set_wine_runner(app: AppHandle, game_id: Option<String>, runner: String) -> Result<AppSettings, String> {
    let runner = runner.trim().to_string();
    if !crate::wine_runners::is_valid_runner(&runner) {
        return Err(crate::tr!("Runner introuvable: {runner}", "Runner not found: {runner}"));
    }
    let mut settings = load_settings(&app);
    match game_id {
        Some(id) => {
            let game = settings
                .custom_games
                .iter_mut()
                .find(|g| g.id == id)
                .ok_or_else(|| crate::tr!("Jeu introuvable", "Game not found"))?;
            game.runner = (!runner.is_empty()).then_some(runner);
        }
        None => settings.default_runner = runner,
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn get_running_games(app: AppHandle) -> Vec<String> {
    collect_running_games_and_pids(&app).0
}

#[tauri::command]
pub fn stop_game(
    app: AppHandle,
    id: String,
    source: String,
    exe_path: Option<String>,
) -> Result<(), String> {
    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::All,
        true,
        ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet),
    );

    let mut target_pids: Vec<u32> = Vec::new();

    if plugins::is_plugin_source(&source) {
        let settings = load_settings(&app);
        let game = plugins::scan_plugin_games(&settings.enabled_plugins)
            .into_iter()
            .find(|g| g.id == id)
            .ok_or_else(|| crate::tr!("Instance introuvable", "Instance not found"))?;
        target_pids = plugins::plugin_game_pids(&game, &ProcSnapshot::capture());
    } else if source == "steam" {
        let steam_games = scan_steam_games();
        let dir_prefix = steam_games
            .into_iter()
            .find(|g| g.id == id)
            .and_then(|g| g.install_dir)
            .map(|dir| format!("{}\\", normalize_win_path(&dir).trim_end_matches('\\')))
            .ok_or_else(|| crate::tr!("Dossier d'installation Steam introuvable", "Steam install folder not found"))?;

        for (pid, proc_info) in sys.processes() {
            let Some(exe) = proc_info.exe() else {
                continue;
            };
            let proc_path = normalize_win_path(&exe.to_string_lossy());
            if proc_path.starts_with(&dir_prefix) {
                target_pids.push(pid.as_u32());
            }
        }
    } else if source == "epic" {
        let epic_game = scan_epic_games()
            .into_iter()
            .find(|g| g.id == id)
            .ok_or_else(|| crate::tr!("Jeu Epic Games introuvable", "Epic Games game not found"))?;
        let dir_prefix = epic_game
            .install_dir
            .as_ref()
            .map(|dir| format!("{}\\", normalize_win_path(dir).trim_end_matches('\\')));
        let resolved_exe = epic_game.exe_path.clone();
        let norm_exe = resolved_exe.as_ref().map(|p| normalize_win_path(p));
        let exe_fname = resolved_exe
            .as_ref()
            .and_then(|p| Path::new(p).file_name())
            .map(|n| n.to_string_lossy().to_ascii_lowercase());
        let known_names = epic_known_process_names(&epic_game.name);

        for (pid, proc_info) in sys.processes() {
            let Some(exe) = proc_info.exe() else {
                continue;
            };
            let proc_path = normalize_win_path(&exe.to_string_lossy());
            let proc_name = exe
                .file_name()
                .map(|n| n.to_string_lossy().to_ascii_lowercase());
            if proc_name
                .as_deref()
                .map(is_ignored_epic_helper_process)
                .unwrap_or(false)
            {
                continue;
            }
            let by_dir = dir_prefix
                .as_ref()
                .map(|p| proc_path.starts_with(p))
                .unwrap_or(false);
            let by_exe = norm_exe
                .as_ref()
                .map(|p| proc_path == *p)
                .unwrap_or(false);
            let by_fname = exe_fname.is_some() && exe_fname == proc_name;
            let by_known = proc_name
                .as_deref()
                .map(|pn| known_names.contains(&pn))
                .unwrap_or(false);
            if by_dir || by_exe || by_fname || by_known {
                target_pids.push(pid.as_u32());
            }
        }
        if cfg!(target_os = "linux") {
            // Wine/Proton games only show their path in the command line.
            for pid in cmdline_game_pids(&epic_game, &ProcSnapshot::capture()) {
                if !target_pids.contains(&pid) {
                    target_pids.push(pid);
                }
            }
        }
    } else if is_external_launcher_source(&source) {
        let target_game = scan_other_launcher_games()
            .into_iter()
            .find(|g| g.id == id)
            .ok_or_else(|| crate::tr!("Jeu introuvable", "Game not found"))?;
        let dir_prefix = target_game
            .install_dir
            .as_ref()
            .map(|dir| format!("{}\\", normalize_win_path(dir).trim_end_matches('\\')));
        let known_names = known_external_process_names(&target_game.id, &target_game.name);
        let exe_norm = if target_game.source == "riot"
            || target_game.source == "battlenet"
            || target_game.source == "roblox"
        {
            None
        } else {
            target_game.exe_path.map(|p| normalize_win_path(&p))
        };

        for (pid, proc_info) in sys.processes() {
            let proc_path = proc_info
                .exe()
                .map(|e| normalize_win_path(&e.to_string_lossy()))
                .unwrap_or_default();
            let proc_name = proc_info
                .exe()
                .and_then(|e| e.file_name())
                .map(|n| n.to_string_lossy().to_ascii_lowercase())
                .or_else(|| {
                    let n = proc_info.name().to_string_lossy().to_ascii_lowercase();
                    if n.is_empty() { None } else { Some(n) }
                });
            if proc_name
                .as_deref()
                .map(is_ignored_launcher_helper)
                .unwrap_or(false)
            {
                continue;
            }
            let by_dir = !proc_path.is_empty()
                && dir_prefix
                    .as_ref()
                    .map(|p| proc_path.starts_with(p))
                    .unwrap_or(false);
            let by_exe = !proc_path.is_empty()
                && exe_norm
                    .as_ref()
                    .map(|p| proc_path == *p)
                    .unwrap_or(false);
            let by_known = proc_name
                .as_deref()
                .map(|pn| known_names.contains(&pn))
                .unwrap_or(false);
            if by_dir || by_exe || by_known {
                target_pids.push(pid.as_u32());
            }
        }
    } else {
        let settings = load_settings(&app);
        // Paths from the settings only: the webview must not pick which process to kill.
        let _ = exe_path;
        let resolved_exe = settings
            .custom_games
            .into_iter()
            .find(|g| g.id == id)
            .map(|g| g.exe_path);
        let path_str = resolved_exe.ok_or_else(|| crate::tr!("Chemin .exe introuvable", ".exe path not found"))?;
        let norm_exe = normalize_win_path(&path_str);
        let fname = Path::new(&path_str)
            .file_name()
            .map(|n| n.to_string_lossy().to_ascii_lowercase());

        for (pid, proc_info) in sys.processes() {
            let Some(exe) = proc_info.exe() else {
                continue;
            };
            let proc_path = normalize_win_path(&exe.to_string_lossy());
            let proc_name = exe
                .file_name()
                .map(|n| n.to_string_lossy().to_ascii_lowercase());
            if proc_path == norm_exe || (fname.is_some() && fname == proc_name) {
                target_pids.push(pid.as_u32());
            }
        }
    }

    if target_pids.is_empty() {
        return Err(crate::tr!("Aucun processus actif détecté pour ce jeu", "No running process found for this game"));
    }

    let mut killed_any = false;
    for pid in target_pids {
        #[cfg(target_os = "windows")]
        let killed_via_taskkill = {
            let mut cmd = Command::new("taskkill");
            cmd.args(["/PID", &pid.to_string(), "/T", "/F"]);
            crate::platform::no_window(&mut cmd);
            matches!(cmd.status(), Ok(s) if s.success())
        };
        #[cfg(not(target_os = "windows"))]
        let killed_via_taskkill = false;

        if killed_via_taskkill {
            killed_any = true;
        } else if let Some(p) = sys.process(sysinfo::Pid::from_u32(pid)) {
            if p.kill() {
                killed_any = true;
            }
        }
    }

    if killed_any {
        Ok(())
    } else {
        Err(crate::tr!("Impossible d'arrêter le processus du jeu", "Couldn't stop the game's process"))
    }
}

#[tauri::command]
pub fn update_preferences(
    app: AppHandle,
    preferences: PreferencesPayload,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.accent_palette = preferences.accent_palette;
    settings.show_friends = preferences.show_friends;
    settings.show_favorites_bar = preferences.show_favorites_bar;
    settings.show_profile_pill = preferences.show_profile_pill;
    settings.show_hero_teaser = preferences.show_hero_teaser;
    settings.right_list_count = preferences.right_list_count.clamp(4, 16);
    settings.glass_intensity = preferences.glass_intensity;
    settings.hero_vignette = preferences.hero_vignette;
    settings.reduced_motion = preferences.reduced_motion;
    settings.default_sort = preferences.default_sort;
    settings.hide_unplayed_quick = preferences.hide_unplayed_quick;
    settings.hover_select = preferences.hover_select;
    settings.minimize_on_launch = preferences.minimize_on_launch;
    settings.close_to_tray = preferences.close_to_tray;
    settings.close_launcher_after_launch = preferences.close_launcher_after_launch;
    settings.process_poll_secs = preferences.process_poll_secs.clamp(2, 15);
    settings.auto_update = preferences.auto_update;
    // Empty or unknown: keep the current channel (saving another setting
    // must never switch it).
    match preferences.update_channel.trim() {
        "dev" => settings.update_channel = "dev".to_string(),
        "stable" => settings.update_channel = "stable".to_string(),
        _ => {}
    }
    settings.language = match preferences.language.trim().to_ascii_lowercase().as_str() {
        "en" | "es" | "de" | "fr" | "pl" => preferences.language.trim().to_ascii_lowercase(),
        _ => "fr".to_string(),
    };
    crate::i18n::set_language(&settings.language);
    save_settings_to_disk(&app, &settings)?;
    crate::tray::refresh(&app);
    Ok(settings)
}

#[tauri::command]
pub fn update_dev_theme(
    app: AppHandle,
    theme: String,
    unlocked: bool,
    options: HashMap<String, bool>,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.dev_theme = theme.trim().to_string();
    settings.dev_themes_unlocked = unlocked;
    settings.dev_theme_options = options;
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn update_profile_customization(
    app: AppHandle,
    profile: ProfileCustomization,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    let clean_mode = match profile.status_mode.trim() {
        "online" | "busy" | "away" | "offline" => profile.status_mode.trim().to_string(),
        _ => "auto".to_string(),
    };
    let clean_ring = match profile.accent_ring.trim() {
        "white" | "emerald" | "sky" | "amber" | "violet" => profile.accent_ring.trim().to_string(),
        _ => "none".to_string(),
    };
    settings.profile_custom = ProfileCustomization {
        display_name: profile.display_name.trim().to_string(),
        avatar_path: profile.avatar_path.trim().to_string(),
        banner_path: profile.banner_path.trim().to_string(),
        status_mode: clean_mode,
        status_text: profile.status_text.trim().to_string(),
        accent_ring: clean_ring,
    };
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn reset_custom_heroes(app: AppHandle) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.custom_heroes.clear();
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn open_app_data_folder(app: AppHandle) -> Result<(), String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| crate::tr!("Dossier introuvable: {e}", "Folder not found: {e}"))?;
    let _ = fs::create_dir_all(&dir);
    crate::platform::open_folder(&dir)
}

#[tauri::command]
pub fn uninstall_app(app: AppHandle) -> Result<(), String> {
    capture::stop_replay_buffer_process();
    discord_rpc::disconnect_discord_rpc();
    let _ = optimizer::restore_after_game();

    if let Ok(dir) = app.path().app_data_dir() {
        let _ = fs::remove_dir_all(&dir);
    }

    #[cfg(target_os = "windows")]
    {
        let uninstall_roots = [
            (winreg::enums::HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
            (winreg::enums::HKEY_LOCAL_MACHINE, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
        ];
        for (hive, subkey) in uninstall_roots {
            if let Ok(root) = winreg::RegKey::predef(hive).open_subkey(subkey) {
                for key_name in root.enum_keys().flatten() {
                    if let Ok(entry) = root.open_subkey(&key_name) {
                        let display_name: String = entry.get_value("DisplayName").unwrap_or_default();
                        if display_name.eq_ignore_ascii_case("Kuro")
                            || display_name.eq_ignore_ascii_case("steam-launcher")
                        {
                            let uninstall_cmd: String =
                                entry.get_value("UninstallString").unwrap_or_default();
                            if !uninstall_cmd.trim().is_empty() {
                                let mut cmd = Command::new("cmd");
                                cmd.args(["/C", &uninstall_cmd]);
                                crate::platform::no_window(&mut cmd);
                                let _ = cmd.spawn();
                                app.exit(0);
                                return Ok(());
                            }
                        }
                    }
                }
            }
        }

        if let Ok(exe_path) = std::env::current_exe() {
            let exe_str = exe_path.to_string_lossy().replace('"', "");
            let script = format!("timeout /t 2 /nobreak >nul & del /f /q \"{exe_str}\"");
            let mut cmd = Command::new("cmd");
            cmd.args(["/C", &script]);
            crate::platform::no_window(&mut cmd);
            let _ = cmd.spawn();
        }
    }

    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(exe_path) = std::env::current_exe() {
            #[cfg(target_os = "macos")]
            {
                // Remove entire Kuro.app bundle if running from *.app/Contents/MacOS/*
                if let Some(app_bundle) = exe_path
                    .parent()
                    .and_then(|p| p.parent())
                    .and_then(|p| p.parent())
                    .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("app"))
                {
                    let _ = fs::remove_dir_all(app_bundle);
                } else {
                    let _ = fs::remove_file(exe_path);
                }
            }
            #[cfg(not(target_os = "macos"))]
            {
                let _ = fs::remove_file(exe_path);
            }
        }
    }

    app.exit(0);
    Ok(())
}

#[tauri::command]
pub fn get_settings(app: AppHandle) -> AppSettings {
    load_settings(&app)
}

#[tauri::command]
pub fn save_settings(
    app: AppHandle,
    steam_api_key: String,
    steam_id: String,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.steam_api_key = steam_api_key.trim().to_string();
    settings.steam_id = steam_id.trim().to_string();
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn toggle_favorite(app: AppHandle, game_id: String) -> Result<Vec<String>, String> {
    let mut settings = load_settings(&app);
    if let Some(pos) = settings.favorites.iter().position(|id| id == &game_id) {
        settings.favorites.remove(pos);
    } else {
        settings.favorites.push(game_id);
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(settings.favorites)
}

#[tauri::command]
pub async fn add_custom_game(
    app: AppHandle,
    name: String,
    exe_path: String,
    hero_url: Option<String>,
    cover_url: Option<String>,
) -> Result<CustomGame, String> {
    let clean_name = name.trim().to_string();
    let clean_exe = exe_path.trim().to_string();
    if clean_name.is_empty() || clean_exe.is_empty() {
        return Err(crate::tr!("Le nom et le chemin .exe sont requis", "A name and an .exe path are required"));
    }
    if !Path::new(&clean_exe).exists() {
        return Err(crate::tr!("Le fichier .exe sélectionné n'existe pas", "The selected .exe file doesn't exist"));
    }

    let id = format!("local_{}", now_unix());
    // Artwork and game page from the Steam store when the name matches a game there.
    let steam_appid = crate::steam_api::search_steam_appid(&clean_name).await;
    let custom = CustomGame {
        id,
        name: clean_name,
        exe_path: clean_exe,
        hero_url: hero_url.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
        cover_url: cover_url.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()),
        last_played: 0,
        steam_appid,
        metadata_checked: true,
        runner: None,
    };

    let mut settings = load_settings(&app);
    settings.custom_games.push(custom.clone());
    save_settings_to_disk(&app, &settings)?;
    Ok(custom)
}

/// Looks up artwork once for local games added before automatic metadata.
pub async fn backfill_custom_game_metadata(app: AppHandle) {
    let pending: Vec<(String, String)> = load_settings(&app)
        .custom_games
        .iter()
        .filter(|g| !g.metadata_checked)
        .map(|g| (g.id.clone(), g.name.clone()))
        .collect();
    if pending.is_empty() {
        return;
    }
    let mut found = Vec::new();
    for (id, name) in pending {
        found.push((id, crate::steam_api::search_steam_appid(&name).await));
    }
    let mut settings = load_settings(&app);
    for (id, appid) in found {
        if let Some(g) = settings.custom_games.iter_mut().find(|g| g.id == id) {
            g.steam_appid = appid;
            g.metadata_checked = true;
        }
    }
    if save_settings_to_disk(&app, &settings).is_ok() {
        let _ = tauri::Emitter::emit(&app, "library-changed", ());
    }
}

/// Replaces the library collections (the window edits them as a whole).
#[tauri::command]
pub fn save_collections(
    app: AppHandle,
    collections: Vec<crate::models::GameCollection>,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.collections = collections
        .into_iter()
        .map(|mut c| {
            c.name = c.name.trim().chars().take(60).collect();
            let mut seen = HashSet::new();
            c.game_ids.retain(|id| seen.insert(id.clone()));
            c
        })
        .filter(|c| !c.id.is_empty() && !c.name.is_empty())
        .collect();
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn remove_custom_game(app: AppHandle, game_id: String) -> Result<(), String> {
    let mut settings = load_settings(&app);
    settings.custom_games.retain(|g| g.id != game_id);
    settings.favorites.retain(|id| id != &game_id);
    save_settings_to_disk(&app, &settings)
}

#[tauri::command]
pub async fn get_steam_social() -> Result<Option<SteamSocialData>, String> {
    Ok(fetch_auto_steam_social().await)
}

static HD_BACKDROP_CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();

#[tauri::command]
pub async fn get_hd_backdrop(appid: String) -> Option<String> {
    let key = appid.trim().to_string();
    if key.is_empty() {
        return None;
    }

    let cache = HD_BACKDROP_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(cached) = guard.get(&key) {
            return Some(cached.clone());
        }
    }

    let resolved = if let Some((hero, _)) = curated_external_artwork(&key, &key) {
        Some(hero)
    } else {
        fetch_hd_backdrop(&key).await
    };
    if let Some(ref val) = resolved {
        if let Ok(mut guard) = cache.lock() {
            guard.insert(key, val.clone());
        }
    }
    resolved
}

static GAME_DETAILS_CACHE: OnceLock<Mutex<HashMap<String, GameDetails>>> = OnceLock::new();

#[tauri::command]
pub async fn get_game_details(app: AppHandle, appid: String) -> Option<GameDetails> {
    let key = appid.trim().to_string();
    if key.is_empty() {
        return None;
    }
    let lang = load_settings(&app).language;
    // Details are language dependent (Steam store text, curated descriptions).
    let cache_key = format!("{lang}|{key}");

    let cache = GAME_DETAILS_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(cached) = guard.get(&cache_key) {
            return Some(cached.clone());
        }
    }

    let resolved = if let Some(ext) = get_external_game_details(&key, &lang) {
        Some(ext)
    } else if key.contains(':') || key.starts_with("epic_") {
        get_epic_game_details(&key)
    } else {
        fetch_game_details(&key, &lang).await
    };
    if let Some(ref val) = resolved {
        if let Ok(mut guard) = cache.lock() {
            guard.insert(cache_key, val.clone());
        }
    }
    resolved
}

static ACHIEVEMENTS_CACHE: OnceLock<Mutex<HashMap<String, GameAchievementsSummary>>> =
    OnceLock::new();

#[tauri::command]
pub async fn get_game_achievements(
    app: AppHandle,
    appid: String,
) -> Option<GameAchievementsSummary> {
    let key = appid.trim().to_string();
    if key.is_empty() {
        return None;
    }

    let settings = load_settings(&app);
    let cache_key = format!("{}|{key}", settings.language);
    let cache = ACHIEVEMENTS_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(cached) = guard.get(&cache_key) {
            return Some(cached.clone());
        }
    }

    // Steam's local cache first: works with a private profile and offline.
    let local = {
        let key = key.clone();
        let lang = crate::steam_api::steam_lang_code(&settings.language).to_string();
        tauri::async_runtime::spawn_blocking(move || {
            let steam = crate::steam_local::detect_steam_path()?;
            let account = crate::steam_local::detect_active_steam_account()?;
            crate::steam_stats::read_local_achievements(&steam, account.account_id, &key, &lang)
        })
        .await
        .ok()
        .flatten()
    };
    let resolved = match local {
        Some(found) => Some(found),
        None => fetch_game_achievements(&key, &settings.steam_api_key, &settings.language).await,
    };
    if let Some(ref val) = resolved {
        if let Ok(mut guard) = cache.lock() {
            guard.insert(cache_key, val.clone());
        }
    }
    resolved
}

/// Achievement progress across the most-played Steam games, for the tracker.
#[derive(Debug, Clone, Serialize)]
pub struct AchievementOverviewGame {
    pub id: String,
    pub appid: String,
    pub name: String,
    pub cover_url: String,
    pub total: usize,
    pub unlocked: usize,
    pub percent: u32,
    /// Newest unlocks first.
    pub recent: Vec<crate::models::SteamAchievementItem>,
}

/// Up to `limit` Steam games with playtime, 6 profile requests at a time; each
/// game's summary is cached like the game page's.
#[tauri::command]
pub async fn get_achievement_overview(app: AppHandle, limit: Option<usize>) -> Vec<AchievementOverviewGame> {
    // Games with a local stats file (played on this PC) come first, most
    // recently updated first: their achievements need no network.
    let local = tauri::async_runtime::spawn_blocking(|| {
        let steam = crate::steam_local::detect_steam_path()?;
        let account = crate::steam_local::detect_active_steam_account()?;
        Some(crate::steam_stats::local_stats_appids(&steam, account.account_id))
    })
    .await
    .ok()
    .flatten()
    .unwrap_or_default();
    let appid_of = |g: &Game| g.appid.clone().unwrap_or_else(|| g.id.clone());
    let mut games: Vec<Game> = get_games_cached(&app)
        .into_iter()
        .filter(|g| g.source == "steam" && (g.playtime_minutes > 0 || local.contains_key(&appid_of(g))))
        .collect();
    games.sort_by_key(|g| {
        (
            std::cmp::Reverse(local.get(&appid_of(g)).copied().unwrap_or(std::time::UNIX_EPOCH)),
            std::cmp::Reverse(g.playtime_minutes),
        )
    });
    games.truncate(limit.unwrap_or(40).clamp(1, 120));

    let mut out = Vec::new();
    for chunk in games.chunks(6) {
        let handles: Vec<_> = chunk
            .iter()
            .map(|g| {
                let app = app.clone();
                let appid = g.appid.clone().unwrap_or_else(|| g.id.clone());
                tauri::async_runtime::spawn(async move { get_game_achievements(app, appid).await })
            })
            .collect();
        for (g, handle) in chunk.iter().zip(handles) {
            let Ok(Some(summary)) = handle.await else { continue };
            if summary.total == 0 {
                continue;
            }
            let mut recent: Vec<_> = summary.achievements.iter().filter(|a| a.unlocked).cloned().collect();
            recent.sort_by_key(|a| std::cmp::Reverse(a.unlock_time.unwrap_or(0)));
            recent.truncate(3);
            out.push(AchievementOverviewGame {
                id: g.id.clone(),
                appid: summary.appid.clone(),
                name: g.name.clone(),
                cover_url: g.cover_url.clone(),
                total: summary.total,
                unlocked: summary.unlocked,
                percent: summary.percent,
                recent,
            });
        }
    }
    out
}

/// Folders already in the library, so the PC scan only reports new games.
fn library_dirs(app: &AppHandle) -> Vec<String> {
    let mut dirs: Vec<String> = get_games_cached(app).into_iter().filter_map(|g| g.install_dir).collect();
    dirs.extend(
        load_settings(app)
            .custom_games
            .iter()
            .filter_map(|g| Path::new(&g.exe_path).parent().map(|p| p.to_string_lossy().to_string())),
    );
    dirs
}

/// Runs the PC scan and caches the result.
pub fn scan_pc_games_now(app: &AppHandle) -> Vec<crate::game_scan::FoundGame> {
    let found = crate::game_scan::scan_pc_games(&library_dirs(app));
    if let Ok(mut cache) = crate::game_scan::cache().lock() {
        *cache = Some(found.clone());
    }
    found
}

/// Games found on the PC outside the launchers (cached startup scan, or a
/// fresh one with `rescan`). Ones added since are left out.
#[tauri::command]
pub async fn get_pc_games(app: AppHandle, rescan: Option<bool>) -> Vec<crate::game_scan::FoundGame> {
    let cached = crate::game_scan::cache().lock().ok().and_then(|c| c.clone());
    let list = match cached {
        Some(list) if !rescan.unwrap_or(false) => list,
        _ => {
            let a = app.clone();
            tauri::async_runtime::spawn_blocking(move || scan_pc_games_now(&a)).await.unwrap_or_default()
        }
    };
    let added: HashSet<String> = load_settings(&app)
        .custom_games
        .iter()
        .map(|g| g.exe_path.to_ascii_lowercase())
        .collect();
    list.into_iter().filter(|g| !added.contains(&g.exe_path.to_ascii_lowercase())).collect()
}

/// Boost off vs on FPS test (PresentMon) on the game in the foreground.
#[tauri::command]
pub async fn run_fps_benchmark(app: AppHandle, secs: Option<u64>) -> Result<crate::bench::BenchResult, String> {
    crate::bench::run(app, secs.unwrap_or(30)).await
}

/// Steam accounts remembered on this PC (for the account switcher).
#[tauri::command]
pub async fn get_steam_accounts() -> Vec<crate::steam_accounts::SteamAccount> {
    tauri::async_runtime::spawn_blocking(crate::steam_accounts::list_accounts)
        .await
        .unwrap_or_default()
}

/// Restarts Steam on another remembered account, then reloads the library.
#[tauri::command]
pub async fn switch_steam_account(app: AppHandle, account_name: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || crate::steam_accounts::switch_account(&account_name))
        .await
        .map_err(|e| e.to_string())??;
    let _ = tauri::Emitter::emit(&app, "library-changed", ());
    Ok(())
}

/// Streamable account for share links; an empty email signs out. The
/// password is only replaced when a new one is given.
#[tauri::command]
pub fn set_streamable_account(
    app: AppHandle,
    email: String,
    password: Option<String>,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    let email = email.trim().to_string();
    if email.is_empty() {
        settings.streamable_email.clear();
        settings.streamable_password.clear();
    } else {
        if let Some(pw) = password.filter(|p| !p.is_empty()) {
            settings.streamable_password = crate::protect::protect(&pw)
                .ok_or_else(|| crate::tr!("Chiffrement du mot de passe impossible", "Couldn't encrypt the password"))?;
        }
        if settings.streamable_password.is_empty() {
            return Err(crate::tr!("Mot de passe Streamable requis", "Streamable password required"));
        }
        settings.streamable_email = email;
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn update_discord_settings(
    app: AppHandle,
    _enabled: bool,
    _client_id: String,
    webhook_url: String,
) -> Result<AppSettings, String> {
    let clean_webhook = webhook_url.trim().to_string();
    if !clean_webhook.is_empty()
        && !(clean_webhook.starts_with("https://discord.com/api/webhooks/")
            || clean_webhook.starts_with("https://discordapp.com/api/webhooks/"))
    {
        return Err(crate::tr!(
            "L'URL Webhook doit commencer par https://discord.com/api/webhooks/",
            "The webhook URL must start with https://discord.com/api/webhooks/"
        ));
    }

    let mut settings = load_settings(&app);
    settings.discord_rpc_enabled = true;
    settings.discord_client_id = String::new();
    settings.discord_webhook_url = clean_webhook;
    save_settings_to_disk(&app, &settings)?;

    let active_game = detect_active_game_name(&app);
    discord_rpc::sync_discord_presence(
        true,
        discord_rpc::DEFAULT_DISCORD_CLIENT_ID,
        active_game.as_deref(),
    );

    Ok(settings)
}

#[tauri::command]
pub fn get_boost_status() -> BoostStatus {
    optimizer::get_boost_status()
}

#[tauri::command]
pub fn update_boost_settings(
    app: AppHandle,
    boost_settings: BoostSettings,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.boost = boost_settings;
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn run_manual_boost(app: AppHandle) -> BoostStatus {
    let settings = load_settings(&app);
    let label = detect_active_game_name(&app).unwrap_or_else(|| "Kuro".to_string());
    optimizer::activate_boost_for_launch(&settings.boost, &label, None)
}

#[tauri::command]
pub fn apply_boost_preset(app: AppHandle, preset: String) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.boost = optimizer::preset_to_settings(&preset);
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn set_game_boost_config(
    app: AppHandle,
    game_id: String,
    profile: String,
    launch_args: String,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    let clean_profile = profile.trim().to_ascii_lowercase();
    if clean_profile.is_empty() || clean_profile == "inherit" {
        settings.game_boost_profiles.remove(&game_id);
    } else {
        settings.game_boost_profiles.insert(game_id.clone(), clean_profile);
    }
    let clean_args = launch_args.trim().to_string();
    if clean_args.is_empty() {
        settings.game_launch_args.remove(&game_id);
    } else {
        settings.game_launch_args.insert(game_id, clean_args);
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

#[tauri::command]
pub fn apply_windows_gaming_baseline(app: AppHandle) -> BoostStatus {
    let settings = load_settings(&app);
    optimizer::apply_windows_baseline_tweaks(&settings.boost)
}

#[tauri::command]
pub fn restore_boost() -> BoostStatus {
    optimizer::restore_after_game()
}

#[tauri::command]
pub fn clean_shader_and_temp_cache() -> CacheCleanResult {
    optimizer::clean_shader_and_temp_cache()
}

#[tauri::command]
pub fn get_discord_rpc_status() -> DiscordRpcStatus {
    discord_rpc::get_discord_rpc_status()
}

#[tauri::command]
pub async fn send_capture_to_discord_webhook(
    app: AppHandle,
    path: String,
) -> Result<String, String> {
    capture::send_capture_to_discord_webhook(&app, path).await
}

#[tauri::command]
pub fn set_custom_hero(
    app: AppHandle,
    game_id: String,
    hero_url: String,
) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    let clean = hero_url.trim().to_string();
    if clean.is_empty() {
        settings.custom_heroes.remove(&game_id);
    } else {
        settings.custom_heroes.insert(game_id, clean);
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

/// What is installed on this PC, for the game details page.
#[derive(Debug, Clone, Serialize, Default)]
pub struct GameInstallInfo {
    /// Steam build id (the version Steam reports).
    pub build_id: Option<String>,
    /// Last update of the installed files (unix seconds).
    pub last_updated: Option<u64>,
    pub install_dir: Option<String>,
    pub size_on_disk: u64,
}

#[tauri::command]
pub async fn get_game_install_info(app: AppHandle, game_id: String) -> GameInstallInfo {
    tauri::async_runtime::spawn_blocking(move || {
        let Some(game) = get_games_cached(&app).into_iter().find(|g| g.id == game_id) else {
            return GameInstallInfo::default();
        };
        let mut info = GameInstallInfo {
            install_dir: game.install_dir.clone(),
            size_on_disk: game.size_on_disk,
            ..Default::default()
        };
        if game.source == "steam" {
            let appid = game.appid.clone().unwrap_or_default();
            let manifest = crate::steam_local::detect_steam_path()
                .map(|p| crate::steam_local::get_library_folders(&p))
                .unwrap_or_default()
                .into_iter()
                .map(|lib| lib.join("steamapps").join(format!("appmanifest_{appid}.acf")))
                .find(|p| p.is_file())
                .and_then(|p| std::fs::read_to_string(p).ok())
                .and_then(|raw| crate::vdf::parse_vdf(&raw).ok());
            if let Some(state) = manifest.as_ref().and_then(|m| m.get_ci("AppState")) {
                info.build_id = state.get_str_ci("buildid").map(str::to_string).filter(|b| b != "0");
                info.last_updated = state.get_str_ci("LastUpdated").and_then(|t| t.parse().ok()).filter(|t| *t > 0);
            }
        }
        if info.last_updated.is_none() {
            // Other stores: when the game's files last changed.
            info.last_updated = game
                .exe_path
                .as_deref()
                .and_then(|e| std::fs::metadata(e).ok())
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs());
        }
        info
    })
    .await
    .unwrap_or_default()
}

/// ProtonDB rating of a Steam game (how well it runs on Linux through Proton).
#[derive(Debug, Clone, Serialize)]
pub struct ProtonDbSummary {
    /// "platinum", "gold", "silver", "bronze", "borked" or "pending".
    pub tier: String,
    pub trending_tier: Option<String>,
    pub total: u64,
}

fn protondb_cache() -> &'static Mutex<HashMap<String, Option<ProtonDbSummary>>> {
    static CACHE: OnceLock<Mutex<HashMap<String, Option<ProtonDbSummary>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

#[tauri::command]
pub async fn get_protondb_summary(appid: String) -> Option<ProtonDbSummary> {
    let appid = appid.trim().to_string();
    if appid.is_empty() || !appid.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    if let Some(hit) = protondb_cache().lock().ok().and_then(|c| c.get(&appid).cloned()) {
        return hit;
    }
    let url = format!("https://www.protondb.com/api/v1/reports/summaries/{appid}.json");
    let json: Option<serde_json::Value> = async {
        let client = reqwest::Client::builder()
            .timeout(std::time::Duration::from_secs(8))
            .user_agent("Kuro")
            .build()
            .ok()?;
        let resp = client.get(&url).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        resp.json().await.ok()
    }
    .await;
    let summary = json.and_then(|j| {
        Some(ProtonDbSummary {
            tier: j.get("tier")?.as_str()?.to_string(),
            trending_tier: j.get("trendingTier").and_then(|t| t.as_str()).map(str::to_string),
            total: j.get("total").and_then(|t| t.as_u64()).unwrap_or(0),
        })
    });
    if let Ok(mut c) = protondb_cache().lock() {
        c.insert(appid, summary.clone());
    }
    summary
}

/// Downloads and updates in progress in every store.
#[tauri::command]
pub async fn get_downloads() -> Vec<crate::downloads::DownloadItem> {
    tauri::async_runtime::spawn_blocking(crate::downloads::list_downloads).await.unwrap_or_default()
}

/// Opens the store's own download page (resume, pause, reorder).
#[tauri::command]
pub fn open_store_downloads(source: String) -> Result<(), String> {
    let uri = match source.as_str() {
        "steam" => "steam://open/downloads",
        "epic" => "com.epicgames.launcher://store/library",
        _ => return Err(crate::tr!("Boutique non prise en charge", "Store not supported")),
    };
    crate::platform::open_uri(uri)
}

/// Steam library folders and their free space, for the install picker.
#[tauri::command]
pub async fn get_steam_libraries() -> Vec<crate::downloads::SteamLibrary> {
    tauri::async_runtime::spawn_blocking(crate::downloads::steam_libraries).await.unwrap_or_default()
}

fn steam_restart_blocked(app: &AppHandle) -> Option<String> {
    let (running, _) = collect_running_games_and_pids(app);
    (!running.is_empty()).then(|| {
        crate::tr!(
            "Fermez votre jeu d'abord : Steam doit redémarrer pour lancer le téléchargement.",
            "Close your game first: Steam has to restart to start the download."
        )
    })
}

/// Starts downloading a Steam game into `library`: Steam restarts in the
/// background and picks it up.
#[tauri::command]
pub async fn start_steam_download(app: AppHandle, appid: String, name: String, library: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(e) = steam_restart_blocked(&app) {
            return Err(e);
        }
        crate::downloads::queue_steam_install(&appid, &name, &library)?;
        crate::downloads::restart_steam_soon();
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Resumes a paused or queued Steam download.
#[tauri::command]
pub async fn resume_steam_download(app: AppHandle, appid: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        if let Some(e) = steam_restart_blocked(&app) {
            return Err(e);
        }
        crate::downloads::queue_steam_resume(&appid)?;
        crate::downloads::restart_steam_soon();
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// GPU and driver, and whether DLSS 5 is officially available on this PC.
#[tauri::command]
pub async fn get_gpu_dlss_status() -> crate::dlss::GpuDlssStatus {
    tauri::async_runtime::spawn_blocking(crate::dlss::gpu_status).await.unwrap_or_default()
}

fn dlss_game_paths(app: &AppHandle, game_id: &str) -> Result<(Game, PathBuf), String> {
    let game = get_games_cached(app)
        .into_iter()
        .find(|g| g.id == game_id)
        .ok_or_else(|| crate::tr!("Jeu introuvable", "Game not found"))?;
    let dir = game
        .install_dir
        .clone()
        .map(PathBuf::from)
        .filter(|d| d.is_dir())
        .ok_or_else(|| crate::tr!("Dossier du jeu introuvable", "Game folder not found"))?;
    Ok((game, dir))
}

/// DLSS in one game (versions, frame generation, DLSS 5 state, anti-cheat).
#[tauri::command]
pub async fn get_game_dlss_info(app: AppHandle, game_id: String) -> Result<crate::dlss::GameDlssInfo, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (game, dir) = dlss_game_paths(&app, &game_id)?;
        Ok(crate::dlss::game_info_for(&dir, game.exe_path.as_deref().map(Path::new), &game.source, game.appid.as_deref()))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Puts the DLSS 5 files the user picked next to the game. Returns a warning
/// when the library isn't NVIDIA-signed (patched copy).
#[tauri::command]
pub async fn install_dlss5(
    app: AppHandle,
    game_id: String,
    reshade: String,
    addon: String,
    library: String,
) -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (game, dir) = dlss_game_paths(&app, &game_id)?;
        let info = crate::dlss::game_info_for(&dir, game.exe_path.as_deref().map(Path::new), &game.source, game.appid.as_deref());
        let target = info
            .target_dir
            .clone()
            .map(PathBuf::from)
            .ok_or_else(|| crate::tr!("Exécutable du jeu introuvable", "Game executable not found"))?;
        crate::dlss::install(
            &target,
            &info,
            crate::dlss::Dlss5Files { reshade: Path::new(&reshade), addon: Path::new(&addon), library: Path::new(&library) },
        )
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Removes Kuro's DLSS 5 setup from a game and restores the original files.
#[tauri::command]
pub async fn uninstall_dlss5(app: AppHandle, game_id: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let (game, dir) = dlss_game_paths(&app, &game_id)?;
        let info = crate::dlss::game_info_for(&dir, game.exe_path.as_deref().map(Path::new), &game.source, game.appid.as_deref());
        let target = info.target_dir.map(PathBuf::from).ok_or_else(|| crate::tr!("Dossier du jeu introuvable", "Game folder not found"))?;
        crate::dlss::uninstall(&target)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Shows or hides a game on the home screen (the library always lists it).
#[tauri::command]
pub fn set_home_visibility(app: AppHandle, game_id: String, visible: bool) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.home_hidden.retain(|g| g != &game_id);
    settings.home_shown.retain(|g| g != &game_id);
    if visible {
        settings.home_shown.push(game_id);
    } else {
        settings.home_hidden.push(game_id);
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

/// Roblox games by name, or the one a pasted link / place id points to.
#[tauri::command]
pub async fn search_roblox_experiences(query: String) -> Vec<crate::roblox_games::RobloxExperience> {
    crate::roblox_games::search(&query).await
}

/// Adds a Roblox experience to the library (once).
#[tauri::command]
pub fn add_roblox_experience(app: AppHandle, experience: crate::roblox_games::RobloxExperience) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    if !settings.roblox_experiences.iter().any(|e| e.place_id == experience.place_id) {
        settings.roblox_experiences.push(experience);
        save_settings_to_disk(&app, &settings)?;
        library_snapshot(&settings.enabled_plugins, true);
        let _ = tauri::Emitter::emit(&app, "library-changed", ());
    }
    Ok(settings)
}

#[tauri::command]
pub fn remove_roblox_experience(app: AppHandle, place_id: u64) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    settings.roblox_experiences.retain(|e| e.place_id != place_id);
    save_settings_to_disk(&app, &settings)?;
    let _ = tauri::Emitter::emit(&app, "library-changed", ());
    Ok(settings)
}

/// Logo shown over a game's background; an empty `logo_url` restores the original.
#[tauri::command]
pub fn set_custom_logo(app: AppHandle, game_id: String, logo_url: String) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    let clean = logo_url.trim().to_string();
    if clean.is_empty() {
        settings.custom_logos.remove(&game_id);
    } else {
        settings.custom_logos.insert(game_id, clean);
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

/// Library cover for one game; an empty `cover_url` restores the original.
#[tauri::command]
pub fn set_custom_cover(app: AppHandle, game_id: String, cover_url: String) -> Result<AppSettings, String> {
    let mut settings = load_settings(&app);
    let clean = cover_url.trim().to_string();
    if clean.is_empty() {
        settings.custom_covers.remove(&game_id);
    } else {
        settings.custom_covers.insert(game_id, clean);
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(settings)
}

/// GET on the SteamGridDB API for the built-in covers plugin (the API sends no
/// CORS headers, so the webview can't call it directly). `path` is relative to
/// `/api/v2`, e.g. `/search/autocomplete/portal` or `/grids/game/123?dimensions=600x900`.
#[tauri::command]
pub async fn steamgriddb_get(api_key: String, path: String) -> Result<serde_json::Value, String> {
    let key = api_key.trim();
    if key.is_empty() {
        return Err(crate::tr!("Clé API SteamGridDB manquante", "Missing SteamGridDB API key"));
    }
    if !path.starts_with('/') || path.contains("..") || path.contains("://") {
        return Err(format!("Invalid SteamGridDB path: {path}"));
    }
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())?;
    let resp = client
        .get(format!("https://www.steamgriddb.com/api/v2{path}"))
        .bearer_auth(key)
        .header("User-Agent", concat!("Kuro-Launcher/", env!("CARGO_PKG_VERSION")))
        .send()
        .await
        .map_err(|e| crate::tr!("SteamGridDB injoignable: {e}", "Couldn't reach SteamGridDB: {e}"))?;
    let status = resp.status();
    if status == reqwest::StatusCode::UNAUTHORIZED || status == reqwest::StatusCode::FORBIDDEN {
        return Err(crate::tr!("Clé API SteamGridDB refusée", "SteamGridDB rejected the API key"));
    }
    // 404 = no game / no images: the API still answers with JSON ({success:false}).
    if !status.is_success() && status != reqwest::StatusCode::NOT_FOUND {
        return Err(format!("SteamGridDB HTTP {status}"));
    }
    resp.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn open_game_folder(
    app: AppHandle,
    id: String,
    source: String,
    exe_path: Option<String>,
) -> Result<(), String> {
    let target_dir = if source == "steam" {
        scan_steam_games()
            .into_iter()
            .find(|g| g.id == id)
            .and_then(|g| g.install_dir)
            .ok_or_else(|| crate::tr!("Dossier d'installation Steam introuvable", "Steam install folder not found"))?
    } else if source == "epic" {
        let epic_game = scan_epic_games().into_iter().find(|g| g.id == id);
        epic_game
            .as_ref()
            .and_then(|g| g.install_dir.clone())
            .or_else(|| {
                exe_path
                    .as_deref()
                    .or_else(|| epic_game.as_ref().and_then(|g| g.exe_path.as_deref()))
                    .and_then(|p| Path::new(p).parent())
                    .map(|p| p.to_string_lossy().to_string())
            })
            .ok_or_else(|| crate::tr!("Dossier d'installation Epic Games introuvable", "Epic Games install folder not found"))?
    } else if plugins::is_plugin_source(&source) {
        let settings = load_settings(&app);
        plugins::scan_plugin_games(&settings.enabled_plugins)
            .into_iter()
            .find(|g| g.id == id)
            .and_then(|g| g.install_dir)
            .ok_or_else(|| crate::tr!("Instance introuvable", "Instance not found"))?
    } else {
        let settings = load_settings(&app);
        let resolved_exe = exe_path.or_else(|| {
            settings
                .custom_games
                .into_iter()
                .find(|g| g.id == id)
                .map(|g| g.exe_path)
        });
        let path_str = resolved_exe.ok_or_else(|| crate::tr!("Chemin .exe introuvable", ".exe path not found"))?;
        Path::new(&path_str)
            .parent()
            .map(|p| p.to_string_lossy().to_string())
            .ok_or_else(|| crate::tr!("Dossier parent introuvable", "Parent folder not found"))?
    };

    if !Path::new(&target_dir).exists() {
        return Err(crate::tr!("Dossier introuvable: {target_dir}", "Folder not found: {target_dir}"));
    }

    crate::platform::open_folder(Path::new(&target_dir))?;

    Ok(())
}

#[tauri::command]
pub fn get_replay_status(app: AppHandle) -> ReplayStatus {
    capture::get_replay_status(&app)
}

#[tauri::command]
pub fn start_replay_buffer(app: AppHandle) -> Result<ReplayStatus, String> {
    capture::start_replay_buffer(&app)
}

#[tauri::command]
pub async fn repair_capture(app: AppHandle) -> Result<ReplayStatus, String> {
    tauri::async_runtime::spawn_blocking(move || capture::repair_capture(&app))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn stop_replay_buffer(app: AppHandle) -> ReplayStatus {
    capture::stop_replay_buffer(&app)
}

#[tauri::command]
pub fn save_replay_clip(app: AppHandle) -> Result<CaptureItem, String> {
    capture::save_replay_clip(&app)
}

#[tauri::command]
pub fn trim_clip(
    app: AppHandle,
    path: String,
    start_sec: f64,
    end_sec: f64,
) -> Result<CaptureItem, String> {
    capture::trim_clip(&app, path, start_sec, end_sec)
}

#[tauri::command]
pub fn take_screenshot(app: AppHandle) -> Result<CaptureItem, String> {
    capture::take_screenshot(&app)
}

#[tauri::command]
pub fn list_captures(app: AppHandle) -> Vec<CaptureItem> {
    capture::list_captures(&app)
}

#[tauri::command]
pub fn delete_capture(app: AppHandle, path: String) -> Result<(), String> {
    capture::delete_capture(&app, path)
}

#[tauri::command]
pub fn open_captures_folder(app: AppHandle) -> Result<(), String> {
    capture::open_captures_folder(&app)
}

#[tauri::command]
pub fn list_audio_devices() -> Vec<String> {
    capture::list_audio_devices()
}

#[tauri::command]
pub fn toggle_pin_capture(app: AppHandle, filename: String) -> Result<bool, String> {
    capture::toggle_pin_capture(&app, filename)
}

#[tauri::command]
pub fn copy_capture_to_clipboard(app: AppHandle, path: String) -> Result<(), String> {
    capture::copy_capture_to_clipboard(&app, path)
}

#[tauri::command]
pub fn compress_for_discord(app: AppHandle, path: String) -> Result<CaptureItem, String> {
    capture::compress_for_discord(&app, path)
}

#[tauri::command]
pub async fn share_clip_link(
    app: AppHandle,
    path: String,
    expire_minutes: u32,
) -> Result<ShareLinkResult, String> {
    capture::share_clip_link(&app, path, expire_minutes).await
}

#[tauri::command]
pub fn get_clip_waveform(app: AppHandle, path: String) -> Result<Vec<f32>, String> {
    capture::get_clip_waveform(&app, path)
}

#[tauri::command]
pub fn capture_clip_frame(
    app: AppHandle,
    path: String,
    time_sec: f64,
) -> Result<CaptureItem, String> {
    capture::capture_clip_frame(&app, path, time_sec)
}

#[tauri::command]
pub fn rename_capture(
    app: AppHandle,
    filename: String,
    title: String,
) -> Result<Option<String>, String> {
    capture::rename_capture(&app, filename, title)
}

#[tauri::command]
pub fn add_timeline_bookmark(app: AppHandle, label: Option<String>) {
    capture::add_timeline_bookmark(&app, label, "bookmark");
}

#[tauri::command]
pub fn get_latest_overlay_toast() -> Option<OverlayToastPayload> {
    overlay::get_latest_overlay_toast()
}

#[tauri::command]
pub fn test_overlay_notification(app: AppHandle) {
    overlay::show_overlay_notification_force(
        &app,
        "autoclip",
        "Auto-Clip · ACE".to_string(),
        crate::tr!("Aperçu de l'overlay en jeu", "In-game overlay preview"),
    );
}

#[tauri::command]
pub fn update_capture_settings(
    app: AppHandle,
    mut capture_settings: CaptureSettings,
) -> Result<AppSettings, String> {
    capture_settings.replay_duration = capture_settings.replay_duration.clamp(10, 600);
    let prev = load_settings(&app);
    let was_active = capture::get_replay_status(&app).active;
    let need_restart = was_active
        && capture_settings.clips_enabled
        && (prev.capture.replay_duration != capture_settings.replay_duration
            || prev.capture.fps != capture_settings.fps
            || prev.capture.codec != capture_settings.codec
            || prev.capture.quality != capture_settings.quality
            || prev.capture.resolution != capture_settings.resolution
            || prev.capture.include_cursor != capture_settings.include_cursor
            || prev.capture.custom_captures_dir != capture_settings.custom_captures_dir
            || prev.capture.audio_device != capture_settings.audio_device
            || prev.capture.mic_device != capture_settings.mic_device
            || prev.capture.mic_noise_suppression != capture_settings.mic_noise_suppression);

    capture::sync_global_shortcuts(&app, &capture_settings)?;
    let clips_toggled = prev.capture.clips_enabled != capture_settings.clips_enabled;
    crate::voice::apply(&app, capture_settings.voice_commands);

    let mut next = prev;
    next.capture = capture_settings;
    save_settings_to_disk(&app, &next)?;
    capture::enforce_storage_limit(&app);

    if clips_toggled {
        capture::apply_clips_enabled(&app, &next.capture);
    } else if need_restart {
        capture::stop_replay_buffer_process();
        let _ = capture::start_replay_buffer(&app);
    }

    Ok(next)
}

pub fn detect_active_game_name(app: &AppHandle) -> Option<String> {
    let running = get_running_games(app.clone());
    if let Some(first_id) = running.first() {
        if let Some(name) = get_games_cached(app)
            .into_iter()
            .find(|g| &g.id == first_id)
            .map(|g| g.name)
        {
            return Some(name);
        }
    }
    watcher::detect_active_external_game()
}

#[tauri::command]
pub fn install_cs2_gsi() -> Result<String, String> {
    watcher::install_cs2_gsi_config()
}

#[tauri::command]
pub fn install_dota2_gsi() -> Result<String, String> {
    watcher::install_dota2_gsi_config()
}

fn parse_session_slot_weekday(date: &str, start_time: &str) -> Option<(usize, usize)> {
    let mut dp = date.trim().split('-');
    let y: i64 = dp.next()?.parse().ok()?;
    let m: i64 = dp.next()?.parse().ok()?;
    let d: i64 = dp.next()?.parse().ok()?;
    let y_adj = y - if m <= 2 { 1 } else { 0 };
    let era = if y_adj >= 0 { y_adj } else { y_adj - 399 } / 400;
    let yoe = y_adj - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    let weekday = ((days + 3).rem_euclid(7)) as usize;

    let hh: u32 = start_time.trim().split(':').next()?.parse().ok()?;
    let slot = match hh {
        0..=7 => 0,
        8..=11 => 1,
        12..=17 => 2,
        _ => 3,
    };
    Some((slot, weekday))
}

#[tauri::command]
pub fn get_playtime_analytics(app: AppHandle) -> PlaytimeAnalytics {
    let settings = load_settings(&app);
    let games = get_games_cached(&app);
    let mut name_lookup: HashMap<String, String> = HashMap::new();
    for g in &games {
        name_lookup.insert(g.id.clone(), g.name.clone());
    }

    let mut analytics = detect_steam_path()
        .map(|p| read_steam_playtime_analytics(&p, &name_lookup))
        .unwrap_or_default();

    // Sum hourly_matrix for exact Steam total session minutes before merging non-Steam sessions
    let mut total_session_mins: u64 = analytics
        .hourly_matrix
        .iter()
        .flat_map(|row| row.iter())
        .map(|&m| m as u64)
        .sum();

    // Merge tracked Epic & Local sessions into hourly matrix, counts, and recent timeline
    for mut sess in settings.tracked_sessions {
        if sess.duration_mins == 0 {
            continue;
        }
        if let Some(resolved_name) = name_lookup.get(&sess.game_id) {
            sess.game_name = resolved_name.clone();
        }
        if let Some((slot, weekday)) = parse_session_slot_weekday(&sess.date, &sess.start_time) {
            analytics.hourly_matrix[slot][weekday] =
                analytics.hourly_matrix[slot][weekday].saturating_add(sess.duration_mins);
        }
        let day_entry = analytics
            .game_daily_minutes
            .entry(sess.game_id.clone())
            .or_default()
            .entry(sess.date.clone())
            .or_insert(0);
        if sess.duration_mins > *day_entry {
            *day_entry = sess.duration_mins;
        }
        total_session_mins = total_session_mins.saturating_add(sess.duration_mins as u64);
        analytics.total_sessions += 1;
        analytics.recent_sessions.push(sess);
    }

    // Merge live tracked minutes (max per game+date so active/non-Steam sessions appear too)
    for (game_id, day_map) in settings.game_daily_playtime {
        let entry = analytics.game_daily_minutes.entry(game_id).or_default();
        for (date, mins) in day_map {
            let cur = entry.entry(date).or_insert(0);
            if mins > *cur {
                *cur = mins;
            }
        }
    }

    if analytics.total_sessions > 0 {
        analytics.avg_session_mins =
            (total_session_mins / analytics.total_sessions as u64) as u32;
    }

    analytics
        .recent_sessions
        .sort_by(|a, b| b.started_at.cmp(&a.started_at));
    analytics.recent_sessions.truncate(20);

    let mut recomputed_daily: HashMap<String, u32> = HashMap::new();
    for day_map in analytics.game_daily_minutes.values() {
        for (date, mins) in day_map {
            *recomputed_daily.entry(date.clone()).or_insert(0) += *mins;
        }
    }
    analytics.daily_totals = recomputed_daily;
    analytics
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub release_url: String,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub notes: String,
}

#[derive(Debug, serde::Deserialize, Default)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
}

#[derive(Debug, serde::Deserialize, Default)]
struct GithubRelease {
    tag_name: String,
    html_url: String,
    body: Option<String>,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

fn parse_semver_tuple(raw: &str) -> (u64, u64, u64) {
    let clean = raw
        .trim()
        .trim_start_matches(['v', 'V'])
        .split(['-', '+'])
        .next()
        .unwrap_or("0.0.0");
    let mut parts = clean.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

fn pick_platform_asset(assets: &[GithubAsset]) -> Option<&GithubAsset> {
    #[cfg(target_os = "windows")]
    let exts: &[&str] = &[".exe", ".msi"];
    #[cfg(target_os = "macos")]
    let exts: &[&str] = &[".dmg"];
    // AppImage copies update through tauri-plugin-updater; this fallback only
    // hands a system package to the distro's installer.
    #[cfg(target_os = "linux")]
    let exts: &[&str] = if std::env::var_os("APPIMAGE").is_some() {
        &[]
    } else if Path::new("/usr/bin/dpkg").exists() {
        &[".deb"]
    } else {
        &[".rpm"]
    };
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    let exts: &[&str] = &[];

    for ext in exts {
        if let Some(found) = assets
            .iter()
            .find(|a| a.name.to_ascii_lowercase().ends_with(&ext.to_ascii_lowercase()))
        {
            return Some(found);
        }
    }
    None
}

#[tauri::command]
pub async fn check_for_update() -> Result<UpdateCheckResult, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("Client HTTP erreur: {e}"))?;

    let resp = client
        .get("https://api.github.com/repos/Kurolauncher/kuro-launcher/releases/latest")
        .header("User-Agent", format!("Kuro-Launcher/{current_version}"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| crate::tr!("Vérification mise à jour impossible: {e}", "Couldn't check for updates: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("GitHub API HTTP {}", resp.status()));
    }

    let release: GithubRelease = resp
        .json()
        .await
        .map_err(|e| crate::tr!("Réponse release invalide: {e}", "Invalid release response: {e}"))?;

    let latest_version = release
        .tag_name
        .trim()
        .trim_start_matches(['v', 'V'])
        .to_string();

    let update_available =
        parse_semver_tuple(&latest_version) > parse_semver_tuple(&current_version);
    let asset = pick_platform_asset(&release.assets);

    Ok(UpdateCheckResult {
        current_version,
        latest_version,
        update_available,
        release_url: release.html_url,
        download_url: asset.map(|a| a.browser_download_url.clone()),
        asset_name: asset.map(|a| a.name.clone()),
        notes: release.body.unwrap_or_default(),
    })
}

#[tauri::command]
pub async fn download_and_install_update(url: String, filename: String) -> Result<String, String> {
    let allowed = url.starts_with("https://github.com/Kurolauncher/kuro-launcher/")
        || url.starts_with("https://objects.githubusercontent.com/")
        || url.starts_with("https://release-assets.githubusercontent.com/");
    if !allowed {
        return Err(crate::tr!("URL de mise à jour non autorisée.", "Update URL not allowed."));
    }

    let safe_name: String = filename
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let safe_name = if safe_name.trim_matches('.').is_empty() {
        "Kuro-Update.exe".to_string()
    } else {
        safe_name
    };

    let update_dir = std::env::temp_dir().join("kuro-updates");
    fs::create_dir_all(&update_dir).map_err(|e| crate::tr!("Dossier temp erreur: {e}", "Temporary folder error: {e}"))?;
    let target_path = update_dir.join(&safe_name);

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(180))
        .build()
        .map_err(|e| format!("Client HTTP erreur: {e}"))?;

    let resp = client
        .get(&url)
        .header("User-Agent", "Kuro-Launcher-Updater")
        .send()
        .await
        .map_err(|e| crate::tr!("Téléchargement échoué: {e}", "Download failed: {e}"))?;

    if !resp.status().is_success() {
        return Err(crate::tr!("Téléchargement HTTP {}", "Download HTTP {}", resp.status()));
    }

    let bytes = resp
        .bytes()
        .await
        .map_err(|e| crate::tr!("Lecture téléchargement échouée: {e}", "Reading the download failed: {e}"))?;
    fs::write(&target_path, &bytes).map_err(|e| crate::tr!("Écriture fichier échouée: {e}", "Writing the file failed: {e}"))?;

    #[cfg(target_os = "windows")]
    crate::platform::open_uri(&target_path.to_string_lossy())
        .map_err(|e| crate::tr!("Lancement installeur échoué: {e}", "Starting the installer failed: {e}"))?;

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(&target_path)
            .spawn()
            .map_err(|e| crate::tr!("Ouverture installeur échouée: {e}", "Opening the installer failed: {e}"))?;
    }

    #[cfg(target_os = "linux")]
    {
        std::process::Command::new("xdg-open")
            .arg(&target_path)
            .spawn()
            .map_err(|e| crate::tr!("Ouverture installeur échouée: {e}", "Opening the installer failed: {e}"))?;
    }

    Ok(target_path.to_string_lossy().to_string())
}

/// Opens a Kuro GitHub page (release notes) in the default browser.
/// Opens a web link in the browser (game website, ProtonDB, store page).
/// Only plain https links: never files, other schemes or command lines.
/// Store catalog (all stores, owned or not): featured shelves.
#[tauri::command]
pub async fn get_catalog_home() -> crate::catalog::CatalogHome {
    crate::catalog::home().await
}

/// One page of the Steam catalog, optionally for one tag.
#[tauri::command]
pub async fn browse_catalog(filter: String, tag: Option<u32>, page: u32) -> Vec<crate::catalog::CatalogItem> {
    crate::catalog::browse(&filter, tag, page).await
}

#[tauri::command]
pub async fn search_catalog(query: String) -> Vec<crate::catalog::CatalogItem> {
    crate::catalog::search(&query).await
}

/// Opens a game's page in its launcher (Battle.net, Steam, Epic).
#[tauri::command]
pub fn open_store_uri(uri: String) -> Result<(), String> {
    let u = uri.trim();
    let allowed = ["battlenet://", "steam://", "com.epicgames.launcher://"].iter().any(|p| u.starts_with(p));
    if !allowed || u.chars().any(|c| c.is_whitespace() || c == '"' || c == '&' || c == '|') || u.len() > 512 {
        return Err(crate::tr!("Lien non autorisé.", "Link not allowed."));
    }
    crate::platform::open_uri(u)
}

#[tauri::command]
pub fn open_link(url: String) -> Result<(), String> {
    let u = url.trim();
    if !u.starts_with("https://") || u.chars().any(|c| c.is_whitespace() || c == '"' || c == '`') || u.len() > 2048 {
        return Err(crate::tr!("Lien non autorisé.", "Link not allowed."));
    }
    crate::platform::open_uri(u)
}

#[tauri::command]
pub fn open_release_page(url: String) -> Result<(), String> {
    if !url.starts_with("https://github.com/Kurolauncher/kuro-launcher/") {
        return Err(crate::tr!("URL non autorisée.", "URL not allowed."));
    }
    crate::platform::open_uri(&url)
}

#[tauri::command]
pub async fn get_uninstalled_steam_games(app: AppHandle) -> Vec<Game> {
    let settings = load_settings(&app);
    let fav_set: HashSet<String> = settings.favorites.iter().cloned().collect();
    let installed_ids: HashSet<String> = scan_steam_games()
        .into_iter()
        .map(|g| g.id)
        .collect();

    // 1. Instant 100%-offline local scan from Steam's appcache/appinfo.vdf (includes 0h never-downloaded games)
    let mut owned = crate::steam_local::scan_uninstalled_steam_games_local(&installed_ids);

    // 2. Supplement from Steam Web API / public XML if API key is set or local appinfo was empty
    if owned.is_empty() || !settings.steam_api_key.trim().is_empty() {
        let mut seen: HashSet<String> = owned.iter().map(|g| g.id.clone()).collect();
        let remote = crate::steam_api::fetch_owned_steam_games(
            &settings.steam_api_key,
            &settings.steam_id,
            &installed_ids,
        )
        .await;
        for g in remote {
            if !installed_ids.contains(&g.id) && seen.insert(g.id.clone()) {
                owned.push(g);
            }
        }
    }

    let steam_path = crate::steam_local::detect_steam_path();
    for g in &mut owned {
        g.is_favorite = fav_set.contains(&g.id);
        // Web API results only carry CDN art; Steam usually has it on disk already.
        if let Some(sp) = &steam_path {
            let (hero, logo, cover, icon) = crate::steam_local::find_local_steam_art(sp, &g.id);
            for (slot, local) in [(&mut g.hero_url, hero), (&mut g.logo_url, logo), (&mut g.cover_url, cover), (&mut g.icon_url, icon)] {
                if let Some(local) = local {
                    *slot = local;
                }
            }
        }
        g.cover_url = crate::thumbs::cached_or_queue(&app, &g.cover_url, crate::thumbs::COVER_WIDTH);
        g.icon_url = crate::thumbs::cached_or_queue(&app, &g.icon_url, crate::thumbs::ICON_WIDTH);
    }
    owned.sort_by(|a, b| {
        b.last_played
            .cmp(&a.last_played)
            .then_with(|| b.playtime_minutes.cmp(&a.playtime_minutes))
            .then_with(|| a.name.cmp(&b.name))
    });
    owned
}

#[tauri::command]
pub fn install_steam_game(appid: String) -> Result<(), String> {
    let clean = appid.trim();
    if clean.is_empty() || !clean.chars().all(|c| c.is_ascii_digit()) {
        return Err(crate::tr!("AppID Steam invalide.", "Invalid Steam AppID."));
    }
    let uri = format!("steam://install/{clean}");
    crate::platform::open_uri(&uri)
        .map_err(|e| crate::tr!("Impossible d'ouvrir l'installation Steam ({uri}): {e}", "Couldn't open the Steam install ({uri}): {e}"))
}

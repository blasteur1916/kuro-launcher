//! Optional plugins beyond the Minecraft instance launchers: Minecraft PvP
//! clients, ATLauncher, GDLauncher, Thunderstore / r2modman mod profiles and
//! emulators (RetroArch, Dolphin, PCSX2). Included from `plugins.rs`.

use super::*;
use serde_json::Value;

pub const PLUGIN_ATLAUNCHER: &str = "minecraft_atlauncher";
pub const PLUGIN_GDLAUNCHER: &str = "minecraft_gdlauncher";
pub const PLUGIN_MC_CLIENTS: &str = "minecraft_clients";
pub const PLUGIN_THUNDERSTORE: &str = "modding_thunderstore";
pub const PLUGIN_RETROARCH: &str = "emulator_retroarch";
pub const PLUGIN_DOLPHIN: &str = "emulator_dolphin";
pub const PLUGIN_PCSX2: &str = "emulator_pcsx2";

pub const SOURCE_ATLAUNCHER: &str = "atlauncher";
pub const SOURCE_GDLAUNCHER: &str = "gdlauncher";
pub const SOURCE_MC_CLIENT: &str = "mcclient";
pub const SOURCE_THUNDERSTORE: &str = "thunderstore";
pub const SOURCE_RETROARCH: &str = "retroarch";
pub const SOURCE_DOLPHIN: &str = "dolphin";
pub const SOURCE_PCSX2: &str = "pcsx2";

/// Ids of non-Minecraft plugin games.
pub const EXTRA_ID_PREFIX: &str = "plg_";

pub fn is_extra_source(source: &str) -> bool {
    matches!(
        source,
        SOURCE_ATLAUNCHER
            | SOURCE_GDLAUNCHER
            | SOURCE_MC_CLIENT
            | SOURCE_THUNDERSTORE
            | SOURCE_RETROARCH
            | SOURCE_DOLPHIN
            | SOURCE_PCSX2
    )
}

pub fn scan_extra(id: &str) -> Option<Vec<Game>> {
    Some(match id {
        PLUGIN_ATLAUNCHER => scan_atlauncher(),
        PLUGIN_GDLAUNCHER => scan_gdlauncher(),
        PLUGIN_MC_CLIENTS => scan_mc_clients(),
        PLUGIN_THUNDERSTORE => scan_thunderstore(),
        PLUGIN_RETROARCH => scan_retroarch(),
        PLUGIN_DOLPHIN => scan_dolphin(),
        PLUGIN_PCSX2 => scan_pcsx2(),
        _ => return None,
    })
}

pub fn extra_data_roots(id: &str) -> Option<Vec<PathBuf>> {
    Some(match id {
        PLUGIN_ATLAUNCHER => atlauncher_dirs(),
        PLUGIN_GDLAUNCHER => gdlauncher_dirs(),
        PLUGIN_MC_CLIENTS => mc_clients().into_iter().map(|(_, _, dir, _)| dir).collect(),
        PLUGIN_THUNDERSTORE => thunderstore_roots(),
        PLUGIN_RETROARCH => retroarch_dirs(),
        PLUGIN_DOLPHIN => dolphin_ini().map(|p| vec![p]).unwrap_or_default(),
        PLUGIN_PCSX2 => pcsx2_ini().map(|p| vec![p]).unwrap_or_default(),
        _ => return None,
    })
}

pub fn launch_extra(game: &Game) -> Option<Result<(), String>> {
    Some(match game.source.as_str() {
        SOURCE_ATLAUNCHER => launch_atlauncher(game),
        SOURCE_GDLAUNCHER => launch_gdlauncher(),
        SOURCE_MC_CLIENT | SOURCE_DOLPHIN | SOURCE_PCSX2 | SOURCE_RETROARCH => launch_exe_game(game),
        SOURCE_THUNDERSTORE => launch_thunderstore(game),
        _ => return None,
    })
}

pub fn extra_pids(game: &Game, snapshot: &ProcSnapshot) -> Option<Vec<u32>> {
    let dir = |p: &Option<String>| p.as_deref().map(PathBuf::from);
    Some(match game.source.as_str() {
        SOURCE_ATLAUNCHER | SOURCE_GDLAUNCHER => dir(&game.install_dir)
            .map(|d| snapshot.pids_referencing_dir(&d, is_java_process))
            .unwrap_or_default(),
        SOURCE_MC_CLIENT => dir(&game.install_dir)
            .map(|d| snapshot.pids_referencing_dir(&d, |_| true))
            .unwrap_or_default(),
        // The rom path sits in the emulator's command line.
        SOURCE_RETROARCH | SOURCE_DOLPHIN | SOURCE_PCSX2 => game
            .tag
            .split_once('\u{1f}')
            .map(|(_, rom)| PathBuf::from(rom))
            .or_else(|| dir(&game.install_dir))
            .map(|rom| snapshot.pids_referencing_dir(&rom, |_| true))
            .unwrap_or_default(),
        // The game itself runs from its Steam folder.
        SOURCE_THUNDERSTORE => game
            .exe_path
            .as_deref()
            .map(|d| snapshot.pids_referencing_dir(Path::new(d), |e| !crate::proc_scan::is_launcher_frontend(e)))
            .unwrap_or_default(),
        _ => return None,
    })
}

/* -------------------------------------------------------------------------
   Shared helpers
   ------------------------------------------------------------------------- */

fn home() -> Option<PathBuf> {
    env_dir("USERPROFILE").or_else(|| env_dir("HOME"))
}

fn documents_dirs() -> Vec<PathBuf> {
    let mut out = Vec::new();
    if let Some(h) = home() {
        out.push(h.join("Documents"));
        out.push(h.join("OneDrive").join("Documents"));
    }
    out
}

/// (display name, install dir) of every program Windows lists as installed.
#[cfg(target_os = "windows")]
fn installed_programs() -> Vec<(String, PathBuf)> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;
    fn exe_dir(raw: &str) -> Option<PathBuf> {
        let s = raw.trim().trim_start_matches('"');
        let lower = s.to_ascii_lowercase();
        let end = lower.find(".exe").or_else(|| lower.find(".ico"))? + 4;
        Path::new(&s[..end]).parent().map(Path::to_path_buf)
    }
    let mut out = Vec::new();
    for (hive, key) in [
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall"),
        (HKEY_CURRENT_USER, r"Software\Microsoft\Windows\CurrentVersion\Uninstall"),
    ] {
        let Ok(root) = RegKey::predef(hive).open_subkey(key) else { continue };
        for name in root.enum_keys().flatten() {
            let Ok(sub) = root.open_subkey(&name) else { continue };
            let Ok(display) = sub.get_value::<String, _>("DisplayName") else { continue };
            let dir = sub
                .get_value::<String, _>("InstallLocation")
                .ok()
                .map(|s| PathBuf::from(s.trim().trim_matches('"')))
                .filter(|p| p.is_dir())
                .or_else(|| {
                    ["DisplayIcon", "UninstallString"]
                        .iter()
                        .find_map(|v| sub.get_value::<String, _>(*v).ok().and_then(|s| exe_dir(&s)))
                });
            if let Some(dir) = dir.filter(|d| d.is_dir()) {
                out.push((display, dir));
            }
        }
    }
    out
}

#[cfg(not(target_os = "windows"))]
fn installed_programs() -> Vec<(String, PathBuf)> {
    Vec::new()
}

/// An executable on PATH (macOS / Linux launchers).
fn on_path(name: &str) -> Option<PathBuf> {
    let paths = std::env::var_os("PATH")?;
    std::env::split_paths(&paths).map(|p| p.join(name)).find(|p| p.is_file())
}

/// First existing file among `candidates`.
fn first_file(candidates: impl IntoIterator<Item = PathBuf>) -> Option<PathBuf> {
    candidates.into_iter().find(|p| p.is_file())
}

/// Install dir of a Windows program whose name matches `keyword`.
fn program_dir(keyword: &str) -> Vec<PathBuf> {
    let kw = keyword.to_ascii_lowercase();
    installed_programs()
        .into_iter()
        .filter(|(name, _)| name.to_ascii_lowercase().contains(&kw))
        .map(|(_, dir)| dir)
        .collect()
}

fn spawn_detached(exe: &Path, args: &[String]) -> Result<(), String> {
    let mut cmd = Command::new(exe);
    cmd.args(args);
    if let Some(dir) = exe.parent() {
        cmd.current_dir(dir);
    }
    crate::platform::no_window(&mut cmd);
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| crate::tr!("Impossible de lancer {}: {e}", "Couldn't start {}: {e}", exe.display()))
}

/// Games launched as "emulator/app + arguments": both are kept in the Game.
/// `exe_path` holds the program, `tag` "Label\u{1f}rom" for emulators.
fn launch_exe_game(game: &Game) -> Result<(), String> {
    let exe = game
        .exe_path
        .as_deref()
        .map(PathBuf::from)
        .filter(|p| p.is_file())
        .ok_or_else(|| crate::tr!("Programme introuvable", "Program not found"))?;
    let rom = game.tag.split_once('\u{1f}').map(|(_, r)| r.to_string());
    let args: Vec<String> = match (game.source.as_str(), rom) {
        (SOURCE_DOLPHIN, Some(rom)) => vec!["-b".into(), "-e".into(), rom],
        (SOURCE_PCSX2, Some(rom)) => vec!["-batch".into(), "--".into(), rom],
        (SOURCE_RETROARCH, Some(rom)) => retroarch_args(rom),
        _ => Vec::new(),
    };
    spawn_detached(&exe, &args)
}

const ROM_SCAN_LIMIT: usize = 3000;

/// Files with one of `exts` under `dirs` (depth ≤ 4 when recursive).
fn scan_roms(dirs: &[(PathBuf, bool)], exts: &[&str]) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for (root, recursive) in dirs {
        let mut stack = vec![(root.clone(), 0u8)];
        while let Some((dir, depth)) = stack.pop() {
            let Ok(entries) = fs::read_dir(&dir) else { continue };
            for e in entries.flatten() {
                let p = e.path();
                let Ok(ft) = e.file_type() else { continue };
                if ft.is_dir() {
                    if *recursive && depth < 4 {
                        stack.push((p, depth + 1));
                    }
                } else if p
                    .extension()
                    .and_then(|x| x.to_str())
                    .is_some_and(|x| exts.iter().any(|w| w.eq_ignore_ascii_case(x)))
                    && seen.insert(p.to_string_lossy().to_ascii_lowercase())
                {
                    out.push(p);
                    if out.len() >= ROM_SCAN_LIMIT {
                        return out;
                    }
                }
            }
        }
    }
    out
}

/// "Super Mario Sunshine (USA) [!]" → "Super Mario Sunshine".
pub fn rom_title(stem: &str) -> String {
    let mut out = String::new();
    let mut depth = 0i32;
    for c in stem.chars() {
        match c {
            '(' | '[' => depth += 1,
            ')' | ']' => depth = (depth - 1).max(0),
            _ if depth == 0 => out.push(if c == '_' { ' ' } else { c }),
            _ => {}
        }
    }
    let t = out.split_whitespace().collect::<Vec<_>>().join(" ");
    if t.is_empty() {
        stem.to_string()
    } else {
        t
    }
}

fn rom_game(source: &str, short: &str, label: &str, title: String, rom: &Path, emulator: &Path) -> Game {
    let slug = slugify(&rom.to_string_lossy());
    Game {
        id: format!("{EXTRA_ID_PREFIX}{short}_{slug}"),
        appid: None,
        name: title,
        source: source.to_string(),
        size_on_disk: fs::metadata(rom).map(|m| m.len()).unwrap_or(0),
        last_played: 0,
        playtime_minutes: 0,
        playtime_2weeks_minutes: 0,
        exe_path: Some(emulator.to_string_lossy().to_string()),
        install_dir: rom.parent().map(|p| p.to_string_lossy().to_string()),
        hero_url: String::new(),
        logo_url: String::new(),
        cover_url: String::new(),
        icon_url: String::new(),
        is_favorite: false,
        tag: format!("{label}\u{1f}{}", rom.to_string_lossy()),
    }
}

/// Values of every `key = value` line in `[section]` (keys may repeat).
pub fn ini_section_values(raw: &str, section: &str, key_prefix: &str) -> Vec<(String, String)> {
    let mut current = String::new();
    let mut out = Vec::new();
    for line in raw.lines() {
        let line = line.trim();
        if let Some(name) = line.strip_prefix('[').and_then(|l| l.strip_suffix(']')) {
            current = name.trim().to_string();
            continue;
        }
        if !current.eq_ignore_ascii_case(section) {
            continue;
        }
        if let Some((k, v)) = line.split_once('=') {
            let k = k.trim();
            if k.to_ascii_lowercase().starts_with(&key_prefix.to_ascii_lowercase()) {
                out.push((k.to_string(), v.trim().trim_matches('"').to_string()));
            }
        }
    }
    out
}

/* -------------------------------------------------------------------------
   Minecraft PvP clients: Lunar, Dawn (ex-Feather), Feather, Badlion
   ------------------------------------------------------------------------- */

/// (slug, name, install dir, exe).
fn mc_clients() -> Vec<(&'static str, &'static str, PathBuf, PathBuf)> {
    const CLIENTS: &[(&str, &str, &str, &[&str])] = &[
        ("lunar", "Lunar Client", "lunar client", &["Lunar Client.exe"]),
        ("dawn", "Dawn", "dawn", &["Dawn.exe", "Dawn Launcher.exe", "Dawn Client.exe"]),
        ("feather", "Feather Client", "feather", &["Feather Launcher.exe", "Feather Client.exe", "Feather.exe"]),
        ("badlion", "Badlion Client", "badlion", &["Badlion Client.exe"]),
    ];
    let programs = installed_programs();
    let local_programs = env_dir("LOCALAPPDATA").map(|d| d.join("Programs"));
    let mut out = Vec::new();
    for (slug, name, keyword, exes) in CLIENTS {
        let mut dirs: Vec<PathBuf> = programs
            .iter()
            .filter(|(display, _)| {
                let d = display.to_ascii_lowercase();
                // "Dawn" is a common word: whole word only.
                d.split(|c: char| !c.is_alphanumeric()).any(|w| w == *keyword) || (keyword.contains(' ') && d.contains(keyword))
            })
            .map(|(_, dir)| dir.clone())
            .collect();
        if let Some(lp) = &local_programs {
            dirs.push(lp.join(name));
            dirs.push(lp.join(format!("{slug}-launcher")));
        }
        if let Some((dir, exe)) = dirs
            .into_iter()
            .find_map(|d| first_file(exes.iter().map(|e| d.join(e))).map(|exe| (d, exe)))
        {
            out.push((*slug, *name, dir, exe));
        }
    }
    out
}

fn scan_mc_clients() -> Vec<Game> {
    let (hero, cover) = curated_external_artwork("minecraft", "Minecraft").unwrap_or_default();
    mc_clients()
        .into_iter()
        .map(|(slug, name, dir, exe)| Game {
            id: format!("{ID_PREFIX}client_{slug}"),
            appid: Some(format!("minecraft_client_{slug}")),
            name: name.to_string(),
            source: SOURCE_MC_CLIENT.to_string(),
            size_on_disk: 0,
            last_played: 0,
            playtime_minutes: 0,
            playtime_2weeks_minutes: 0,
            exe_path: Some(exe.to_string_lossy().to_string()),
            install_dir: Some(dir.to_string_lossy().to_string()),
            hero_url: hero.clone(),
            logo_url: String::new(),
            cover_url: cover.clone(),
            icon_url: cover.clone(),
            is_favorite: false,
            tag: "Minecraft · PvP".to_string(),
        })
        .collect()
}

/* -------------------------------------------------------------------------
   ATLauncher
   ------------------------------------------------------------------------- */

fn atlauncher_dirs() -> Vec<PathBuf> {
    let mut c = Vec::new();
    if let Some(d) = env_dir("APPDATA") {
        c.push(d.join("ATLauncher"));
    }
    c.extend(program_dir("atlauncher"));
    if let Some(h) = home() {
        c.push(h.join(".local/share/atlauncher"));
        c.push(h.join(".var/app/com.atlauncher.ATLauncher/data/atlauncher"));
        c.push(h.join("Library/Application Support/ATLauncher"));
    }
    let mut seen = HashSet::new();
    c.into_iter()
        .filter(|d| d.join("instances").is_dir())
        .filter(|d| seen.insert(d.to_string_lossy().to_ascii_lowercase()))
        .collect()
}

fn scan_atlauncher() -> Vec<Game> {
    let mut out = Vec::new();
    for root in atlauncher_dirs() {
        let Ok(entries) = fs::read_dir(root.join("instances")) else { continue };
        for e in entries.flatten() {
            let dir = e.path();
            let Ok(raw) = fs::read_to_string(dir.join("instance.json")) else { continue };
            let json: Value = serde_json::from_str(&raw).unwrap_or(Value::Null);
            let folder = e.file_name().to_string_lossy().to_string();
            let name = json
                .pointer("/launcher/name")
                .and_then(Value::as_str)
                .unwrap_or(&folder)
                .to_string();
            let version = json.get("id").and_then(Value::as_str).unwrap_or_default();
            let loader = json
                .pointer("/launcher/loaderVersion/type")
                .and_then(Value::as_str)
                .and_then(loader_label);
            out.push(instance_to_game(InstanceInfo {
                source: SOURCE_ATLAUNCHER,
                key: folder,
                name,
                instance_dir: dir.clone(),
                game_dir: dir,
                tag: instance_tag("ATLauncher", version, loader),
                last_played: 0,
                playtime_minutes: 0,
                icon_path: None,
            }));
        }
    }
    out
}

fn launch_atlauncher(game: &Game) -> Result<(), String> {
    let folder = game
        .install_dir
        .as_deref()
        .and_then(|d| Path::new(d).file_name())
        .map(|f| f.to_string_lossy().to_string())
        .ok_or_else(|| crate::tr!("Instance introuvable", "Instance not found"))?;
    let exe = atlauncher_dirs()
        .into_iter()
        .find_map(|d| first_file([d.join("ATLauncher.exe"), d.join("atlauncher")]))
        .or_else(|| on_path("atlauncher"))
        .ok_or_else(|| crate::tr!("ATLauncher introuvable", "ATLauncher not found"))?;
    spawn_detached(&exe, &["--launch".to_string(), folder])
}

/* -------------------------------------------------------------------------
   GDLauncher (Carbon)
   ------------------------------------------------------------------------- */

fn gdlauncher_dirs() -> Vec<PathBuf> {
    let mut c = Vec::new();
    if let Some(d) = env_dir("APPDATA") {
        c.push(d.join("gdlauncher_carbon").join("data"));
    }
    if let Some(h) = home() {
        c.push(h.join(".local/share/gdlauncher_carbon/data"));
        c.push(h.join("Library/Application Support/gdlauncher_carbon/data"));
    }
    c.into_iter().filter(|d| d.join("instances").is_dir()).collect()
}

fn scan_gdlauncher() -> Vec<Game> {
    let mut out = Vec::new();
    for root in gdlauncher_dirs() {
        let Ok(entries) = fs::read_dir(root.join("instances")) else { continue };
        for e in entries.flatten() {
            let dir = e.path();
            let Ok(raw) = fs::read_to_string(dir.join("instance.json")) else { continue };
            let json: Value = serde_json::from_str(&raw).unwrap_or(Value::Null);
            let folder = e.file_name().to_string_lossy().to_string();
            let name = json.get("name").and_then(Value::as_str).unwrap_or(&folder).to_string();
            let version = json
                .pointer("/game_configuration/version/release")
                .and_then(Value::as_str)
                .unwrap_or_default();
            let game_dir = if dir.join("instance").is_dir() { dir.join("instance") } else { dir.clone() };
            out.push(instance_to_game(InstanceInfo {
                source: SOURCE_GDLAUNCHER,
                key: folder,
                name,
                instance_dir: dir,
                game_dir,
                tag: instance_tag("GDLauncher", version, None),
                last_played: 0,
                playtime_minutes: 0,
                icon_path: None,
            }));
        }
    }
    out
}

fn launch_gdlauncher() -> Result<(), String> {
    let exe = env_dir("LOCALAPPDATA")
        .and_then(|d| first_file([d.join("Programs/GDLauncher/GDLauncher.exe"), d.join("Programs/gdlauncher-carbon/GDLauncher.exe")]))
        .or_else(|| program_dir("gdlauncher").into_iter().find_map(|d| first_file([d.join("GDLauncher.exe")])))
        .or_else(|| on_path("gdlauncher"))
        .ok_or_else(|| crate::tr!("GDLauncher introuvable", "GDLauncher not found"))?;
    spawn_detached(&exe, &[])
}

/* -------------------------------------------------------------------------
   Thunderstore Mod Manager / r2modman / Gale profiles (BepInEx, launched via Steam)
   ------------------------------------------------------------------------- */

/// Data folders holding `<game>/profiles/<profile>`: r2modman / Thunderstore
/// Mod Manager name game folders like "RiskOfRain2", Gale by slug ("risk-of-rain-2").
fn thunderstore_roots() -> Vec<PathBuf> {
    let mut c = Vec::new();
    if let Some(d) = env_dir("APPDATA") {
        c.push(d.join("Thunderstore Mod Manager").join("DataFolder"));
        c.push(d.join("r2modmanPlus-local"));
        c.push(d.join("com.kesomannen.gale"));
    }
    if let Some(h) = home() {
        c.push(h.join(".config/r2modmanPlus-local"));
        c.push(h.join(".var/app/com.github.ebkr.r2modman/config/r2modmanPlus-local"));
        c.push(h.join(".local/share/com.kesomannen.gale"));
        c.push(h.join(".var/app/com.kesomannen.gale/data/com.kesomannen.gale"));
    }
    c.into_iter().filter(|d| d.is_dir()).collect()
}

/// Gale's cached Thunderstore game list: folder name (slug or r2modman dir) → Steam appid.
fn thunderstore_appids(roots: &[PathBuf]) -> HashMap<String, String> {
    roots
        .iter()
        .filter_map(|r| fs::read_to_string(r.join("games.json")).ok())
        .flat_map(|raw| parse_thunderstore_games(&raw))
        .collect()
}

pub fn parse_thunderstore_games(raw: &str) -> Vec<(String, String)> {
    let Ok(json) = serde_json::from_str::<Value>(raw) else { return Vec::new() };
    let mut out = Vec::new();
    for g in json.get("games").and_then(Value::as_array).into_iter().flatten() {
        let Some(id) = g.pointer("/platforms/steam/id").and_then(Value::as_u64) else { continue };
        for key in ["slug", "r2DirName"] {
            if let Some(name) = g.get(key).and_then(Value::as_str) {
                out.push((name.to_ascii_lowercase(), id.to_string()));
            }
        }
    }
    out
}

fn norm_title(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase()
}

/// Steam game for a manager folder ("REPO" → "R.E.P.O.", "RiskOfRain2" → "Risk of Rain 2").
pub fn match_steam_game<'a>(folder: &str, steam: &'a [Game]) -> Option<&'a Game> {
    let key = norm_title(folder);
    if key.len() < 3 {
        return None;
    }
    steam
        .iter()
        .find(|g| norm_title(&g.name) == key)
        .or_else(|| steam.iter().find(|g| norm_title(&g.name).starts_with(&key)))
}

fn scan_thunderstore() -> Vec<Game> {
    let roots = thunderstore_roots();
    if roots.is_empty() {
        return Vec::new();
    }
    let steam = crate::steam_local::scan_steam_games();
    let appids = thunderstore_appids(&roots);
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    for root in roots {
        let Ok(games) = fs::read_dir(&root) else { continue };
        for g in games.flatten() {
            let folder = g.file_name().to_string_lossy().to_string();
            let by_id = appids
                .get(&folder.to_ascii_lowercase())
                .and_then(|id| steam.iter().find(|s| s.appid.as_deref() == Some(id.as_str())));
            let Some(steam_game) = by_id.or_else(|| match_steam_game(&folder, &steam)) else { continue };
            let (Some(appid), Some(game_dir)) = (steam_game.appid.clone(), steam_game.install_dir.clone()) else {
                continue;
            };
            let Ok(profiles) = fs::read_dir(g.path().join("profiles")) else { continue };
            for p in profiles.flatten() {
                let profile_dir = p.path();
                // Empty profiles (no BepInEx yet) can't start modded.
                if !profile_dir.join("BepInEx").is_dir() {
                    continue;
                }
                let profile = p.file_name().to_string_lossy().to_string();
                // Same game + profile name in two managers: keep the first.
                if !seen.insert(profile_dir.to_string_lossy().to_string()) {
                    continue;
                }
                let (hero, logo, cover, icon) = crate::steam_local::steam_cdn_urls(&appid);
                out.push(Game {
                    id: format!("{EXTRA_ID_PREFIX}ts_{}_{}", slugify(&folder), slugify(&profile)),
                    appid: Some(appid.clone()),
                    name: format!("{} · {profile}", steam_game.name),
                    source: SOURCE_THUNDERSTORE.to_string(),
                    size_on_disk: 0,
                    last_played: mtime_secs(&profile_dir),
                    playtime_minutes: 0,
                    playtime_2weeks_minutes: 0,
                    // The Steam game folder: where the game runs from.
                    exe_path: Some(game_dir.clone()),
                    install_dir: Some(profile_dir.to_string_lossy().to_string()),
                    hero_url: hero,
                    logo_url: logo,
                    cover_url: cover,
                    icon_url: icon,
                    is_favorite: false,
                    tag: format!("Thunderstore · {profile}"),
                });
            }
        }
    }
    out
}

/// Same launch as r2modman: BepInEx's Doorstop (`winhttp.dll` in the game
/// folder) loads the profile given on the command line, through Steam.
fn launch_thunderstore(game: &Game) -> Result<(), String> {
    let profile = PathBuf::from(game.install_dir.as_deref().unwrap_or_default());
    let game_dir = PathBuf::from(game.exe_path.as_deref().unwrap_or_default());
    let appid = game.appid.clone().unwrap_or_default();
    if !profile.is_dir() || !game_dir.is_dir() || appid.is_empty() {
        return Err(crate::tr!("Profil ou jeu introuvable", "Profile or game not found"));
    }
    // Proton: the game sees Linux paths through Wine's Z: drive.
    let proton_prefix = proton_prefix(&game_dir, &appid);
    if cfg!(target_os = "linux") && proton_prefix.is_none() {
        return Err(crate::tr!(
            "Jeu Linux natif : lance ce profil depuis ton gestionnaire de mods",
            "Native Linux game: start this profile from your mod manager"
        ));
    }
    for file in ["winhttp.dll", "doorstop_config.ini"] {
        let (src, dst) = (profile.join(file), game_dir.join(file));
        if src.is_file() && !dst.is_file() {
            fs::copy(&src, &dst)
                .map_err(|e| crate::tr!("Copie de {file} impossible : {e}", "Couldn't copy {file}: {e}"))?;
        }
    }
    if let Some(prefix) = &proton_prefix {
        enable_wine_dll_override(prefix, "winhttp")?;
    }
    let preloader = profile.join("BepInEx").join("core").join("BepInEx.Preloader.dll");
    let preloader = if proton_prefix.is_some() {
        wine_path(&preloader)
    } else {
        preloader.to_string_lossy().to_string()
    };
    // Doorstop 4 renamed its switches.
    let v4 = fs::read_to_string(profile.join("doorstop_config.ini"))
        .map(|s| s.contains("target_assembly"))
        .unwrap_or(false);
    let mut args = vec!["-applaunch".to_string(), appid];
    if v4 {
        args.extend(["--doorstop-enabled".into(), "true".into(), "--doorstop-target-assembly".into(), preloader]);
    } else {
        args.extend(["--doorstop-enable".into(), "true".into(), "--doorstop-target".into(), preloader]);
    }
    let steam = crate::steam_local::detect_steam_path()
        .and_then(|p| first_file([p.join("steam.exe"), p.join("steam.sh")]))
        .or_else(|| on_path("steam"))
        .ok_or_else(|| crate::tr!("Steam introuvable", "Steam not found"))?;
    spawn_detached(&steam, &args)
}

/// `<library>/steamapps/compatdata/<appid>/pfx` when the game runs through Proton.
fn proton_prefix(game_dir: &Path, appid: &str) -> Option<PathBuf> {
    if !cfg!(target_os = "linux") {
        return None;
    }
    let steamapps = game_dir.parent()?.parent()?;
    let pfx = steamapps.join("compatdata").join(appid).join("pfx");
    pfx.join("user.reg").is_file().then_some(pfx)
}

/// "/home/u/x" → "Z:/home/u/x" (Wine maps Z: to /).
pub fn wine_path(p: &Path) -> String {
    format!("Z:{}", p.to_string_lossy())
}

/// Loads `dll` from the game folder before Wine's builtin (BepInEx's Doorstop proxy).
fn enable_wine_dll_override(prefix: &Path, dll: &str) -> Result<(), String> {
    let reg = prefix.join("user.reg");
    let raw = fs::read_to_string(&reg).map_err(|e| crate::tr!("Registre Proton illisible : {e}", "Can't read the Proton registry: {e}"))?;
    if let Some(updated) = with_dll_override(&raw, dll) {
        fs::write(&reg, updated).map_err(|e| crate::tr!("Registre Proton non modifiable : {e}", "Can't write the Proton registry: {e}"))?;
    }
    Ok(())
}

/// `user.reg` with `"<dll>"="native,builtin"` under DllOverrides; None when already set.
pub fn with_dll_override(raw: &str, dll: &str) -> Option<String> {
    let entry = format!("\"{dll}\"=\"native,builtin\"");
    let header = "[Software\\\\Wine\\\\DllOverrides]";
    let mut lines: Vec<String> = raw.lines().map(str::to_string).collect();
    let Some(start) = lines.iter().position(|l| l.starts_with(header)) else {
        let mut out = raw.trim_end().to_string();
        out.push_str(&format!("\n\n{header}\n{entry}\n"));
        return Some(out);
    };
    let end = lines[start + 1..].iter().position(|l| l.starts_with('[')).map_or(lines.len(), |i| start + 1 + i);
    let key = format!("\"{dll}\"=");
    match lines[start + 1..end].iter().position(|l| l.to_ascii_lowercase().starts_with(&key)) {
        Some(i) if lines[start + 1 + i] == entry => return None,
        Some(i) => lines[start + 1 + i] = entry,
        None => {
            // Values go after the header's #time line, before the blank separator.
            let mut at = end;
            while at > start + 1 && lines[at - 1].trim().is_empty() {
                at -= 1;
            }
            lines.insert(at, entry);
        }
    }
    let mut out = lines.join("\n");
    out.push('\n');
    Some(out)
}

/* -------------------------------------------------------------------------
   RetroArch (playlists)
   ------------------------------------------------------------------------- */

fn retroarch_dirs() -> Vec<PathBuf> {
    let mut c = Vec::new();
    if let Some(d) = env_dir("APPDATA") {
        c.push(d.join("RetroArch"));
    }
    c.extend(program_dir("retroarch"));
    c.push(PathBuf::from(r"C:\RetroArch-Win64"));
    c.push(PathBuf::from(r"C:\RetroArch"));
    if let Some(h) = home() {
        c.push(h.join(".config/retroarch"));
        c.push(h.join(".var/app/org.libretro.RetroArch/config/retroarch"));
        c.push(h.join("Library/Application Support/RetroArch"));
    }
    let mut seen = HashSet::new();
    c.into_iter()
        .filter(|d| d.join("playlists").is_dir())
        .filter(|d| seen.insert(d.to_string_lossy().to_ascii_lowercase()))
        .collect()
}

fn retroarch_exe(dirs: &[PathBuf]) -> Option<PathBuf> {
    dirs.iter()
        .find_map(|d| first_file([d.join("retroarch.exe")]))
        .or_else(|| program_dir("retroarch").into_iter().find_map(|d| first_file([d.join("retroarch.exe")])))
        .or_else(|| first_file([PathBuf::from("/Applications/RetroArch.app/Contents/MacOS/RetroArch")]))
        .or_else(|| on_path("retroarch"))
}

/// (label, rom, core) of every playlist entry; built-in history lists skipped.
pub fn parse_retroarch_playlist(raw: &str) -> Vec<(String, String, String)> {
    let Ok(json) = serde_json::from_str::<Value>(raw) else { return Vec::new() };
    let default_core = json.get("default_core_path").and_then(Value::as_str).unwrap_or_default();
    json.get("items")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|it| {
            let path = it.get("path").and_then(Value::as_str)?.to_string();
            let label = it.get("label").and_then(Value::as_str).filter(|l| !l.is_empty()).map(str::to_string)
                .unwrap_or_else(|| rom_title(Path::new(&path).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default().as_str()));
            let core = it
                .get("core_path")
                .and_then(Value::as_str)
                .filter(|c| !c.is_empty() && !c.eq_ignore_ascii_case("DETECT"))
                .unwrap_or(default_core)
                .to_string();
            Some((label, path, core))
        })
        .collect()
}

fn retroarch_entries() -> Vec<(String, String, String, String)> {
    let mut out = Vec::new();
    for dir in retroarch_dirs() {
        let Ok(entries) = fs::read_dir(dir.join("playlists")) else { continue };
        for e in entries.flatten() {
            let p = e.path();
            let file = e.file_name().to_string_lossy().to_string();
            if !file.ends_with(".lpl") || file.starts_with("content_") || file.starts_with("builtin") {
                continue;
            }
            let system = file.trim_end_matches(".lpl").to_string();
            let Ok(raw) = fs::read_to_string(&p) else { continue };
            for (label, rom, core) in parse_retroarch_playlist(&raw) {
                // Archive members ("game.zip#game.sfc") point at the archive.
                let file_part = rom.split('#').next().unwrap_or(&rom).to_string();
                if Path::new(&file_part).is_file() {
                    out.push((system.clone(), label, rom, core));
                }
            }
        }
    }
    out
}

fn scan_retroarch() -> Vec<Game> {
    let dirs = retroarch_dirs();
    let Some(exe) = retroarch_exe(&dirs) else { return Vec::new() };
    let mut seen = HashSet::new();
    retroarch_entries()
        .into_iter()
        .filter(|(_, _, rom, _)| seen.insert(rom.to_ascii_lowercase()))
        .map(|(system, label, rom, _)| {
            let rom_file = PathBuf::from(rom.split('#').next().unwrap_or(&rom));
            let mut g = rom_game(SOURCE_RETROARCH, "ra", &format!("RetroArch · {system}"), label, &rom_file, &exe);
            g.tag = format!("RetroArch · {system}\u{1f}{rom}");
            g
        })
        .collect()
}

fn retroarch_args(rom: String) -> Vec<String> {
    let core = retroarch_entries()
        .into_iter()
        .find(|(_, _, r, _)| *r == rom)
        .map(|(_, _, _, core)| core)
        .filter(|c| !c.is_empty());
    match core {
        Some(core) => vec!["-L".into(), core, rom],
        // No core in the playlist: RetroArch opens and asks for one.
        None => vec![rom],
    }
}

/* -------------------------------------------------------------------------
   Dolphin (GameCube / Wii)
   ------------------------------------------------------------------------- */

fn dolphin_exe() -> Option<PathBuf> {
    let mut c: Vec<PathBuf> = program_dir("dolphin").into_iter().map(|d| d.join("Dolphin.exe")).collect();
    c.push(PathBuf::from(r"C:\Program Files\Dolphin\Dolphin.exe"));
    c.push(PathBuf::from("/Applications/Dolphin.app/Contents/MacOS/Dolphin"));
    first_file(c).or_else(|| on_path("dolphin-emu"))
}

fn dolphin_ini() -> Option<PathBuf> {
    let mut c: Vec<PathBuf> = documents_dirs().into_iter().map(|d| d.join("Dolphin Emulator/Config/Dolphin.ini")).collect();
    if let Some(d) = env_dir("APPDATA") {
        c.push(d.join("Dolphin Emulator/Config/Dolphin.ini"));
    }
    if let Some(exe) = dolphin_exe() {
        if let Some(dir) = exe.parent() {
            c.push(dir.join("User/Config/Dolphin.ini"));
        }
    }
    if let Some(h) = home() {
        c.push(h.join(".config/dolphin-emu/Dolphin.ini"));
        c.push(h.join(".var/app/org.DolphinEmu.dolphin-emu/config/dolphin-emu/Dolphin.ini"));
        c.push(h.join("Library/Application Support/Dolphin/Config/Dolphin.ini"));
    }
    first_file(c)
}

fn scan_dolphin() -> Vec<Game> {
    let (Some(exe), Some(ini)) = (dolphin_exe(), dolphin_ini()) else { return Vec::new() };
    let raw = fs::read_to_string(ini).unwrap_or_default();
    let general = ini_section_values(&raw, "General", "");
    let recursive = general
        .iter()
        .any(|(k, v)| k.eq_ignore_ascii_case("RecursiveISOPaths") && v.eq_ignore_ascii_case("true"));
    let dirs: Vec<(PathBuf, bool)> = general
        .iter()
        .filter(|(k, _)| k.to_ascii_lowercase().starts_with("isopath") && k.len() > 7 && k[7..].chars().all(|c| c.is_ascii_digit()))
        .map(|(_, v)| (PathBuf::from(v), recursive))
        .collect();
    scan_roms(&dirs, &["iso", "rvz", "gcm", "gcz", "wbfs", "wia", "ciso", "wad"])
        .into_iter()
        .map(|rom| {
            let title = rom_title(&rom.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default());
            rom_game(SOURCE_DOLPHIN, "dol", "Dolphin", title, &rom, &exe)
        })
        .collect()
}

/* -------------------------------------------------------------------------
   PCSX2 (PlayStation 2)
   ------------------------------------------------------------------------- */

fn pcsx2_exe() -> Option<PathBuf> {
    let mut c: Vec<PathBuf> = program_dir("pcsx2").into_iter().map(|d| d.join("pcsx2-qt.exe")).collect();
    c.push(PathBuf::from(r"C:\Program Files\PCSX2\pcsx2-qt.exe"));
    c.push(PathBuf::from("/Applications/PCSX2.app/Contents/MacOS/PCSX2"));
    first_file(c).or_else(|| on_path("pcsx2-qt"))
}

fn pcsx2_ini() -> Option<PathBuf> {
    let mut c: Vec<PathBuf> = documents_dirs().into_iter().map(|d| d.join("PCSX2/inis/PCSX2.ini")).collect();
    if let Some(dir) = pcsx2_exe().as_deref().and_then(Path::parent) {
        c.push(dir.join("inis/PCSX2.ini"));
    }
    if let Some(h) = home() {
        c.push(h.join(".config/PCSX2/inis/PCSX2.ini"));
        c.push(h.join(".var/app/net.pcsx2.PCSX2/config/PCSX2/inis/PCSX2.ini"));
        c.push(h.join("Library/Application Support/PCSX2/inis/PCSX2.ini"));
    }
    first_file(c)
}

fn scan_pcsx2() -> Vec<Game> {
    let (Some(exe), Some(ini)) = (pcsx2_exe(), pcsx2_ini()) else { return Vec::new() };
    let raw = fs::read_to_string(ini).unwrap_or_default();
    let dirs: Vec<(PathBuf, bool)> = ini_section_values(&raw, "GameList", "")
        .into_iter()
        .filter_map(|(k, v)| match k.to_ascii_lowercase().as_str() {
            "recursivepaths" => Some((PathBuf::from(v), true)),
            "paths" => Some((PathBuf::from(v), false)),
            _ => None,
        })
        .collect();
    scan_roms(&dirs, &["iso", "chd", "cso", "zso", "cue", "gz", "elf"])
        .into_iter()
        .map(|rom| {
            let title = rom_title(&rom.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default());
            rom_game(SOURCE_PCSX2, "ps2", "PCSX2", title, &rom, &exe)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Real scan on this PC: `cargo test -- --ignored extra_plugins_scan --nocapture`
    #[test]
    #[ignore]
    fn extra_plugins_scan() {
        for id in [PLUGIN_MC_CLIENTS, PLUGIN_ATLAUNCHER, PLUGIN_GDLAUNCHER, PLUGIN_THUNDERSTORE, PLUGIN_RETROARCH, PLUGIN_DOLPHIN, PLUGIN_PCSX2] {
            for g in scan_extra(id).unwrap_or_default() {
                println!("{id}: {} | {} | {:?} | {:?}", g.name, g.tag, g.exe_path, g.install_dir);
            }
        }
    }

    #[test]
    fn rom_titles_drop_region_tags() {
        assert_eq!(rom_title("Super Mario Sunshine (USA) [!]"), "Super Mario Sunshine");
        assert_eq!(rom_title("Kingdom_Hearts_II (Europe) (En,Fr)"), "Kingdom Hearts II");
        assert_eq!(rom_title("(prototype)"), "(prototype)");
    }

    #[test]
    fn retroarch_playlist_uses_default_core() {
        let raw = r#"{"default_core_path":"C:/ra/cores/snes.dll","items":[
            {"path":"C:/roms/mario.sfc","label":"Super Mario World","core_path":"DETECT"},
            {"path":"C:/roms/zelda.sfc","label":"","core_path":"C:/ra/cores/bsnes.dll"}]}"#;
        let items = parse_retroarch_playlist(raw);
        assert_eq!(items[0], ("Super Mario World".into(), "C:/roms/mario.sfc".into(), "C:/ra/cores/snes.dll".into()));
        assert_eq!(items[1].0, "zelda");
        assert_eq!(items[1].2, "C:/ra/cores/bsnes.dll");
    }

    #[test]
    fn ini_values_keep_repeated_keys() {
        let raw = "[GameList]\nRecursivePaths = D:/PS2\nRecursivePaths = E:/More\nPaths = F:/x\n[Other]\nPaths = nope\n";
        let v = ini_section_values(raw, "GameList", "");
        assert_eq!(v.len(), 3);
        assert_eq!(v[1].1, "E:/More");
    }

    #[test]
    fn gale_games_map_slug_and_r2_dir_to_appid() {
        let raw = r#"{"games":[{"slug":"h3vr","r2DirName":"H3VR","platforms":{"steam":{"id":450540}}},
            {"slug":"no-steam","r2DirName":"X","platforms":{"steam":null}}]}"#;
        let m = parse_thunderstore_games(raw);
        assert_eq!(m, vec![("h3vr".into(), "450540".into()), ("h3vr".into(), "450540".into())]);
    }

    #[test]
    fn wine_override_is_added_once() {
        let raw = "WINE REGISTRY Version 2\n\n[Software\\\\Wine\\\\DllOverrides] 1700000000\n#time=1\n\"d3d11\"=\"native\"\n\n[Software\\\\Other]\n";
        let once = with_dll_override(raw, "winhttp").unwrap();
        assert!(once.contains("\"d3d11\"=\"native\"\n\"winhttp\"=\"native,builtin\"\n\n[Software\\\\Other]"));
        assert_eq!(with_dll_override(&once, "winhttp"), None);
        let fresh = with_dll_override("WINE REGISTRY Version 2\n", "winhttp").unwrap();
        assert!(fresh.ends_with("[Software\\\\Wine\\\\DllOverrides]\n\"winhttp\"=\"native,builtin\"\n"));
        assert_eq!(wine_path(Path::new("/home/u/p.dll")), "Z:/home/u/p.dll");
    }

    #[test]
    fn thunderstore_folders_match_steam_titles() {
        let game = |name: &str| Game {
            id: name.into(),
            appid: Some("1".into()),
            name: name.into(),
            source: "steam".into(),
            size_on_disk: 0,
            last_played: 0,
            playtime_minutes: 0,
            playtime_2weeks_minutes: 0,
            exe_path: None,
            install_dir: None,
            hero_url: String::new(),
            logo_url: String::new(),
            cover_url: String::new(),
            icon_url: String::new(),
            is_favorite: false,
            tag: String::new(),
        };
        let steam = vec![game("R.E.P.O."), game("Risk of Rain 2"), game("Lethal Company")];
        assert_eq!(match_steam_game("REPO", &steam).map(|g| g.name.as_str()), Some("R.E.P.O."));
        assert_eq!(match_steam_game("RiskOfRain2", &steam).map(|g| g.name.as_str()), Some("Risk of Rain 2"));
        assert!(match_steam_game("Valheim", &steam).is_none());
    }
}

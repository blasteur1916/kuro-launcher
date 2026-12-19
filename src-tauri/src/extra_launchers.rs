//! More PC launchers: Amazon Games, itch.io, Humble App, Wargaming Game
//! Center, Plarium Play, Legacy Games and Battlestate Games (Tarkov).
//! Read from what each one leaves on disk or in Windows' installed programs.

use std::path::{Path, PathBuf};

use crate::models::Game;

/// (source, id prefix, label) of each launcher handled here.
pub const SOURCES: &[(&str, &str, &str)] = &[
    ("amazon", "amazon_", "Amazon Games"),
    ("itch", "itch_", "itch.io"),
    ("humble", "humble_", "Humble App"),
    ("wargaming", "wargaming_", "Wargaming"),
    ("plarium", "plarium_", "Plarium Play"),
    ("legacygames", "legacygames_", "Legacy Games"),
    ("battlestate", "battlestate_", "Battlestate Games"),
];

pub fn is_source(source: &str) -> bool {
    SOURCES.iter().any(|(s, _, _)| *s == source)
}

pub fn is_id(id: &str) -> bool {
    SOURCES.iter().any(|(_, p, _)| id.starts_with(p))
}

fn slug(s: &str) -> String {
    s.chars()
        .map(|c| if c.is_ascii_alphanumeric() { c.to_ascii_lowercase() } else { '_' })
        .collect::<String>()
        .split('_')
        .filter(|p| !p.is_empty())
        .collect::<Vec<_>>()
        .join("_")
}

fn game(source: &str, id: String, name: &str, dir: Option<&Path>, exe: Option<&Path>, tag: &str) -> Game {
    Game {
        id,
        appid: None,
        name: name.to_string(),
        source: source.to_string(),
        size_on_disk: 0,
        last_played: 0,
        playtime_minutes: 0,
        playtime_2weeks_minutes: 0,
        install_dir: dir.map(|d| d.to_string_lossy().to_string()),
        exe_path: exe.map(|e| e.to_string_lossy().to_string()),
        hero_url: String::new(),
        logo_url: String::new(),
        cover_url: String::new(),
        icon_url: String::new(),
        is_favorite: false,
        tag: tag.to_string(),
    }
}

/// Amazon's uninstall command names the product: `... -p <id>`.
pub fn amazon_product_id(uninstall: &str) -> Option<String> {
    if !uninstall.to_ascii_lowercase().contains("amazon game remover") {
        return None;
    }
    let mut parts = uninstall.split_whitespace();
    while let Some(p) = parts.next() {
        if p == "-p" {
            return parts.next().map(|id| id.trim_matches('"').to_string()).filter(|id| !id.is_empty());
        }
    }
    None
}

/// Humble App's `config.json`: installed games of the collection (name, exe).
pub fn parse_humble(json: &str) -> Vec<(String, PathBuf)> {
    let Ok(v) = serde_json::from_str::<serde_json::Value>(json) else { return Vec::new() };
    let list = v.get("game-collection-4").and_then(|l| l.as_array()).cloned().unwrap_or_default();
    list.iter()
        .filter(|g| matches!(g.get("status").and_then(|s| s.as_str()), Some("downloaded") | Some("installed")))
        .filter_map(|g| {
            let name = g.get("gameName")?.as_str()?.to_string();
            let dir = g.get("filePath")?.as_str()?;
            let exe = g.get("executablePath")?.as_str()?;
            Some((name, Path::new(dir).join(exe)))
        })
        .collect()
}

/// itch.io receipt (`.itch/receipt.json.gz`): the game's title.
pub fn itch_title(receipt_json: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(receipt_json).ok()?;
    v.get("game")?.get("title")?.as_str().map(str::to_string)
}

/// The game's own executable in a folder: the biggest .exe that isn't an
/// installer, crash reporter or helper.
fn main_exe(dir: &Path) -> Option<PathBuf> {
    const SKIP: &[&str] = &["unins", "uninstall", "setup", "crash", "redist", "vc_redist", "dxsetup", "unitycrashhandler", "launcherhelper"];
    std::fs::read_dir(dir)
        .ok()?
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")))
        .filter(|p| {
            let n = p.file_name().map(|n| n.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
            !SKIP.iter().any(|s| n.contains(s))
        })
        .max_by_key(|p| std::fs::metadata(p).map(|m| m.len()).unwrap_or(0))
}

#[cfg(target_os = "windows")]
struct Installed {
    name: String,
    publisher: String,
    location: Option<PathBuf>,
    icon_exe: Option<PathBuf>,
    uninstall: String,
}

/// Windows' installed programs (per user and machine, 64 and 32 bit).
#[cfg(target_os = "windows")]
fn installed_programs() -> Vec<Installed> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;
    let mut out = Vec::new();
    for hive in [HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE] {
        for base in [
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
            r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        ] {
            let Ok(root) = RegKey::predef(hive).open_subkey(base) else { continue };
            for key in root.enum_keys().flatten() {
                let Ok(sub) = root.open_subkey(&key) else { continue };
                let get = |k: &str| sub.get_value::<String, _>(k).unwrap_or_default();
                let name = get("DisplayName").trim().to_string();
                if name.is_empty() {
                    continue;
                }
                let clean = |s: String| {
                    let s = s.split(',').next().unwrap_or_default().trim().trim_matches('"').to_string();
                    (!s.is_empty()).then(|| PathBuf::from(s))
                };
                out.push(Installed {
                    name,
                    publisher: get("Publisher"),
                    location: clean(get("InstallLocation")).filter(|p| p.is_dir()),
                    icon_exe: clean(get("DisplayIcon")).filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("exe")) && p.is_file()),
                    uninstall: get("UninstallString"),
                });
            }
        }
    }
    out
}

#[cfg(target_os = "windows")]
pub fn scan() -> Vec<Game> {
    let mut games = Vec::new();
    let programs = installed_programs();
    for p in &programs {
        let publisher = p.publisher.to_ascii_lowercase();
        let dir = p.location.clone().or_else(|| p.icon_exe.as_ref().and_then(|e| e.parent().map(Path::to_path_buf)));
        if let Some(product) = amazon_product_id(&p.uninstall) {
            games.push(game("amazon", format!("amazon_{product}"), &p.name, dir.as_deref(), None, "Amazon Games"));
            continue;
        }
        let (source, tag) = if publisher.contains("wargaming") && !p.name.to_ascii_lowercase().contains("game center") {
            ("wargaming", "Wargaming")
        } else if publisher.contains("plarium") && !p.name.to_ascii_lowercase().contains("plarium play") {
            ("plarium", "Plarium Play")
        } else if publisher.contains("legacy games") {
            ("legacygames", "Legacy Games")
        } else if publisher.contains("battlestate") {
            ("battlestate", "Battlestate Games")
        } else {
            continue;
        };
        let exe = p.icon_exe.clone().or_else(|| dir.as_deref().and_then(main_exe));
        if exe.is_none() {
            continue;
        }
        games.push(game(source, format!("{source}_{}", slug(&p.name)), &p.name, dir.as_deref(), exe.as_deref(), tag));
    }

    // Humble App: its own list of installed games.
    if let Ok(appdata) = std::env::var("APPDATA") {
        let config = Path::new(&appdata).join("Humble App").join("config.json");
        if let Ok(json) = std::fs::read_to_string(config) {
            for (name, exe) in parse_humble(&json) {
                if exe.is_file() {
                    games.push(game("humble", format!("humble_{}", slug(&name)), &name, exe.parent(), Some(&exe), "Humble App"));
                }
            }
        }
        // itch.io: one folder per game, with the title in its receipt.
        if let Ok(entries) = std::fs::read_dir(Path::new(&appdata).join("itch").join("apps")) {
            for dir in entries.flatten().map(|e| e.path()).filter(|p| p.is_dir()) {
                let title = read_gz(&dir.join(".itch").join("receipt.json.gz"))
                    .and_then(|j| itch_title(&j))
                    .unwrap_or_else(|| dir.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default());
                if let Some(exe) = main_exe(&dir) {
                    games.push(game("itch", format!("itch_{}", slug(&title)), &title, Some(&dir), Some(&exe), "itch.io"));
                }
            }
        }
    }
    games
}

#[cfg(not(target_os = "windows"))]
pub fn scan() -> Vec<Game> {
    Vec::new()
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn read_gz(path: &Path) -> Option<String> {
    use std::io::Read;
    let file = std::fs::File::open(path).ok()?;
    let mut out = String::new();
    flate2::read::GzDecoder::new(file).read_to_string(&mut out).ok()?;
    Some(out)
}

/// Starts a game of these launchers: Amazon through its app (sign-in, DRM),
/// the others from their executable.
pub fn launch(id: &str, exe_path: Option<&str>) -> Result<(), String> {
    if let Some(product) = id.strip_prefix("amazon_") {
        return crate::platform::open_uri(&format!("amazon-games://play/{product}"));
    }
    let exe = exe_path
        .filter(|p| Path::new(p).is_file())
        .ok_or_else(|| crate::tr!("Exécutable du jeu introuvable", "Game executable not found"))?;
    let mut cmd = std::process::Command::new(exe);
    if let Some(dir) = Path::new(exe).parent() {
        cmd.current_dir(dir);
    }
    cmd.spawn()
        .map(|_| ())
        .map_err(|e| crate::tr!("Impossible de lancer {exe}: {e}", "Couldn't start {exe}: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn launcher_records_are_read() {
        assert_eq!(
            amazon_product_id(r#""C:\Program Files\Amazon Games\App\Amazon Game Remover.exe" -m Game -p amzn1.adg.product.abc-123"#),
            Some("amzn1.adg.product.abc-123".to_string())
        );
        assert_eq!(amazon_product_id(r#"C:\Some\uninstall.exe -p x"#), None);
        let humble = r#"{"game-collection-4":[
            {"gameName":"Into the Breach","status":"downloaded","filePath":"C:\\Humble\\Into the Breach","executablePath":"Breach.exe"},
            {"gameName":"Not here","status":"available","filePath":"","executablePath":""}]}"#;
        let found = parse_humble(humble);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].0, "Into the Breach");
        assert!(found[0].1.ends_with("Breach.exe"));
        assert_eq!(itch_title(r#"{"game":{"id":1,"title":"Celeste Classic"}}"#), Some("Celeste Classic".to_string()));
        assert_eq!(slug("World of Tanks EU"), "world_of_tanks_eu");
        assert!(is_id("plarium_raid") && is_source("battlestate") && !is_source("steam"));
    }
}

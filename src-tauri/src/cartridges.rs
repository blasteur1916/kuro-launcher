//! Linux games from Cartridges (page.kramo.Cartridges): one JSON file per game
//! in `<data>/cartridges/games`, covers in `<data>/cartridges/covers`.
//!
//! Games Cartridges itself imported from Steam or Heroic are skipped: Kuro
//! reads those launchers directly, so they would show up twice.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::Value;

use crate::models::Game;

pub const ID_PREFIX: &str = "cartridges_";

/// Cartridges sources Kuro already scans on its own.
const DUPLICATE_SOURCES: &[&str] = &["steam", "heroic", "legendary"];

pub fn data_dirs() -> Vec<PathBuf> {
    let Some(home) = crate::platform::home_dir() else {
        return Vec::new();
    };
    let data = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".local/share"));
    vec![
        data.join("cartridges"),
        home.join(".var/app/page.kramo.Cartridges/data/cartridges"),
    ]
}

fn find_cover(covers: &Path, game_id: &str) -> String {
    ["tiff", "jpg", "jpeg", "png", "webp", "gif"]
        .iter()
        .map(|ext| covers.join(format!("{game_id}.{ext}")))
        .find(|p| p.is_file())
        .map(|p| p.to_string_lossy().to_string())
        .unwrap_or_default()
}

fn is_duplicate_source(source: &str) -> bool {
    DUPLICATE_SOURCES.iter().any(|s| source == *s || source.starts_with(&format!("{s}_")))
}

/// One game file; None for hidden, removed or blacklisted games and duplicates.
pub fn parse_game(raw: &str, covers: &Path) -> Option<Game> {
    let v: Value = serde_json::from_str(raw).ok()?;
    let flag = |k: &str| v.get(k).and_then(Value::as_bool).unwrap_or(false);
    if flag("hidden") || flag("removed") || flag("blacklisted") {
        return None;
    }
    let game_id = v.get("game_id")?.as_str()?.trim();
    let name = v.get("name")?.as_str()?.trim();
    let source = v.get("source").and_then(Value::as_str).unwrap_or("imported");
    if game_id.is_empty() || name.is_empty() || is_duplicate_source(source) || executable(&v).is_none() {
        return None;
    }
    let cover = find_cover(covers, game_id);
    Some(Game {
        id: format!("{ID_PREFIX}{game_id}"),
        appid: Some(game_id.to_string()),
        name: name.to_string(),
        source: "cartridges".to_string(),
        size_on_disk: 0,
        last_played: v.get("last_played").and_then(Value::as_u64).unwrap_or(0),
        playtime_minutes: 0,
        playtime_2weeks_minutes: 0,
        exe_path: None,
        install_dir: None,
        hero_url: String::new(),
        logo_url: String::new(),
        cover_url: cover.clone(),
        icon_url: cover,
        is_favorite: false,
        tag: "Cartridges".to_string(),
    })
}

pub fn scan_games() -> Vec<Game> {
    let mut out: Vec<Game> = Vec::new();
    for dir in data_dirs() {
        let Ok(entries) = fs::read_dir(dir.join("games")) else {
            continue;
        };
        let covers = dir.join("covers");
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            let Some(game) = fs::read_to_string(&path).ok().and_then(|raw| parse_game(&raw, &covers)) else {
                continue;
            };
            if !out.iter().any(|g| g.id == game.id) {
                out.push(game);
            }
        }
    }
    out
}

/// The command Cartridges runs: a shell string (current format) or an argv list (old one).
enum Executable {
    Shell(String),
    Argv(Vec<String>),
}

fn executable(v: &Value) -> Option<Executable> {
    match v.get("executable")? {
        Value::String(s) if !s.trim().is_empty() => Some(Executable::Shell(s.clone())),
        Value::Array(a) => {
            let argv: Vec<String> = a.iter().filter_map(|x| x.as_str().map(str::to_string)).collect();
            (!argv.is_empty()).then_some(Executable::Argv(argv))
        }
        _ => None,
    }
}

/// Runs the game's command the way Cartridges does; the file is re-read so edits apply.
pub fn launch(game_id: &str) -> Result<(), String> {
    let not_found = || crate::tr!("Jeu Cartridges introuvable: {game_id}", "Cartridges game not found: {game_id}");
    if game_id.is_empty() || game_id.contains(['/', '\\']) || game_id.contains("..") {
        return Err(not_found());
    }
    let v: Value = data_dirs()
        .into_iter()
        .find_map(|dir| fs::read_to_string(dir.join("games").join(format!("{game_id}.json"))).ok())
        .and_then(|raw| serde_json::from_str(&raw).ok())
        .ok_or_else(not_found)?;
    let mut cmd = match executable(&v).ok_or_else(not_found)? {
        Executable::Shell(s) => {
            let mut c = Command::new("sh");
            c.arg("-c").arg(s);
            c
        }
        Executable::Argv(argv) => {
            let mut c = Command::new(&argv[0]);
            c.args(&argv[1..]);
            c
        }
    };
    cmd.spawn()
        .map_err(|e| crate::tr!("Impossible de lancer le jeu Cartridges: {e}", "Couldn't start the Cartridges game: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_game_files() {
        let covers = Path::new("/nonexistent");
        let g = parse_game(
            r#"{"game_id":"lutris_celeste","name":"Celeste","source":"lutris","executable":"xdg-open lutris:rungameid/3",
                "last_played":1700000000,"hidden":false,"removed":false,"blacklisted":false}"#,
            covers,
        )
        .unwrap();
        assert_eq!(g.id, "cartridges_lutris_celeste");
        assert_eq!(g.source, "cartridges");
        assert_eq!(g.last_played, 1700000000);

        // Hidden, Steam duplicates and games without a command are left out.
        assert!(parse_game(r#"{"game_id":"a","name":"A","executable":"x","hidden":true}"#, covers).is_none());
        assert!(parse_game(r#"{"game_id":"steam_1","name":"B","source":"steam","executable":"x"}"#, covers).is_none());
        assert!(parse_game(r#"{"game_id":"heroic_epic_x","name":"C","source":"heroic_epic","executable":"x"}"#, covers).is_none());
        assert!(parse_game(r#"{"game_id":"imported_1","name":"D","executable":""}"#, covers).is_none());
        // Old format: argv list.
        assert!(parse_game(r#"{"game_id":"imported_2","name":"E","executable":["/usr/bin/e"]}"#, covers).is_some());
    }
}

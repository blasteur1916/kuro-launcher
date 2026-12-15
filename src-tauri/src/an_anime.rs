//! Linux launchers from the an-anime-team (An Anime Game Launcher, The Honkers
//! Railway Launcher, Sleepy Launcher, Honkers Launcher, Wavey Launcher). Each
//! keeps a `config.json` whose `game.path` points at the Windows game folder;
//! games are started through the launcher (`--run-game`) so Wine, DXVK and the
//! patches it manages are applied.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::Value;

pub struct Launcher {
    /// Game slug the Kuro id is built from (`hoyo_<slug>` / `kurogames_<slug>`).
    pub slug: &'static str,
    /// Data folder name under `~/.local/share`.
    pub folder: &'static str,
    pub binaries: &'static [&'static str],
    pub flatpak: &'static str,
}

pub const LAUNCHERS: &[Launcher] = &[
    Launcher {
        slug: "genshin",
        folder: "anime-game-launcher",
        binaries: &["anime-game-launcher", "an-anime-game-launcher"],
        flatpak: "moe.launcher.an-anime-game-launcher",
    },
    Launcher {
        slug: "starrail",
        folder: "honkers-railway-launcher",
        binaries: &["honkers-railway-launcher", "the-honkers-railway-launcher"],
        flatpak: "moe.launcher.the-honkers-railway-launcher",
    },
    Launcher {
        slug: "zzz",
        folder: "sleepy-launcher",
        binaries: &["sleepy-launcher"],
        flatpak: "moe.launcher.sleepy-launcher",
    },
    Launcher {
        slug: "honkai3",
        folder: "honkers-launcher",
        binaries: &["honkers-launcher"],
        flatpak: "moe.launcher.honkers-launcher",
    },
    Launcher {
        slug: "wuwa",
        folder: "wavey-launcher",
        binaries: &["wavey-launcher"],
        flatpak: "moe.launcher.wavey-launcher",
    },
];

/// Game folders named in a launcher config: `game.path` is a string or a
/// per-edition object (`{"global": "...", "china": "..."}`).
pub fn config_game_dirs(raw: &str) -> Vec<String> {
    let Ok(v) = serde_json::from_str::<Value>(raw) else {
        return Vec::new();
    };
    match v.pointer("/game/path") {
        Some(Value::String(s)) => vec![s.clone()],
        Some(Value::Object(m)) => m.values().filter_map(Value::as_str).map(str::to_string).collect(),
        _ => Vec::new(),
    }
    .into_iter()
    .filter(|s| !s.trim().is_empty())
    .collect()
}

/// (config file, installed as Flatpak) for every place this launcher may keep its data.
fn configs(l: &Launcher) -> Vec<(PathBuf, bool)> {
    let Some(home) = crate::platform::home_dir() else {
        return Vec::new();
    };
    let data = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".local/share"));
    vec![
        (data.join(l.folder).join("config.json"), false),
        (home.join(".var/app").join(l.flatpak).join("data").join(l.folder).join("config.json"), true),
    ]
}

/// Every launcher config, for the library watcher.
pub fn config_paths() -> Vec<PathBuf> {
    LAUNCHERS.iter().flat_map(configs).map(|(cfg, _)| cfg).collect()
}

/// The first game folder this launcher manages that holds one of `exes`.
pub fn find_install(l: &Launcher, exes: &[&str]) -> Option<(PathBuf, PathBuf)> {
    configs(l).into_iter().find_map(|(cfg, _)| {
        let raw = fs::read_to_string(cfg).ok()?;
        config_game_dirs(&raw).into_iter().find_map(|dir| {
            let dir = PathBuf::from(dir);
            find_exe(&dir, exes).map(|exe| (dir, exe))
        })
    })
}

/// `exes` in the folder itself or one level down (Kuro launchers nest the game).
pub fn find_exe(dir: &Path, exes: &[&str]) -> Option<PathBuf> {
    let direct = exes.iter().map(|e| dir.join(e)).find(|p| p.is_file());
    direct.or_else(|| {
        fs::read_dir(dir)
            .ok()?
            .flatten()
            .map(|e| e.path())
            .filter(|p| p.is_dir())
            .find_map(|sub| exes.iter().map(|e| sub.join(e)).find(|p| p.is_file()))
    })
}

pub fn launcher_for(slug: &str) -> Option<&'static Launcher> {
    LAUNCHERS.iter().find(|l| l.slug == slug)
}

/// Starts the game through its launcher: the native binary when installed,
/// otherwise the Flatpak whose data folder exists.
pub fn launch(slug: &str) -> Result<(), String> {
    let l = launcher_for(slug).ok_or_else(|| crate::tr!("Lanceur introuvable: {slug}", "Launcher not found: {slug}"))?;
    let flatpak_installed = configs(l).iter().any(|(cfg, flatpak)| *flatpak && cfg.is_file());
    let mut cmd = if let Some(bin) = l.binaries.iter().find_map(|b| crate::platform::which(b)) {
        Command::new(bin)
    } else if flatpak_installed && crate::platform::which("flatpak").is_some() {
        let mut c = Command::new("flatpak");
        c.args(["run", l.flatpak]);
        c
    } else {
        return Err(crate::tr!("Lanceur {} introuvable", "Launcher {} not found", l.folder));
    };
    cmd.arg("--run-game");
    cmd.spawn()
        .map_err(|e| crate::tr!("Impossible de lancer {}: {e}", "Couldn't start {}: {e}", l.folder))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_game_paths() {
        assert_eq!(
            config_game_dirs(r#"{"game":{"path":{"global":"/g/Genshin Impact","china":"/g/YuanShen"}}}"#).len(),
            2
        );
        assert_eq!(config_game_dirs(r#"{"game":{"path":"/g/HI3"}}"#), vec!["/g/HI3".to_string()]);
        assert!(config_game_dirs(r#"{"game":{"path":""}}"#).is_empty());
        assert!(config_game_dirs("nope").is_empty());
    }
}

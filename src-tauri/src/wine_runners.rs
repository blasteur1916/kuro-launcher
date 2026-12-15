//! Linux: what runs a Windows `.exe` the user added as a custom game.
//!
//! Runner ids:
//! - "" (auto): umu-run if installed, else wine (the previous behaviour)
//! - "umu": umu-run with its default Proton
//! - "wine": the system wine
//! - "proton:<dir>": a specific Proton build (Steam's own or one in
//!   compatibilitytools.d such as GE-Proton), with its own prefix per game.
//!
//! Only runners found by `list_runners` are ever executed, so a stored or
//! requested id can't point at an arbitrary program.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Debug, Clone, Serialize)]
pub struct WineRunner {
    pub id: String,
    pub name: String,
    /// "umu", "wine" or "proton".
    pub kind: String,
    pub path: Option<String>,
}

fn on_path(bin: &str) -> Option<PathBuf> {
    std::env::var_os("PATH")?
        .to_string_lossy()
        .split(':')
        .map(|d| Path::new(d).join(bin))
        .find(|p| p.is_file())
}

fn steam_roots() -> Vec<PathBuf> {
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return Vec::new();
    };
    let mut roots: Vec<PathBuf> = [
        home.join(".steam/root"),
        home.join(".steam/steam"),
        home.join(".local/share/Steam"),
        home.join(".var/app/com.valvesoftware.Steam/data/Steam"),
    ]
    .into_iter()
    .filter(|p| p.is_dir())
    .collect();
    if let Some(p) = crate::steam_local::detect_steam_path() {
        roots.push(p);
    }
    let mut seen = std::collections::HashSet::new();
    roots.retain(|p| seen.insert(std::fs::canonicalize(p).unwrap_or_else(|_| p.clone())));
    roots
}

fn proton_dirs() -> Vec<PathBuf> {
    let mut parents: Vec<PathBuf> = vec![PathBuf::from("/usr/share/steam/compatibilitytools.d")];
    for root in steam_roots() {
        parents.push(root.join("compatibilitytools.d"));
        for lib in crate::steam_local::get_library_folders(&root) {
            parents.push(lib.join("steamapps/common"));
        }
    }
    let mut out = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for parent in parents {
        let Ok(entries) = std::fs::read_dir(&parent) else { continue };
        for e in entries.flatten() {
            let dir = e.path();
            if !dir.join("proton").is_file() {
                continue;
            }
            let Ok(real) = std::fs::canonicalize(&dir) else { continue };
            if seen.insert(real.clone()) {
                out.push(real);
            }
        }
    }
    out
}

pub fn list_runners() -> Vec<WineRunner> {
    if !cfg!(target_os = "linux") {
        return Vec::new();
    }
    let mut out = Vec::new();
    if let Some(p) = on_path("umu-run") {
        out.push(WineRunner { id: "umu".into(), name: "umu-run (default Proton)".into(), kind: "umu".into(), path: Some(p.to_string_lossy().into()) });
    }
    if let Some(p) = on_path("wine") {
        out.push(WineRunner { id: "wine".into(), name: "Wine (system)".into(), kind: "wine".into(), path: Some(p.to_string_lossy().into()) });
    }
    let mut protons: Vec<WineRunner> = proton_dirs()
        .into_iter()
        .map(|dir| WineRunner {
            id: format!("proton:{}", dir.to_string_lossy()),
            name: dir.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
            kind: "proton".into(),
            path: Some(dir.to_string_lossy().into()),
        })
        .collect();
    protons.sort_by(|a, b| b.name.to_lowercase().cmp(&a.name.to_lowercase()));
    out.extend(protons);
    out
}

/// "" (auto) or a runner that exists right now.
pub fn is_valid_runner(id: &str) -> bool {
    id.is_empty() || list_runners().iter().any(|r| r.id == id)
}

/// Command that starts `exe` with the chosen runner. `prefix` is where a
/// specific Proton keeps this game's Wine prefix.
pub fn command_for(runner: &str, exe: &Path, prefix: &Path) -> Command {
    let runners = list_runners();
    let found = runners.iter().find(|r| r.id == runner);
    let umu = on_path("umu-run");

    match found.map(|r| r.kind.as_str()) {
        Some("wine") => {
            let mut c = Command::new("wine");
            c.arg(exe);
            c
        }
        Some("proton") => {
            let dir = PathBuf::from(found.and_then(|r| r.path.clone()).unwrap_or_default());
            let _ = std::fs::create_dir_all(prefix);
            if let Some(umu) = umu {
                let mut c = Command::new(umu);
                c.env("PROTONPATH", &dir)
                    .env("WINEPREFIX", prefix.join("pfx"))
                    .env("GAMEID", "0")
                    .arg(exe);
                c
            } else {
                let mut c = Command::new(dir.join("proton"));
                c.env("STEAM_COMPAT_DATA_PATH", prefix);
                if let Some(root) = steam_roots().into_iter().next() {
                    c.env("STEAM_COMPAT_CLIENT_INSTALL_PATH", root);
                }
                c.arg("run").arg(exe);
                c
            }
        }
        // "umu", auto, or a runner that disappeared: umu-run when present, else wine.
        _ => {
            let mut c = match umu {
                Some(p) => Command::new(p),
                None => Command::new("wine"),
            };
            c.arg(exe);
            c
        }
    }
}

#[cfg(test)]
mod tests {
    #[test]
    #[ignore = "prints what this machine has"]
    fn show_runners() {
        for r in super::list_runners() {
            println!("{} | {} | {:?}", r.kind, r.name, r.path);
        }
    }
}

//! Finds games installed outside the supported launchers (DRM-free, itch.io,
//! standalone installers…) by their engine files, not by every .exe on disk.
//!
//! Fast by design: only likely roots (game folders on every drive, Program
//! Files vendors), depth ≤ 4, one thread per root, a folder recognised as a
//! game is never descended into, and system/dev folders are skipped.

use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct FoundGame {
    pub name: String,
    pub exe_path: String,
    pub dir: String,
    /// "Unity", "Unreal", "Godot", "GameMaker", "Ren'Py", "RPG Maker" or "Steam/Epic SDK".
    pub engine: String,
}

const MAX_DEPTH: u8 = 4;

/// Folder names never worth entering.
fn skip_dir(name: &str) -> bool {
    let n = name.to_ascii_lowercase();
    n.starts_with('$')
        || n.starts_with('.')
        || matches!(
            n.as_str(),
            "windows" | "programdata" | "users" | "system volume information" | "recovery" | "perflogs"
                | "msocache" | "intel" | "amd" | "nvidia" | "nvidia corporation" | "common files"
                | "windowsapps" | "windows defender" | "windows kits" | "windows nt" | "microsoft"
                | "microsoft office" | "microsoft visual studio" | "reference assemblies" | "dotnet"
                | "node_modules" | "steamapps" | "steamlibrary" | "epic games" | "riot games"
                | "ubisoft" | "ea games" | "electronic arts" | "gog galaxy" | "rockstar games"
                | "battle.net" | "xboxgames" | "modifiablewindowsapps" | "google" | "mozilla firefox"
                | "java" | "python" | "git" | "cmake" | "llvm" | "android" | "jetbrains"
                | "packages" | "redist" | "_commonredist" | "directx" | "vcredist" | "logs" | "cache"
                | "venv" | "site-packages" | "__pycache__" | "target" | "dist" | "obj" | "temp" | "tmp"
        )
}

fn is_helper_exe(stem: &str) -> bool {
    let s = stem.to_ascii_lowercase();
    ["unins", "uninstall", "crash", "redist", "setup", "install", "update", "patcher", "dxsetup",
     "vc_redist", "vcredist", "easyanticheat", "beservice", "battleye", "cefprocess", "helper",
     "reporter", "unitycrashhandler", "notification", "dotnet", "python", "7z", "server",
     "unrealgame", "unrealeditor", "shadercompile", "epicwebhelper", "bootstrap"]
        .iter()
        .any(|w| s.contains(w))
}

fn norm(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).collect::<String>().to_lowercase()
}

/// Recognises a game folder from its file listing; returns (engine, exe).
pub fn detect_game(dir: &Path, files: &[String], dirs: &[String]) -> Option<(&'static str, PathBuf)> {
    let has_file = |n: &str| files.iter().any(|f| f.eq_ignore_ascii_case(n));
    let has_dir = |n: &str| dirs.iter().any(|d| d.eq_ignore_ascii_case(n));
    let exes: Vec<&String> = files
        .iter()
        .filter(|f| f.to_ascii_lowercase().ends_with(".exe"))
        .filter(|f| !is_helper_exe(f.trim_end_matches(".exe").trim_end_matches(".EXE")))
        .collect();
    if exes.is_empty() {
        return None;
    }
    let stem = |f: &str| f[..f.len() - 4].to_string();

    let engine = if has_file("UnityPlayer.dll") || has_file("GameAssembly.dll") {
        // The game exe has a matching "<name>_Data" folder.
        if let Some(exe) = exes.iter().find(|e| has_dir(&format!("{}_Data", stem(e)))) {
            return Some(("Unity", dir.join(exe.as_str())));
        }
        "Unity"
    } else if has_dir("Engine") {
        "Unreal"
    } else if exes.iter().any(|e| has_file(&format!("{}.pck", stem(e)))) {
        "Godot"
    } else if has_file("data.win") {
        "GameMaker"
    } else if has_dir("renpy") {
        "Ren'Py"
    } else if files.iter().any(|f| f.to_ascii_lowercase().starts_with("rgss") && f.to_ascii_lowercase().ends_with(".dll"))
        || (has_dir("www") && has_file("Game.exe"))
    {
        "RPG Maker"
    } else if has_file("steam_api64.dll") || has_file("steam_api.dll") || has_file("EOSSDK-Win64-Shipping.dll") {
        "Steam/Epic SDK"
    } else {
        return None;
    };

    // Prefer the exe named like the folder, then a Godot pair, then the biggest.
    let folder = dir.file_name().map(|n| norm(&n.to_string_lossy())).unwrap_or_default();
    let exe = exes
        .iter()
        .find(|e| !folder.is_empty() && (norm(&stem(e)) == folder || folder.starts_with(&norm(&stem(e)))))
        .or_else(|| exes.iter().find(|e| has_file(&format!("{}.pck", stem(e)))))
        .copied()
        .or_else(|| exes.iter().max_by_key(|e| fs::metadata(dir.join(e.as_str())).map(|m| m.len()).unwrap_or(0)).copied())?;
    Some((engine, dir.join(exe.as_str())))
}

/// "the_witness" / "TheWitness" → "The Witness".
pub fn pretty_name(folder: &str) -> String {
    let mut out = String::new();
    let mut prev_lower = false;
    for c in folder.chars() {
        if c == '_' || c == '-' || c == '.' {
            out.push(' ');
            prev_lower = false;
            continue;
        }
        if c.is_uppercase() && prev_lower {
            out.push(' ');
        }
        prev_lower = c.is_lowercase();
        out.push(c);
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn scan_root(root: &Path, known: &HashSet<String>, out: &Mutex<Vec<FoundGame>>) {
    let mut stack = vec![(root.to_path_buf(), 0u8)];
    while let Some((dir, depth)) = stack.pop() {
        let key = dir.to_string_lossy().to_ascii_lowercase();
        // Already in the library, or an engine's own tools (Unreal Engine installs).
        if known.iter().any(|k| key.starts_with(k.as_str())) || key.contains(r"\engine\binaries") || key.contains("/engine/binaries") {
            continue;
        }
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        let mut files = Vec::new();
        let mut dirs = Vec::new();
        for e in entries.flatten() {
            let Ok(ft) = e.file_type() else { continue };
            let name = e.file_name().to_string_lossy().to_string();
            if ft.is_dir() {
                dirs.push(name);
            } else if ft.is_file() {
                files.push(name);
            }
        }
        // Code projects are never games and can be huge.
        if ["package.json", "cargo.toml", "pyproject.toml", "go.mod", "pom.xml", "build.gradle"]
            .iter()
            .any(|m| files.iter().any(|f| f.eq_ignore_ascii_case(m)))
            || dirs.iter().any(|d| d == ".git")
        {
            continue;
        }
        if let Some((engine, exe)) = detect_game(&dir, &files, &dirs) {
            // "Game/bin/x64/game.exe": name it after "Game", not "x64".
            let folder = dir
                .ancestors()
                .filter_map(|a| a.file_name().map(|n| n.to_string_lossy().to_string()))
                .find(|n| !matches!(n.to_ascii_lowercase().as_str(), "win64" | "win32" | "x64" | "x86" | "x86_64" | "bin" | "binaries" | "game"))
                .unwrap_or_default();
            if let Ok(mut list) = out.lock() {
                list.push(FoundGame {
                    name: pretty_name(&folder),
                    exe_path: exe.to_string_lossy().to_string(),
                    dir: dir.to_string_lossy().to_string(),
                    engine: engine.to_string(),
                });
            }
            continue;
        }
        if depth < MAX_DEPTH {
            for d in dirs {
                if !skip_dir(&d) {
                    stack.push((dir.join(d), depth + 1));
                }
            }
        }
    }
}

/// Where games usually live: top-level game folders on every drive and the
/// vendor folders of Program Files.
fn scan_roots() -> Vec<PathBuf> {
    let keywords = ["game", "jeux", "jeu", "spiele", "juegos", "gry", "giochi", "jogos", "itch", "gog", "humble", "emul"];
    let mut roots = Vec::new();
    #[cfg(target_os = "windows")]
    {
        let system = std::env::var("SystemDrive").unwrap_or_else(|_| "C:".into()).to_ascii_uppercase();
        for letter in b'C'..=b'Z' {
            let drive = PathBuf::from(format!("{}:\\", letter as char));
            let Ok(entries) = fs::read_dir(&drive) else { continue };
            // Other drives hold data, not the OS: every top-level folder is a candidate.
            let data_drive = !system.starts_with(letter as char);
            for e in entries.flatten() {
                let name = e.file_name().to_string_lossy().to_ascii_lowercase();
                if !e.file_type().map(|t| t.is_dir()).unwrap_or(false) || skip_dir(&name) {
                    continue;
                }
                if data_drive || name.starts_with("program files") || keywords.iter().any(|k| name.contains(k)) {
                    roots.push(e.path());
                }
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
        for sub in ["Games", "games", "GOG Games", ".local/share/itch/apps", "Applications"] {
            roots.push(home.join(sub));
        }
    }
    if let Some(local) = std::env::var_os("LOCALAPPDATA").map(PathBuf::from) {
        roots.push(local.join("itch").join("apps"));
    }
    roots.into_iter().filter(|r| r.is_dir()).collect()
}

/// Scans the PC; `known_dirs` (install folders already in the library) are skipped.
pub fn scan_pc_games(known_dirs: &[String]) -> Vec<FoundGame> {
    let known: HashSet<String> = known_dirs
        .iter()
        .map(|d| d.replace('/', "\\").trim_end_matches('\\').to_ascii_lowercase())
        .filter(|d| d.len() > 3)
        .collect();
    let out = Mutex::new(Vec::new());
    let roots = scan_roots();
    std::thread::scope(|scope| {
        for root in &roots {
            let (known, out) = (&known, &out);
            scope.spawn(move || scan_root(root, known, out));
        }
    });
    let mut list = out.into_inner().unwrap_or_default();
    let mut seen = HashSet::new();
    list.retain(|g| seen.insert(g.exe_path.to_ascii_lowercase()));
    list.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    list
}

/// Result of the scan run at startup (None until it finishes).
pub fn cache() -> &'static Mutex<Option<Vec<FoundGame>>> {
    static CACHE: OnceLock<Mutex<Option<Vec<FoundGame>>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(None))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(v: &[&str]) -> Vec<String> {
        v.iter().map(|x| x.to_string()).collect()
    }

    #[test]
    fn engines_are_recognised() {
        let dir = Path::new("C:/Games/Hollow Knight");
        let (engine, exe) = detect_game(dir, &s(&["hollow_knight.exe", "UnityPlayer.dll", "UnityCrashHandler64.exe"]), &s(&["hollow_knight_Data"])).unwrap();
        assert_eq!((engine, exe.file_name().unwrap().to_str().unwrap()), ("Unity", "hollow_knight.exe"));

        let (engine, _) = detect_game(Path::new("C:/Games/Foo"), &s(&["Foo.exe"]), &s(&["Engine", "Foo"])).unwrap();
        assert_eq!(engine, "Unreal");

        let (engine, exe) = detect_game(Path::new("C:/Games/Brotato"), &s(&["Brotato.exe", "Brotato.pck"]), &[]).unwrap();
        assert_eq!((engine, exe.file_name().unwrap().to_str().unwrap()), ("Godot", "Brotato.exe"));

        // A regular app with only an uninstaller is not a game.
        assert!(detect_game(Path::new("C:/Program Files/7-Zip"), &s(&["7zFM.exe", "Uninstall.exe"]), &[]).is_none());
        assert!(detect_game(Path::new("C:/Tools/x"), &s(&["unins000.exe", "UnityPlayer.dll"]), &[]).is_none());
    }

    /// Real scan on this PC: `cargo test -- --ignored pc_scan_real --nocapture`
    #[test]
    #[ignore]
    fn pc_scan_real() {
        let t = std::time::Instant::now();
        let found = scan_pc_games(&[]);
        for g in &found {
            println!("{} | {} | {}", g.name, g.engine, g.exe_path);
        }
        println!("{} games in {:?} ({} roots)", found.len(), t.elapsed(), scan_roots().len());
    }

    #[test]
    fn names_are_prettified() {
        assert_eq!(pretty_name("the_witness"), "the witness");
        assert_eq!(pretty_name("HollowKnight"), "Hollow Knight");
        assert_eq!(pretty_name("Dead Cells"), "Dead Cells");
    }
}

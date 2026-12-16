//! DLSS per game, and DLSS 5 (NVIDIA neural rendering).
//!
//! Officially DLSS 5 runs on RTX 50 GPUs in games that integrate it; the game
//! has its own toggle. For other DX12 games that already ship DLSS, players
//! enable it with ReShade's add-on build, the RenoDX DLSS 5 add-on and
//! NVIDIA's `nvngx_dlssnr.dll` placed next to the game's executable. Kuro
//! does that placement with files the user picked (it never downloads them),
//! refuses games with an anti-cheat (an injected library gets accounts
//! banned), backs up what it replaces and can undo everything.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

/// Driver that brought DLSS 5 to the games that support it.
const DLSS5_MIN_DRIVER: (u32, u32) = (621, 14);
/// Marker written in the game folder: what Kuro installed and what it backed up.
const MARKER: &str = "kuro-dlss5.json";

#[derive(Debug, Clone, Serialize, Default)]
pub struct GpuDlssStatus {
    pub gpu: Option<String>,
    pub driver: Option<String>,
    /// RTX generation: 20, 30, 40, 50… (None: not an RTX GPU or unknown).
    pub rtx_series: Option<u32>,
    /// DLSS 5 officially available on this PC (RTX 50 + recent driver).
    pub dlss5_official: bool,
    pub driver_too_old: bool,
}

#[derive(Debug, Clone, Serialize, Default)]
pub struct GameDlssInfo {
    pub has_dlss: bool,
    pub dlss_version: Option<String>,
    pub has_frame_gen: bool,
    pub has_ray_reconstruction: bool,
    /// The game already ships NVIDIA's DLSS 5 library (official support).
    pub ships_dlss5: bool,
    /// Anti-cheat found in the game's files: DLSS 5 install refused.
    pub anti_cheat: Option<String>,
    /// Kuro's DLSS 5 setup is installed in this game.
    pub dlss5_installed: bool,
    /// Folder of the game's render executable (where the files go).
    pub target_dir: Option<String>,
}

#[derive(Debug, Serialize, Deserialize, Default)]
struct Marker {
    /// Files Kuro copied in (names in `target_dir`).
    installed: Vec<String>,
    /// Original files renamed to `<name>.kuro-backup`.
    backed_up: Vec<String>,
}

/// "NVIDIA GeForce RTX 4070 Laptop GPU" → Some(40).
pub fn rtx_series(name: &str) -> Option<u32> {
    let upper = name.to_ascii_uppercase();
    let rest = &upper[upper.find("RTX")? + 3..];
    let digits: String = rest.trim_start().chars().take_while(|c| c.is_ascii_digit()).collect();
    if digits.len() >= 4 {
        digits[..2].parse().ok()
    } else {
        None
    }
}

fn parse_driver(v: &str) -> Option<(u32, u32)> {
    let mut it = v.trim().split('.');
    Some((it.next()?.parse().ok()?, it.next()?.parse().ok()?))
}

pub fn gpu_status() -> GpuDlssStatus {
    let mut status = GpuDlssStatus::default();
    let mut cmd = std::process::Command::new("nvidia-smi");
    cmd.args(["--query-gpu=name,driver_version", "--format=csv,noheader"]);
    crate::platform::no_window(&mut cmd);
    if let Ok(out) = cmd.output() {
        let text = String::from_utf8_lossy(&out.stdout);
        if let Some(line) = text.lines().next() {
            let mut parts = line.split(',').map(str::trim);
            status.gpu = parts.next().filter(|s| !s.is_empty()).map(str::to_string);
            status.driver = parts.next().filter(|s| !s.is_empty()).map(str::to_string);
        }
    }
    status.rtx_series = status.gpu.as_deref().and_then(rtx_series);
    let driver_ok = status
        .driver
        .as_deref()
        .and_then(parse_driver)
        .map(|d| d >= DLSS5_MIN_DRIVER)
        .unwrap_or(false);
    let rtx50 = status.rtx_series.is_some_and(|s| s >= 50);
    status.dlss5_official = rtx50 && driver_ok;
    status.driver_too_old = rtx50 && !driver_ok;
    status
}

/// Every file under `dir` (depth ≤ 5), skipping huge content folders.
fn walk(dir: &Path, mut visit: impl FnMut(&Path)) {
    let mut stack = vec![(dir.to_path_buf(), 0u8)];
    while let Some((d, depth)) = stack.pop() {
        let Ok(entries) = fs::read_dir(&d) else { continue };
        for e in entries.flatten() {
            let p = e.path();
            let Ok(ft) = e.file_type() else { continue };
            if ft.is_dir() {
                let name = e.file_name().to_string_lossy().to_ascii_lowercase();
                if depth < 5 && !matches!(name.as_str(), "content" | "paks" | "movies" | "data" | "assets" | "streamingassets") {
                    stack.push((p, depth + 1));
                }
            } else {
                visit(&p);
            }
        }
    }
}

/// Anti-cheat names found in a game folder.
pub fn anti_cheat_name(path_lower: &str) -> Option<&'static str> {
    const KNOWN: &[(&str, &str)] = &[
        ("easyanticheat", "EasyAntiCheat"),
        ("battleye", "BattlEye"),
        ("beservice", "BattlEye"),
        ("vgk", "Riot Vanguard"),
        ("vanguard", "Riot Vanguard"),
        ("faceit", "FACEIT"),
        ("punkbuster", "PunkBuster"),
        ("xigncode", "XIGNCODE"),
        ("nprotect", "nProtect"),
        ("mhyprot", "HoYoverse anti-cheat"),
        ("ricochet", "Ricochet"),
        ("anticheat", "anti-cheat"),
    ];
    KNOWN.iter().find(|(needle, _)| path_lower.contains(needle)).map(|(_, name)| *name)
}

/// Version and signer of a DLL (Windows: file properties).
#[cfg(target_os = "windows")]
fn file_version_and_signer(path: &Path) -> (Option<String>, Option<String>) {
    let p = path.to_string_lossy().replace('\'', "''");
    let script = format!(
        "$i = Get-Item -LiteralPath '{p}'; $s = Get-AuthenticodeSignature -LiteralPath '{p}'; \
         Write-Output ($i.VersionInfo.FileVersion + '|' + $(if ($s.Status -eq 'Valid') {{ $s.SignerCertificate.Subject }} else {{ '' }}))"
    );
    let mut cmd = std::process::Command::new("powershell");
    cmd.args(["-NoProfile", "-NonInteractive", "-Command", &script]);
    crate::platform::no_window(&mut cmd);
    let Ok(out) = cmd.output() else { return (None, None) };
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let (v, s) = text.split_once('|').unwrap_or((text.as_str(), ""));
    let clean = |x: &str| Some(x.trim().replace(", ", ".").replace(',', ".")).filter(|x| !x.is_empty());
    (clean(v), clean(s))
}

#[cfg(not(target_os = "windows"))]
fn file_version_and_signer(_path: &Path) -> (Option<String>, Option<String>) {
    (None, None)
}

/// Where the render executable lives: next to it go dxgi.dll & co.
fn render_dir(install_dir: &Path, exe_path: Option<&Path>) -> Option<PathBuf> {
    let mut shipping: Option<PathBuf> = None;
    walk(install_dir, |p| {
        let name = p.file_name().map(|n| n.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
        if shipping.is_none() && name.ends_with("-shipping.exe") {
            shipping = p.parent().map(Path::to_path_buf);
        }
    });
    shipping
        .or_else(|| exe_path.and_then(Path::parent).map(Path::to_path_buf))
        .or_else(|| Some(install_dir.to_path_buf()))
}

/// Online games whose anti-cheat doesn't show in their files (server-side or
/// launcher-level): Steam app ids.
const ONLINE_ANTI_CHEAT_APPIDS: &[(&str, &str)] = &[
    ("730", "Valve Anti-Cheat"),     // Counter-Strike 2
    ("570", "Valve Anti-Cheat"),     // Dota 2
    ("440", "Valve Anti-Cheat"),     // Team Fortress 2
    ("1422450", "Valve Anti-Cheat"), // Deadlock
    ("2357570", "Blizzard anti-cheat"), // Overwatch
    ("578080", "BattlEye"),          // PUBG
    ("1172470", "EasyAntiCheat"),    // Apex Legends
    ("252490", "EasyAntiCheat"),     // Rust
    ("359550", "BattlEye"),          // Rainbow Six Siege
    ("1938090", "Ricochet"),         // Call of Duty
    ("2507950", "EasyAntiCheat"),    // Delta Force
    ("1623730", "EasyAntiCheat"),    // Palworld (online)
];

pub fn game_info_for(install_dir: &Path, exe_path: Option<&Path>, source: &str, appid: Option<&str>) -> GameDlssInfo {
    let mut info = GameDlssInfo::default();
    let mut dlss_dll: Option<PathBuf> = None;
    walk(install_dir, |p| {
        let lower = p.to_string_lossy().to_ascii_lowercase();
        let name = p.file_name().map(|n| n.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
        match name.as_str() {
            "nvngx_dlss.dll" => {
                info.has_dlss = true;
                dlss_dll.get_or_insert_with(|| p.to_path_buf());
            }
            "nvngx_dlssg.dll" => info.has_frame_gen = true,
            "nvngx_dlssd.dll" => info.has_ray_reconstruction = true,
            "nvngx_dlssnr.dll" => info.ships_dlss5 = true,
            _ => {}
        }
        if info.anti_cheat.is_none() {
            info.anti_cheat = anti_cheat_name(&lower).map(str::to_string);
        }
    });
    // Riot, HoYoverse and Blizzard games always run an anti-cheat; some Steam
    // games check online without any file on disk.
    if info.anti_cheat.is_none() {
        info.anti_cheat = match source {
            "riot" => Some("Riot Vanguard".into()),
            "hoyo" => Some("HoYoverse anti-cheat".into()),
            "retrac" => Some("Fortnite (Retrac, online)".into()),
            "kurogames" => Some("Kuro Games anti-cheat (ACE)".into()),
            "battlenet" => Some("Blizzard anti-cheat".into()),
            _ => appid
                .and_then(|id| ONLINE_ANTI_CHEAT_APPIDS.iter().find(|(a, _)| *a == id))
                .map(|(_, name)| (*name).to_string()),
        };
    }
    if let Some(dll) = dlss_dll {
        info.dlss_version = file_version_and_signer(&dll).0;
    }
    let target = render_dir(install_dir, exe_path);
    if let Some(t) = &target {
        info.dlss5_installed = t.join(MARKER).is_file();
        // Kuro's own copy of the library doesn't count as official support.
        if info.dlss5_installed {
            info.ships_dlss5 = false;
        }
    }
    info.target_dir = target.map(|t| t.to_string_lossy().to_string());
    info
}

/// The three files the user picked, checked by name.
pub struct Dlss5Files<'a> {
    pub reshade: &'a Path,
    pub addon: &'a Path,
    pub library: &'a Path,
}

pub fn install(target: &Path, info: &GameDlssInfo, files: Dlss5Files) -> Result<Option<String>, String> {
    if let Some(ac) = &info.anti_cheat {
        return Err(crate::tr!(
            "Refusé : {ac} détecté. Injecter des fichiers dans ce jeu peut faire bannir votre compte.",
            "Refused: {ac} detected. Injecting files into this game can get your account banned."
        ));
    }
    if !info.has_dlss {
        return Err(crate::tr!(
            "Ce jeu n'utilise pas DLSS : la méthode DLSS 5 a besoin d'un jeu DX12 avec DLSS.",
            "This game doesn't use DLSS: the DLSS 5 method needs a DX12 game with DLSS."
        ));
    }
    let name = |p: &Path| p.file_name().map(|n| n.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    if !name(files.reshade).ends_with(".dll") || !name(files.addon).ends_with(".addon64") || name(files.library) != "nvngx_dlssnr.dll" {
        return Err(crate::tr!(
            "Fichiers attendus : la DLL de ReShade (édition Addon), un fichier .addon64 et nvngx_dlssnr.dll.",
            "Expected files: ReShade's DLL (Addon edition), an .addon64 file and nvngx_dlssnr.dll."
        ));
    }
    let mut marker = Marker::default();
    let plan = [
        (files.reshade, "dxgi.dll".to_string()),
        (files.addon, name(files.addon)),
        (files.library, "nvngx_dlssnr.dll".to_string()),
    ];
    for (src, dest_name) in plan {
        let dest = target.join(&dest_name);
        if dest.is_file() {
            let backup = target.join(format!("{dest_name}.kuro-backup"));
            fs::rename(&dest, &backup).map_err(|e| e.to_string())?;
            marker.backed_up.push(dest_name.clone());
        }
        fs::copy(src, &dest).map_err(|e| crate::tr!("Copie impossible : {e}", "Couldn't copy: {e}"))?;
        marker.installed.push(dest_name);
    }
    fs::write(target.join(MARKER), serde_json::to_vec_pretty(&marker).unwrap_or_default()).map_err(|e| e.to_string())?;
    // Unsigned library = patched copy (RTX 20/30/40): fine, but say so.
    let (_, signer) = file_version_and_signer(files.library);
    Ok(match signer {
        Some(s) if s.to_ascii_lowercase().contains("nvidia") => None,
        _ => Some(crate::tr!(
            "nvngx_dlssnr.dll n'est pas signé par NVIDIA (copie modifiée). Utilisez-le seulement en solo.",
            "nvngx_dlssnr.dll isn't signed by NVIDIA (modified copy). Use it in single-player only."
        )),
    })
}

pub fn uninstall(target: &Path) -> Result<(), String> {
    let raw = fs::read_to_string(target.join(MARKER))
        .map_err(|_| crate::tr!("DLSS 5 n'est pas installé par Kuro ici", "DLSS 5 wasn't installed here by Kuro"))?;
    let marker: Marker = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
    for name in &marker.installed {
        let _ = fs::remove_file(target.join(name));
    }
    for name in &marker.backed_up {
        let _ = fs::rename(target.join(format!("{name}.kuro-backup")), target.join(name));
    }
    let _ = fs::remove_file(target.join(MARKER));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rtx_generation_from_name() {
        assert_eq!(rtx_series("NVIDIA GeForce RTX 4070 Laptop GPU"), Some(40));
        assert_eq!(rtx_series("NVIDIA GeForce RTX 5090"), Some(50));
        assert_eq!(rtx_series("NVIDIA GeForce RTX 3060 Ti"), Some(30));
        assert_eq!(rtx_series("NVIDIA GeForce GTX 1660"), None);
        assert_eq!(parse_driver("621.24"), Some((621, 24)));
    }

    #[test]
    fn install_refuses_anti_cheat_and_restores_on_uninstall() {
        let dir = std::env::temp_dir().join(format!("kuro-dlss5-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("dxgi.dll"), b"original").unwrap();
        let src = dir.join("src");
        fs::create_dir_all(&src).unwrap();
        for f in ["ReShade64.dll", "renodx-dlss5.addon64", "nvngx_dlssnr.dll"] {
            fs::write(src.join(f), f.as_bytes()).unwrap();
        }
        let files = Dlss5Files {
            reshade: &src.join("ReShade64.dll"),
            addon: &src.join("renodx-dlss5.addon64"),
            library: &src.join("nvngx_dlssnr.dll"),
        };
        let blocked = GameDlssInfo { has_dlss: true, anti_cheat: Some("BattlEye".into()), ..Default::default() };
        assert!(install(&dir, &blocked, Dlss5Files { ..files }).is_err());

        let ok = GameDlssInfo { has_dlss: true, ..Default::default() };
        let files = Dlss5Files {
            reshade: &src.join("ReShade64.dll"),
            addon: &src.join("renodx-dlss5.addon64"),
            library: &src.join("nvngx_dlssnr.dll"),
        };
        install(&dir, &ok, files).unwrap();
        assert_eq!(fs::read(dir.join("dxgi.dll")).unwrap(), b"ReShade64.dll");
        assert!(dir.join("nvngx_dlssnr.dll").is_file());
        uninstall(&dir).unwrap();
        assert_eq!(fs::read(dir.join("dxgi.dll")).unwrap(), b"original");
        assert!(!dir.join("nvngx_dlssnr.dll").exists());
        assert!(!dir.join("renodx-dlss5.addon64").exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn anti_cheat_paths_are_recognised() {
        assert_eq!(anti_cheat_name("d:/games/x/easyanticheat/easyanticheat_x64.dll"), Some("EasyAntiCheat"));
        assert_eq!(anti_cheat_name("d:/games/x/battleye/beclient_x64.dll"), Some("BattlEye"));
        assert_eq!(anti_cheat_name("d:/games/x/bin/game.exe"), None);
    }
}

#[cfg(test)]
mod real {
    /// Read-only check on this PC: `cargo test -- --ignored dlss_real --nocapture`
    #[test]
    #[ignore]
    fn dlss_real() {
        println!("gpu: {:?}", super::gpu_status());
        for g in crate::steam_local::scan_steam_games() {
            let Some(dir) = g.install_dir.as_deref() else { continue };
            let info = super::game_info_for(std::path::Path::new(dir), g.exe_path.as_deref().map(std::path::Path::new), &g.source, g.appid.as_deref());
            if info.has_dlss {
                println!("{} | dlss {:?} fg={} rr={} ac={:?}", g.name, info.dlss_version, info.has_frame_gen, info.has_ray_reconstruction, info.anti_cheat);
            }
        }
    }
}

//! Downloads and updates in progress across stores, read from their files.
//!
//! - Steam: `appmanifest_<id>.acf` (StateFlags, BytesDownloaded/ToDownload,
//!   BytesStaged/ToStage) plus the size of `steamapps/downloading/<id>`.
//! - Epic: install manifests flagged `bIsIncompleteInstall`.
//!
//! Kuro doesn't download game files itself: the stores do, with the user's
//! account. Kuro shows them all in one place, and starts or resumes Steam
//! downloads by writing Steam's manifests (see below).

use serde::Serialize;
use std::fs;
use std::path::Path;

use crate::vdf::parse_vdf;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct DownloadItem {
    /// Library id of the game ("<appid>" for Steam, "epic_<app>" for Epic).
    pub id: String,
    pub appid: String,
    pub name: String,
    pub source: String,
    /// "downloading", "paused", "queued", "installing", "verifying", "error".
    pub state: String,
    pub is_update: bool,
    pub bytes_done: u64,
    pub bytes_total: u64,
    /// Store error code when the last attempt failed (Steam UpdateResult).
    pub error_code: Option<u32>,
}

// Steam StateFlags bits.
const UPDATE_REQUIRED: u64 = 2;
const FULLY_INSTALLED: u64 = 4;
const UPDATE_RUNNING: u64 = 256;
const UPDATE_PAUSED: u64 = 512;
const UPDATE_STARTED: u64 = 1024;
const VALIDATING: u64 = 131_072;
const ADDING_FILES: u64 = 262_144;
const PREALLOCATING: u64 = 524_288;
const DOWNLOADING: u64 = 1_048_576;
const STAGING: u64 = 2_097_152;
const COMMITTING: u64 = 4_194_304;

fn dir_size(dir: &Path) -> u64 {
    let mut sum = 0;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(d) = stack.pop() {
        let Ok(entries) = fs::read_dir(&d) else { continue };
        for e in entries.flatten() {
            match e.file_type() {
                Ok(t) if t.is_dir() => stack.push(e.path()),
                Ok(t) if t.is_file() => sum += e.metadata().map(|m| m.len()).unwrap_or(0),
                _ => {}
            }
        }
    }
    sum
}

/// One Steam manifest, if it describes a download or update in progress.
pub fn parse_steam_manifest(raw: &str) -> Option<DownloadItem> {
    let root = parse_vdf(raw).ok()?;
    let app = root.get_ci("AppState")?;
    let num = |k: &str| app.get_str_ci(k).and_then(|v| v.trim().parse::<u64>().ok()).unwrap_or(0);
    let flags = num("StateFlags");
    let appid = app.get_str_ci("appid")?.trim().to_string();
    let to_download = num("BytesToDownload");
    let downloaded = num("BytesDownloaded");
    let to_stage = num("BytesToStage");
    let staged = num("BytesStaged");

    let busy = flags & (UPDATE_REQUIRED | UPDATE_RUNNING | UPDATE_PAUSED | UPDATE_STARTED | VALIDATING | ADDING_FILES | PREALLOCATING | DOWNLOADING | STAGING | COMMITTING);
    if busy == 0 {
        return None;
    }
    let state = if flags & VALIDATING != 0 {
        "verifying"
    } else if flags & UPDATE_PAUSED != 0 {
        "paused"
    } else if flags & (STAGING | COMMITTING | ADDING_FILES | PREALLOCATING) != 0 {
        "installing"
    } else if flags & (DOWNLOADING | UPDATE_RUNNING) != 0 {
        "downloading"
    } else {
        "queued"
    };
    // Download first, then writing the files ("staging"): report the phase in progress.
    let (done, total) = if to_download > 0 && downloaded < to_download {
        (downloaded, to_download)
    } else if to_stage > 0 {
        (staged, to_stage)
    } else {
        (downloaded, to_download)
    };
    let error_code = app
        .get_str_ci("UpdateResult")
        .and_then(|v| v.trim().parse::<u32>().ok())
        .filter(|c| *c != 0);
    Some(DownloadItem {
        id: appid.clone(),
        appid,
        name: app.get_str_ci("name").unwrap_or("Steam").to_string(),
        source: "steam".to_string(),
        state: if error_code.is_some() && state == "paused" { "error" } else { state }.to_string(),
        is_update: flags & FULLY_INSTALLED != 0,
        bytes_done: done.min(total.max(done)),
        bytes_total: total,
        error_code,
    })
}

fn steam_downloads() -> Vec<DownloadItem> {
    let Some(steam) = crate::steam_local::detect_steam_path() else { return Vec::new() };
    let mut out = Vec::new();
    for lib in crate::steam_local::get_library_folders(&steam) {
        let apps = lib.join("steamapps");
        let Ok(entries) = fs::read_dir(&apps) else { continue };
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if !(name.starts_with("appmanifest_") && name.ends_with(".acf")) {
                continue;
            }
            let Ok(raw) = fs::read_to_string(e.path()) else { continue };
            let Some(mut item) = parse_steam_manifest(&raw) else { continue };
            // Steam writes the manifest every few seconds only: the files in
            // `downloading/` show progress between two writes.
            if item.state == "downloading" && item.bytes_total > 0 {
                let live = dir_size(&apps.join("downloading").join(&item.appid));
                if live > item.bytes_done && live <= item.bytes_total {
                    item.bytes_done = live;
                }
            }
            out.push(item);
        }
    }
    out
}

fn epic_downloads() -> Vec<DownloadItem> {
    let program_data = std::env::var("ProgramData").unwrap_or_else(|_| r"C:\ProgramData".to_string());
    let dir = Path::new(&program_data).join(r"Epic\EpicGamesLauncher\Data\Manifests");
    let Ok(entries) = fs::read_dir(&dir) else { return Vec::new() };
    let mut out = Vec::new();
    for e in entries.flatten() {
        if e.path().extension().and_then(|x| x.to_str()) != Some("item") {
            continue;
        }
        let Ok(raw) = fs::read_to_string(e.path()) else { continue };
        let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) else { continue };
        if !json.get("bIsIncompleteInstall").and_then(|v| v.as_bool()).unwrap_or(false) {
            continue;
        }
        let total = json.get("InstallSize").and_then(|v| v.as_u64()).unwrap_or(0);
        let location = json.get("InstallLocation").and_then(|v| v.as_str()).unwrap_or_default();
        let app = json.get("AppName").and_then(|v| v.as_str()).unwrap_or_default().to_string();
        out.push(DownloadItem {
            id: format!("epic_{app}"),
            appid: app,
            name: json.get("DisplayName").and_then(|v| v.as_str()).unwrap_or("Epic").to_string(),
            source: "epic".to_string(),
            state: "downloading".to_string(),
            is_update: false,
            bytes_done: if location.is_empty() { 0 } else { dir_size(Path::new(location)).min(total.max(1)) },
            bytes_total: total,
            error_code: None,
        });
    }
    out
}

pub fn list_downloads() -> Vec<DownloadItem> {
    let mut out = steam_downloads();
    out.extend(epic_downloads());
    // Active first, then paused / queued.
    let rank = |s: &str| match s {
        "downloading" => 0,
        "installing" | "verifying" => 1,
        "error" => 2,
        "paused" => 3,
        _ => 4,
    };
    out.sort_by(|a, b| rank(&a.state).cmp(&rank(&b.state)).then_with(|| a.name.cmp(&b.name)));
    out
}

// ---------------------------------------------------------------------------
// Starting downloads from Kuro.
//
// Steam has no API to start a download without its own confirm dialog. Kuro
// writes the app manifest Steam would write (or marks an existing one "update
// required, started"), then restarts Steam in the background. Steam reads the
// manifests on start and downloads them with the user's own account.

#[derive(Debug, Clone, Serialize)]
pub struct SteamLibrary {
    pub path: String,
    pub free_bytes: u64,
    pub total_bytes: u64,
}

/// Steam library folders with the free space of their drive, most free first.
pub fn steam_libraries() -> Vec<SteamLibrary> {
    let Some(steam) = crate::steam_local::detect_steam_path() else { return Vec::new() };
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let mut out: Vec<SteamLibrary> = crate::steam_local::get_library_folders(&steam)
        .into_iter()
        .map(|lib| {
            // Longest mount point containing the folder.
            let disk = disks
                .iter()
                .filter(|d| lib.starts_with(d.mount_point()))
                .max_by_key(|d| d.mount_point().as_os_str().len());
            SteamLibrary {
                path: lib.to_string_lossy().to_string(),
                free_bytes: disk.map(|d| d.available_space()).unwrap_or(0),
                total_bytes: disk.map(|d| d.total_space()).unwrap_or(0),
            }
        })
        .collect();
    out.sort_by_key(|l| std::cmp::Reverse(l.free_bytes));
    out
}

/// Folder name Steam would use under `steamapps/common`.
pub fn install_dir_name(name: &str, appid: &str) -> String {
    let clean: String = name
        .chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') && !c.is_control())
        .collect();
    let clean = clean.trim().trim_end_matches('.').trim().to_string();
    if clean.is_empty() { format!("app_{appid}") } else { clean }
}

/// Manifest of a game Steam should install on its next start.
pub fn new_install_manifest(appid: &str, name: &str) -> String {
    let name = name.replace('"', "");
    let dir = install_dir_name(&name, appid);
    let flags = UPDATE_REQUIRED | UPDATE_STARTED;
    format!(
        "\"AppState\"\n{{\n\t\"appid\"\t\t\"{appid}\"\n\t\"Universe\"\t\t\"1\"\n\t\"name\"\t\t\"{name}\"\n\t\"StateFlags\"\t\t\"{flags}\"\n\t\"installdir\"\t\t\"{dir}\"\n\t\"LastUpdated\"\t\t\"0\"\n\t\"SizeOnDisk\"\t\t\"0\"\n\t\"buildid\"\t\t\"0\"\n\t\"BytesToDownload\"\t\t\"0\"\n\t\"BytesDownloaded\"\t\t\"0\"\n\t\"AutoUpdateBehavior\"\t\t\"0\"\n}}\n"
    )
}

/// Byte range of the StateFlags value, and its number.
fn state_flags_span(raw: &str) -> Option<(usize, usize, u64)> {
    let key = "\"stateflags\"";
    let at = raw.to_ascii_lowercase().find(key)? + key.len();
    let open = at + raw[at..].find('"')? + 1;
    let close = open + raw[open..].find('"')?;
    let flags = raw[open..close].trim().parse::<u64>().ok()?;
    Some((open, close, flags))
}

/// Marks a paused or queued manifest as started: Steam resumes it on start.
pub fn resume_manifest(raw: &str) -> Option<String> {
    let (open, close, flags) = state_flags_span(raw)?;
    let flags = (flags & !UPDATE_PAUSED) | UPDATE_REQUIRED | UPDATE_STARTED;
    Some(format!("{}{flags}{}", &raw[..open], &raw[close..]))
}

fn manifest_path(appid: &str) -> Option<std::path::PathBuf> {
    let steam = crate::steam_local::detect_steam_path()?;
    crate::steam_local::get_library_folders(&steam)
        .into_iter()
        .map(|lib| lib.join("steamapps").join(format!("appmanifest_{appid}.acf")))
        .find(|p| p.exists())
}

fn valid_appid(appid: &str) -> Result<&str, String> {
    let a = appid.trim();
    if a.is_empty() || !a.chars().all(|c| c.is_ascii_digit()) {
        return Err(crate::tr!("AppID Steam invalide.", "Invalid Steam AppID."));
    }
    Ok(a)
}

/// Writes the manifest of a new install in `library` (a Steam library folder).
pub fn queue_steam_install(appid: &str, name: &str, library: &str) -> Result<(), String> {
    let appid = valid_appid(appid)?;
    if manifest_path(appid).is_some() {
        return Err(crate::tr!(
            "Ce jeu est déjà installé ou en cours de téléchargement.",
            "This game is already installed or downloading."
        ));
    }
    let steam = crate::steam_local::detect_steam_path().ok_or_else(|| crate::tr!("Steam introuvable", "Steam not found"))?;
    let lib = crate::steam_local::get_library_folders(&steam)
        .into_iter()
        .find(|l| l.to_string_lossy().eq_ignore_ascii_case(library.trim()))
        .ok_or_else(|| crate::tr!("Bibliothèque Steam inconnue.", "Unknown Steam library."))?;
    let apps = lib.join("steamapps");
    fs::create_dir_all(&apps).map_err(|e| e.to_string())?;
    fs::write(apps.join(format!("appmanifest_{appid}.acf")), new_install_manifest(appid, name))
        .map_err(|e| crate::tr!("Écriture impossible : {e}", "Couldn't write the file: {e}"))
}

/// Marks a paused or queued Steam download as started.
pub fn queue_steam_resume(appid: &str) -> Result<(), String> {
    let appid = valid_appid(appid)?;
    let path = manifest_path(appid).ok_or_else(|| crate::tr!("Téléchargement introuvable.", "Download not found."))?;
    let raw = fs::read_to_string(&path).map_err(|e| e.to_string())?;
    let new = resume_manifest(&raw).ok_or_else(|| crate::tr!("Manifeste Steam illisible.", "Unreadable Steam manifest."))?;
    fs::write(&path, new).map_err(|e| crate::tr!("Écriture impossible : {e}", "Couldn't write the file: {e}"))
}

static RESTART_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// Restarts Steam in the background, 3 s after the last request, so several
/// clicks in a row restart it only once.
pub fn restart_steam_soon() {
    use std::sync::atomic::Ordering;
    let gen = RESTART_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(3));
        if RESTART_GEN.load(Ordering::SeqCst) == gen {
            restart_steam();
        }
    });
}

#[cfg(target_os = "windows")]
fn restart_steam() {
    let Some(steam) = crate::steam_local::detect_steam_path() else { return };
    let exe = steam.join("steam.exe");
    crate::steam_accounts::close_steam(&exe);
    let _ = std::process::Command::new(&exe).arg("-silent").current_dir(&steam).spawn();
}

#[cfg(not(target_os = "windows"))]
fn restart_steam() {
    use std::process::Command;
    use std::time::{Duration, Instant};
    if crate::steam_accounts::steam_running() {
        let _ = Command::new("steam").arg("-shutdown").status();
        let started = Instant::now();
        while crate::steam_accounts::steam_running() && started.elapsed() < Duration::from_secs(20) {
            std::thread::sleep(Duration::from_millis(400));
        }
    }
    #[cfg(target_os = "macos")]
    let _ = Command::new("open").args(["-a", "Steam", "--args", "-silent"]).spawn();
    #[cfg(not(target_os = "macos"))]
    let _ = Command::new("steam").arg("-silent").spawn();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn acf(flags: u64, dl: (u64, u64), stage: (u64, u64), result: u32) -> String {
        format!(
            "\"AppState\"\n{{\n\t\"appid\"\t\t\"42\"\n\t\"name\"\t\t\"Game\"\n\t\"StateFlags\"\t\t\"{flags}\"\n\t\"UpdateResult\"\t\t\"{result}\"\n\t\"BytesToDownload\"\t\t\"{}\"\n\t\"BytesDownloaded\"\t\t\"{}\"\n\t\"BytesToStage\"\t\t\"{}\"\n\t\"BytesStaged\"\t\t\"{}\"\n}}\n",
            dl.1, dl.0, stage.1, stage.0
        )
    }

    #[test]
    fn steam_states() {
        // Installed and idle: not a download.
        assert!(parse_steam_manifest(&acf(4, (10, 10), (0, 0), 0)).is_none());
        // Paused update, nothing downloaded yet (R.E.P.O. on the dev PC).
        let p = parse_steam_manifest(&acf(518, (0, 603_605_632), (0, 0), 0)).unwrap();
        assert_eq!((p.state.as_str(), p.is_update, p.bytes_done, p.bytes_total), ("paused", true, 0, 603_605_632));
        // Download done, writing files: progress of the staging phase.
        let s = parse_steam_manifest(&acf(4 | 1024 | STAGING, (100, 100), (40, 80), 0)).unwrap();
        assert_eq!((s.state.as_str(), s.bytes_done, s.bytes_total), ("installing", 40, 80));
        // Paused with an error code (PEAK on the dev PC).
        let e = parse_steam_manifest(&acf(1542, (100, 100), (79, 80), 31)).unwrap();
        assert_eq!((e.state.as_str(), e.error_code), ("error", Some(31)));
        // New install downloading.
        let d = parse_steam_manifest(&acf(DOWNLOADING | 2, (25, 100), (0, 0), 0)).unwrap();
        assert_eq!((d.state.as_str(), d.is_update, d.bytes_done), ("downloading", false, 25));
    }

    #[test]
    fn start_and_resume_manifests() {
        let m = new_install_manifest("1091500", "Cyberpunk 2077: \"Ultimate\"");
        let item = parse_steam_manifest(&m).unwrap();
        assert_eq!((item.appid.as_str(), item.state.as_str(), item.is_update), ("1091500", "queued", false));
        assert!(m.contains("\"installdir\"\t\t\"Cyberpunk 2077 Ultimate\""));
        // Paused update (R.E.P.O.): started, still an update.
        let r = resume_manifest(&acf(518, (0, 603_605_632), (0, 0), 0)).unwrap();
        let item = parse_steam_manifest(&r).unwrap();
        assert_eq!((item.state.as_str(), item.is_update), ("queued", true));
        assert!(r.contains(&format!("\"{}\"", 4 | UPDATE_REQUIRED | UPDATE_STARTED)));
        assert_eq!(install_dir_name("...", "7"), "app_7");
    }

    /// Read-only on this PC: `cargo test -- --ignored downloads_real --nocapture`
    #[test]
    #[ignore]
    fn downloads_real() {
        for l in steam_libraries() {
            println!("lib {} free {} GB", l.path, l.free_bytes / 1_000_000_000);
        }
        for d in list_downloads() {
            println!("{} | {} | {} | {}/{} | err {:?}", d.name, d.source, d.state, d.bytes_done, d.bytes_total, d.error_code);
        }
    }
}

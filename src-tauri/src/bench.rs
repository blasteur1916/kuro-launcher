//! FPS benchmark: boost off vs boost on, measured by Intel PresentMon.
//!
//! PresentMon reads Windows' ETW present events, which needs administrator
//! rights: one UAC prompt runs a small script that measures twice (boost off,
//! then on). Kuro switches the boost between the two halves through marker
//! files, so the game is never interrupted by a second prompt.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

const PRESENTMON_URL: &str =
    "https://github.com/GameTechDev/PresentMon/releases/download/v2.6.1/PresentMon-2.6.1-x64.exe";
/// SHA-256 of the file above (Intel-signed): anything else is refused.
const PRESENTMON_SHA256: &str = "809c339627136cb618b1c702a330045614d90bed42a9a4c74f0d817d8142845a";

/// Seconds before the first half: time to go back into the game.
pub const BENCH_COUNTDOWN_SECS: u64 = 10;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct FpsStats {
    pub app: String,
    pub frames: usize,
    pub avg_fps: f64,
    /// FPS of the slowest 1% of frames (99th percentile frame time).
    pub low_1pct_fps: f64,
}

#[derive(Debug, Clone, Serialize)]
pub struct BenchResult {
    pub boost_off: FpsStats,
    pub boost_on: FpsStats,
    /// (on - off) / off, in %.
    pub avg_gain_pct: f64,
    pub low_gain_pct: f64,
}

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

/// Downloads PresentMon once into Kuro's data folder and checks its hash.
async fn ensure_presentmon(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("tools");
    let exe = dir.join("PresentMon-2.6.1-x64.exe");
    if let Ok(bytes) = fs::read(&exe) {
        if sha256_hex(&bytes) == PRESENTMON_SHA256 {
            return Ok(exe);
        }
        let _ = fs::remove_file(&exe);
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let bytes = reqwest::Client::builder()
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?
        .get(PRESENTMON_URL)
        .send()
        .await
        .map_err(|e| crate::tr!("Téléchargement de PresentMon impossible : {e}", "Couldn't download PresentMon: {e}"))?
        .bytes()
        .await
        .map_err(|e| e.to_string())?;
    if sha256_hex(&bytes) != PRESENTMON_SHA256 {
        return Err(crate::tr!(
            "Le fichier PresentMon téléchargé ne correspond pas à la version attendue : annulé.",
            "The downloaded PresentMon file doesn't match the expected version: cancelled."
        ));
    }
    fs::write(&exe, &bytes).map_err(|e| e.to_string())?;
    Ok(exe)
}

/// Stats of the process with the most frames in a PresentMon CSV (the game),
/// ignoring the compositor and Kuro itself.
pub fn parse_presentmon_csv(raw: &str) -> Option<FpsStats> {
    let mut lines = raw.lines();
    let header: Vec<&str> = lines.next()?.split(',').map(str::trim).collect();
    let col = |names: &[&str]| header.iter().position(|h| names.iter().any(|n| h.eq_ignore_ascii_case(n)));
    let app_col = col(&["Application", "ProcessName"])?;
    let ms_col = col(&["MsBetweenPresents", "FrameTime", "MsBetweenAppStart"])?;
    let mut per_app: HashMap<String, Vec<f64>> = HashMap::new();
    for line in lines {
        let cells: Vec<&str> = line.split(',').collect();
        let (Some(app), Some(ms)) = (cells.get(app_col), cells.get(ms_col)) else { continue };
        let app = app.trim().to_string();
        let lower = app.to_ascii_lowercase();
        if lower == "dwm.exe" || lower.starts_with("kuro") || lower.contains("msedgewebview2") {
            continue;
        }
        if let Ok(v) = ms.trim().parse::<f64>() {
            if v > 0.05 && v < 1000.0 {
                per_app.entry(app).or_default().push(v);
            }
        }
    }
    let (app, mut times) = per_app.into_iter().max_by_key(|(_, v)| v.len())?;
    if times.len() < 30 {
        return None;
    }
    let mean = times.iter().sum::<f64>() / times.len() as f64;
    times.sort_by(|a, b| a.total_cmp(b));
    let p99 = times[((times.len() as f64 * 0.99) as usize).min(times.len() - 1)];
    Some(FpsStats {
        app,
        frames: times.len(),
        avg_fps: 1000.0 / mean,
        low_1pct_fps: 1000.0 / p99,
    })
}

fn wait_for(path: &Path, timeout: Duration) -> bool {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if path.exists() {
            return true;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    false
}

fn gain(off: f64, on: f64) -> f64 {
    if off <= 0.0 {
        0.0
    } else {
        ((on - off) / off * 1000.0).round() / 10.0
    }
}

/// Runs the A/B test on whatever game is in the foreground.
#[cfg(target_os = "windows")]
pub async fn run(app: AppHandle, secs: u64) -> Result<BenchResult, String> {
    let secs = secs.clamp(10, 120);
    let pm = ensure_presentmon(&app).await?;
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("bench")
        .join(format!("{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)));
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let q = |p: &Path| p.to_string_lossy().replace('\'', "''");
    let pm_args = |csv: &str| {
        format!(
            "--output_file '{}' --timed {secs} --terminate_after_timed --stop_existing_session --no_console_stats --v1_metrics --session_name KuroBench",
            q(&dir.join(csv))
        )
    };
    let script = format!(
        "$ErrorActionPreference = 'Continue'\n\
         Start-Sleep -Seconds {BENCH_COUNTDOWN_SECS}\n\
         & '{pm}' {off}\n\
         New-Item -ItemType File -Path '{d}\\phase1.done' -Force | Out-Null\n\
         $t = 0; while (-not (Test-Path '{d}\\phase2.go') -and $t -lt 600) {{ Start-Sleep -Milliseconds 200; $t++ }}\n\
         & '{pm}' {on}\n\
         New-Item -ItemType File -Path '{d}\\phase2.done' -Force | Out-Null\n",
        pm = q(&pm),
        d = q(&dir),
        off = pm_args("off.csv"),
        on = pm_args("on.csv"),
    );
    let script_path = dir.join("bench.ps1");
    fs::write(&script_path, script).map_err(|e| e.to_string())?;

    // Boost off for the first half: nothing may re-boost the game meanwhile.
    crate::optimizer::set_bench_hold(true);
    let _ = crate::optimizer::restore_after_game();

    let dir2 = dir.clone();
    let settings = crate::storage::load_settings(&app);
    let result = tauri::async_runtime::spawn_blocking(move || -> Result<BenchResult, String> {
        // One UAC prompt, for the whole script.
        let mut cmd = std::process::Command::new("powershell");
        cmd.args([
            "-NoProfile",
            "-Command",
            &format!(
                "Start-Process powershell -Verb RunAs -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','\"{}\"'",
                script_path.to_string_lossy()
            ),
        ]);
        crate::platform::no_window(&mut cmd);
        let ok = cmd.status().map(|s| s.success()).unwrap_or(false);
        if !ok {
            return Err(crate::tr!(
                "Mesure annulée : les droits administrateur sont nécessaires pour lire les FPS.",
                "Measurement cancelled: administrator rights are needed to read FPS."
            ));
        }
        let half = Duration::from_secs(secs + BENCH_COUNTDOWN_SECS + 30);
        if !wait_for(&dir2.join("phase1.done"), half) {
            return Err(crate::tr!("PresentMon n'a pas répondu", "PresentMon didn't respond"));
        }
        // Boost on for the second half.
        crate::optimizer::set_bench_hold(false);
        let _ = crate::optimizer::activate_boost_for_launch(&settings.boost, "Benchmark", None);
        std::thread::sleep(Duration::from_secs(3));
        let _ = fs::write(dir2.join("phase2.go"), b"");
        if !wait_for(&dir2.join("phase2.done"), Duration::from_secs(secs + 30)) {
            return Err(crate::tr!("PresentMon n'a pas répondu", "PresentMon didn't respond"));
        }
        let read = |name: &str| fs::read_to_string(dir2.join(name)).ok().and_then(|raw| parse_presentmon_csv(&raw));
        let (Some(off), Some(on)) = (read("off.csv"), read("on.csv")) else {
            return Err(crate::tr!(
                "Aucune image mesurée : le jeu était-il au premier plan ?",
                "No frames measured: was the game in the foreground?"
            ));
        };
        Ok(BenchResult {
            avg_gain_pct: gain(off.avg_fps, on.avg_fps),
            low_gain_pct: gain(off.low_1pct_fps, on.low_1pct_fps),
            boost_off: off,
            boost_on: on,
        })
    })
    .await
    .map_err(|e| e.to_string())
    .and_then(|r| r);
    crate::optimizer::set_bench_hold(false);
    let _ = fs::remove_dir_all(&dir);
    result
}

#[cfg(not(target_os = "windows"))]
pub async fn run(_app: AppHandle, _secs: u64) -> Result<BenchResult, String> {
    Err(crate::tr!("Le test FPS est disponible sur Windows", "The FPS test is available on Windows"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_picks_the_game_and_computes_lows() {
        let mut csv = String::from("Application,ProcessID,MsBetweenPresents\n");
        for i in 0..200 {
            // 99 frames at 10 ms, 1 slow frame at 40 ms, per 100.
            let ms = if i % 100 == 0 { 40.0 } else { 10.0 };
            csv.push_str(&format!("game.exe,1,{ms}\n"));
        }
        for _ in 0..50 {
            csv.push_str("dwm.exe,2,16.6\n");
        }
        let s = parse_presentmon_csv(&csv).unwrap();
        assert_eq!(s.app, "game.exe");
        assert_eq!(s.frames, 200);
        assert!((s.avg_fps - 1000.0 / 10.3).abs() < 0.5);
        assert!((s.low_1pct_fps - 25.0).abs() < 0.01);
        assert_eq!(gain(100.0, 104.0), 4.0);
    }

    #[test]
    fn too_few_frames_is_no_result() {
        assert!(parse_presentmon_csv("Application,MsBetweenPresents\ngame.exe,10\n").is_none());
    }
}

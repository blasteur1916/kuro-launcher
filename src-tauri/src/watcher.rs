use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, SyncSender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
#[cfg(target_os = "windows")]
use sysinfo::{Pid, ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
#[cfg(not(target_os = "windows"))]
use sysinfo::{ProcessRefreshKind, ProcessesToUpdate, System, UpdateKind};
use tauri::{AppHandle, Emitter};
#[cfg(target_os = "windows")]
use windows::Win32::Foundation::HWND;
#[cfg(target_os = "windows")]
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

use crate::capture::{
    buffer_dir, get_replay_status, record_engine_event, save_replay_clip_with_meta,
    set_active_game_telemetry, start_replay_buffer, stop_replay_buffer_process,
};
use crate::commands::{collect_running_games_and_pids, get_games_cached, today_ymd};
use crate::launchers_local::is_external_launcher_id;
use crate::models::{Game, PlaySession};
use crate::ocr;
use crate::optimizer;
use crate::overlay;
use crate::steam_local::{detect_active_steam_account, detect_steam_path, scan_steam_games};
use crate::storage::{load_settings, save_settings_to_disk};

const KNOWN_EXTERNAL_GAMES: &[(&str, &str)] = &[
    ("valorant-win64-shipping.exe", "Valorant"),
    ("overwatch.exe", "Overwatch 2"),
    ("r5apex.exe", "Apex Legends"),
    ("r5apex_dx12.exe", "Apex Legends"),
    ("league of legends.exe", "League of Legends"),
    ("fortniteclient-win64-shipping.exe", "Fortnite"),
    ("rainbowsix.exe", "Rainbow Six Siege"),
    ("rainbowsix_vulkan.exe", "Rainbow Six Siege"),
    ("rocketleague.exe", "Rocket League"),
    ("cod.exe", "Call of Duty"),
    ("cs2.exe", "Counter-Strike 2"),
    ("dota2.exe", "Dota 2"),
    ("minecraft.windows.exe", "Minecraft"),
    ("tslgame.exe", "PUBG: Battlegrounds"),
    ("rustclient.exe", "Rust"),
    ("project8.exe", "Deadlock"),
    ("escapefromtarkov.exe", "Escape from Tarkov"),
    ("eldenring.exe", "Elden Ring"),
    ("helldivers2.exe", "Helldivers 2"),
    ("marvel-win64-shipping.exe", "Marvel Rivals"),
];

#[derive(Clone, Serialize)]
struct NoticePayload {
    message: String,
    kind: String,
    play_sound: bool,
}

type CooldownGuard = Arc<Mutex<Option<Instant>>>;

struct OcrJob {
    ts_path: PathBuf,
    ocr_tmp_dir: PathBuf,
    game_name: String,
    cooldown_secs: u64,
    /// When the segment was last written (≈ when its events happened).
    segment_time: SystemTime,
}

#[cfg_attr(not(target_os = "windows"), allow(dead_code))]
fn normalize_win_path(p: &str) -> String {
    p.replace('/', "\\").trim().to_ascii_lowercase()
}

#[cfg(target_os = "windows")]
#[repr(C)]
struct WinLocalTime {
    year: u16,
    month: u16,
    day_of_week: u16,
    day: u16,
    hour: u16,
    minute: u16,
    second: u16,
    milliseconds: u16,
}

#[cfg(target_os = "windows")]
extern "system" {
    fn GetLocalTime(lp_system_time: *mut WinLocalTime);
}

#[cfg(target_os = "windows")]
fn current_local_date_time() -> (String, String) {
    let mut st = WinLocalTime {
        year: 0,
        month: 0,
        day_of_week: 0,
        day: 0,
        hour: 0,
        minute: 0,
        second: 0,
        milliseconds: 0,
    };
    unsafe {
        GetLocalTime(&mut st);
    }
    (
        format!("{:04}-{:02}-{:02}", st.year, st.month, st.day),
        format!("{:02}:{:02}", st.hour, st.minute),
    )
}

#[cfg(not(target_os = "windows"))]
fn current_local_date_time() -> (String, String) {
    if let Ok(out) = std::process::Command::new("date").arg("+%Y-%m-%d %H:%M").output() {
        let s = String::from_utf8_lossy(&out.stdout);
        if let Some((d, t)) = s.trim().split_once(' ') {
            return (d.to_string(), t.to_string());
        }
    }
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let mins = (secs / 60) % 60;
    let hours = (secs / 3600) % 24;
    (crate::commands::today_ymd(), format!("{hours:02}:{mins:02}"))
}

fn try_claim_cooldown(guard: &CooldownGuard, cooldown_secs: u64) -> bool {
    let mut lock = guard.lock().unwrap_or_else(|e| e.into_inner());
    let allowed = lock
        .map(|last| last.elapsed() >= Duration::from_secs(cooldown_secs))
        .unwrap_or(true);
    if allowed {
        *lock = Some(Instant::now());
    }
    allowed
}

pub fn detect_active_external_game() -> Option<String> {
    let procs = crate::proc_scan::processes();
    procs.iter().find_map(|p| {
        KNOWN_EXTERNAL_GAMES
            .iter()
            .find(|(exe_name, _)| p.name == *exe_name)
            .map(|(_, friendly)| (*friendly).to_string())
    })
}

#[cfg(not(any(target_os = "windows", target_os = "linux")))]
fn is_game_in_foreground(_games: &[Game], _custom_exes: &[String]) -> bool {
    true
}

/// X11/XWayland foreground check through xdotool/xprop. Matches the focused process (or its
/// Wine/Proton cmdline) against known games and tracked install dirs; permissive when the
/// session exposes no way to query the focused window (pure Wayland without XWayland focus).
#[cfg(target_os = "linux")]
fn is_game_in_foreground(games: &[Game], custom_exes: &[String]) -> bool {
    fn query(bin: &str, args: &[&str]) -> Option<String> {
        let out = std::process::Command::new(bin)
            .args(args)
            .stdin(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .output()
            .ok()?;
        out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
    }

    let fg_pid: u32 = match query("xdotool", &["getactivewindow", "getwindowpid"])
        .and_then(|s| s.parse().ok())
        .or_else(|| {
            let root = query("xprop", &["-root", "_NET_ACTIVE_WINDOW"])?;
            let wid = root.split_whitespace().last()?.to_string();
            let prop = query("xprop", &["-id", &wid, "_NET_WM_PID"])?;
            prop.split('=').nth(1)?.trim().parse().ok()
        }) {
        Some(p) => p,
        None => return true,
    };

    let comm = fs::read_to_string(format!("/proc/{fg_pid}/comm"))
        .unwrap_or_default()
        .trim()
        .to_ascii_lowercase();
    let cmdline = fs::read(format!("/proc/{fg_pid}/cmdline"))
        .map(|b| String::from_utf8_lossy(&b).replace('\0', " ").replace('\\', "/").to_ascii_lowercase())
        .unwrap_or_default();
    let exe = fs::read_link(format!("/proc/{fg_pid}/exe"))
        .map(|p| p.to_string_lossy().to_ascii_lowercase())
        .unwrap_or_default();
    let haystack = format!("{exe} {cmdline}");

    if !comm.is_empty()
        && KNOWN_EXTERNAL_GAMES
            .iter()
            .any(|(name, _)| name.starts_with(&comm) && comm.len() >= 8 || *name == comm)
    {
        return true;
    }
    if KNOWN_EXTERNAL_GAMES.iter().any(|(name, _)| haystack.contains(name)) {
        return true;
    }

    for g in games {
        if let Some(dir) = &g.install_dir {
            let d = dir.replace('\\', "/").to_ascii_lowercase();
            if !d.is_empty() && haystack.contains(d.trim_end_matches('/')) {
                return true;
            }
        }
        if let Some(gexe) = &g.exe_path {
            let e = gexe.replace('\\', "/").to_ascii_lowercase();
            if !e.is_empty() && haystack.contains(&e) {
                return true;
            }
        }
    }
    for cexe in custom_exes {
        let e = cexe.replace('\\', "/").to_ascii_lowercase();
        if !e.is_empty() && haystack.contains(&e) {
            return true;
        }
    }
    false
}

/// Checks via Win32 GetForegroundWindow whether any tracked/known game window
/// is actively focused on screen so desktop menus/videos never trigger OCR clips.
#[cfg(target_os = "windows")]
fn is_game_in_foreground(games: &[Game], custom_exes: &[String]) -> bool {
    let fg_pid: u32 = unsafe {
        let hwnd: HWND = GetForegroundWindow();
        if hwnd.0.is_null() {
            return false;
        }
        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        pid
    };
    if fg_pid == 0 {
        return false;
    }

    let pid = Pid::from_u32(fg_pid);
    let mut sys = System::new();
    sys.refresh_processes_specifics(
        ProcessesToUpdate::Some(&[pid]),
        true,
        ProcessRefreshKind::nothing().with_exe(UpdateKind::OnlyIfNotSet),
    );

    let Some(proc_info) = sys.process(pid) else {
        return false;
    };
    let pname = proc_info.name().to_string_lossy().to_ascii_lowercase();
    if KNOWN_EXTERNAL_GAMES.iter().any(|(exe, _)| *exe == pname) {
        return true;
    }

    let Some(exe_path) = proc_info.exe() else {
        return false;
    };
    let proc_path = normalize_win_path(&exe_path.to_string_lossy());

    for g in games {
        if let Some(dir) = &g.install_dir {
            let prefix = format!("{}\\", normalize_win_path(dir).trim_end_matches('\\'));
            if proc_path.starts_with(&prefix) {
                return true;
            }
        }
        if let Some(gexe) = &g.exe_path {
            if proc_path == normalize_win_path(gexe) {
                return true;
            }
        }
    }

    for cexe in custom_exes {
        if proc_path == normalize_win_path(cexe) {
            return true;
        }
    }
    false
}

/// Properly parses HTTP/1.1 headers + Content-Length across multiple TCP reads.
pub fn read_http_post_body<R: Read>(stream: &mut R) -> Option<String> {
    const MAX_HTTP_BYTES: usize = 262_144;
    let mut data: Vec<u8> = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let mut header_end: Option<usize> = None;
    let mut content_length: usize = 0;

    loop {
        if let Some(end) = header_end {
            if data.len() >= end + content_length {
                break;
            }
        }
        if data.len() >= MAX_HTTP_BYTES {
            break;
        }
        match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                data.extend_from_slice(&chunk[..n]);
                if header_end.is_none() {
                    if let Some(pos) = data.windows(4).position(|w| w == b"\r\n\r\n") {
                        let end = pos + 4;
                        header_end = Some(end);
                        let headers = String::from_utf8_lossy(&data[..pos]);
                        for line in headers.lines() {
                            if let Some((k, v)) = line.split_once(':') {
                                if k.trim().eq_ignore_ascii_case("content-length") {
                                    content_length = v.trim().parse::<usize>().unwrap_or(0);
                                }
                            }
                        }
                    }
                }
            }
            Err(_) => break,
        }
    }

    let start = header_end?;
    let body_bytes = if content_length > 0 && data.len() >= start + content_length {
        &data[start..start + content_length]
    } else {
        &data[start..]
    };
    let body = String::from_utf8_lossy(body_bytes).trim().to_string();
    if body.is_empty() {
        None
    } else {
        Some(body)
    }
}

fn emit_auto_clip(
    app: &AppHandle,
    game_name: String,
    trigger_label: String,
    delay_ms: u64,
    until: Option<SystemTime>,
) {
    let app_clone = app.clone();
    std::thread::spawn(move || {
        if delay_ms > 0 {
            std::thread::sleep(Duration::from_millis(delay_ms));
        }
        save_auto_clip_now(&app_clone, game_name, trigger_label, None, until);
    });
}

/// Saves an auto-clip covering `from..until` (None: the usual clip length up
/// to now) and announces it. Returns the saved clip.
/// Auto-clips are still being tuned: only for testers on the Dev update
/// channel. Stable keeps the replay, manual clips and bookmarks.
pub fn auto_clips_allowed(settings: &crate::models::AppSettings) -> bool {
    settings.update_channel == "dev"
}

fn save_auto_clip_now(
    app: &AppHandle,
    game_name: String,
    trigger_label: String,
    from: Option<SystemTime>,
    until: Option<SystemTime>,
) -> Option<crate::models::CaptureItem> {
    let settings = load_settings(app);
    if !auto_clips_allowed(&settings) {
        return None;
    }
    let sound = settings.capture.sound_feedback;
    match save_replay_clip_with_meta(app, Some(game_name.clone()), true, Some(trigger_label.clone()), from, until) {
        Ok(item) => {
            if sound {
                overlay::play_chime("clip");
            }
            overlay::show_overlay_notification(app, "autoclip", format!("Auto-Clip · {trigger_label}"), game_name.clone());
            let _ = app.emit("capture-created", item.clone());
            let _ = app.emit(
                "capture-notice",
                NoticePayload {
                    message: format!("Auto-Clip ({trigger_label}) · {game_name}"),
                    kind: "clip".to_string(),
                    play_sound: false,
                },
            );
            Some(item)
        }
        Err(err) => {
            record_engine_event(crate::tr!("Auto-clip ignoré : {err}", "Auto-clip skipped: {err}"));
            None
        }
    }
}

/// An auto-clip waiting for the action to settle.
struct PendingAutoClip {
    game: String,
    label: String,
    priority: u32,
    /// Saved only if `priority` reaches this (e.g. a lone kill waits for a second one).
    min_priority: u32,
    first_at: Instant,
    due_at: Instant,
    /// When the action happened and how long to keep after it: the clip ends there.
    clip_end: SystemTime,
}

static PENDING_AUTO_CLIP: Mutex<Option<PendingAutoClip>> = Mutex::new(None);

/// Longest a chain of events may push the save back, so the first event of
/// the chain is still inside the replay window.
const AUTO_CLIP_MAX_CHAIN: Duration = Duration::from_secs(10);

/// Medal-style auto-clip: an event opens a short window, events landing in it
/// extend it and upgrade the label (Double → Triple → Quad Kill), and a single
/// clip named after the best moment is saved once the action has settled.
/// `post_roll` is how long to keep recording after this event.
#[allow(clippy::too_many_arguments)]
fn request_auto_clip(
    app: &AppHandle,
    cooldown_guard: &CooldownGuard,
    cooldown_secs: u64,
    game: String,
    label: String,
    priority: u32,
    min_priority: u32,
    post_roll: Duration,
    event_at: SystemTime,
) {
    let settings = load_settings(app);
    if !settings.capture.clips_enabled || !auto_clips_allowed(&settings) {
        return;
    }
    // The marker goes where the event happened (not at a fixed spot near the
    // end of the clip); a banner read on several frames in a row gets one.
    {
        static LAST_MARKER: Mutex<Option<(String, SystemTime)>> = Mutex::new(None);
        let mut last = LAST_MARKER.lock().unwrap_or_else(|e| e.into_inner());
        let repeat = last.as_ref().is_some_and(|(l, t)| {
            *l == label && event_at.duration_since(*t).unwrap_or_else(|e| e.duration()) < Duration::from_secs(6)
        });
        if !repeat {
            crate::capture::add_event_marker(app, &label, event_at);
            *last = Some((label.clone(), event_at));
        }
    }
    let now = Instant::now();
    let clip_end = event_at + post_roll.max(Duration::from_secs(3));
    let mut slot = PENDING_AUTO_CLIP.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(p) = slot.as_mut() {
        if p.game == game {
            extend_pending_clip(p, now, label, priority, min_priority, post_roll);
            p.clip_end = p.clip_end.max(clip_end);
        }
        return;
    }
    *slot = Some(PendingAutoClip {
        game,
        label,
        priority,
        min_priority,
        first_at: now,
        due_at: now + post_roll,
        clip_end,
    });
    drop(slot);

    let app = app.clone();
    let cooldown_guard = Arc::clone(cooldown_guard);
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(250));
        let mut slot = PENDING_AUTO_CLIP.lock().unwrap_or_else(|e| e.into_inner());
        if slot.as_ref().is_some_and(|p| Instant::now() < p.due_at) {
            continue;
        }
        let Some(p) = slot.take() else { return };
        drop(slot);
        // Detected too late (slow OCR): the action has left the buffer, and a
        // clip of whatever came after would look random.
        let window = Duration::from_secs(crate::capture::buffer_secs(load_settings(&app).capture.replay_duration) as u64);
        let too_late = p.clip_end.elapsed().map(|age| age + Duration::from_secs(4) > window).unwrap_or(false);
        if too_late {
            record_engine_event(crate::tr!(
                "Auto-clip ignoré : action détectée trop tard ({})",
                "Auto-clip skipped: action detected too late ({})",
                p.label
            ));
        } else if p.priority >= p.min_priority
            && get_replay_status(&app).active
            && try_claim_cooldown(&cooldown_guard, cooldown_secs)
        {
            emit_auto_clip(&app, p.game, p.label, 0, Some(p.clip_end));
        }
        return;
    });
}

/// Folds a new event into the pending clip: later save (capped by
/// AUTO_CLIP_MAX_CHAIN after the first event) and the best label wins.
fn extend_pending_clip(
    p: &mut PendingAutoClip,
    now: Instant,
    label: String,
    priority: u32,
    min_priority: u32,
    post_roll: Duration,
) {
    p.due_at = p.due_at.max((now + post_roll).min(p.first_at + AUTO_CLIP_MAX_CHAIN));
    if priority >= p.priority {
        p.priority = priority;
        p.label = label;
    }
    p.min_priority = p.min_priority.min(min_priority);
}

fn kill_chain_label(kills: u64) -> String {
    match kills {
        0 | 1 => "Kill".to_string(),
        2 => "Double Kill".to_string(),
        3 => "Triple Kill".to_string(),
        4 => "Quad Kill".to_string(),
        5 => "ACE".to_string(),
        k => format!("{k} Kills"),
    }
}

fn start_cs2_gsi_listener(app: AppHandle, cooldown_guard: CooldownGuard) {
    std::thread::spawn(move || {
        let Ok(listener) = TcpListener::bind("127.0.0.1:47892") else {
            return;
        };
        let mut round = Cs2Round::default();

        for stream in listener.incoming().flatten() {
            let mut stream = stream;
            let _ = stream.set_read_timeout(Some(Duration::from_millis(1200)));

            let body_opt = read_http_post_body(&mut stream);
            let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n");

            let Some(body) = body_opt else {
                continue;
            };
            let settings = load_settings(&app);
            if !settings.capture.auto_clip_cs2_gsi {
                continue;
            }
            let Ok(json) = serde_json::from_str::<serde_json::Value>(&body) else {
                continue;
            };
            let min_kills = settings.capture.valorant_min_kills.max(2);
            let kills_before = round.kill_times.len();
            let clip = round.update(&json, SystemTime::now(), min_kills);
            for t in round.kill_times.iter().skip(kills_before) {
                crate::capture::add_event_marker(&app, "Kill", *t);
            }
            if let Some(clip) = clip {
                if get_replay_status(&app).active {
                    let (label, from, until) = clip;
                    *cooldown_guard.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
                    let app = app.clone();
                    // Wait until the end of the clip is recorded.
                    std::thread::spawn(move || {
                        let wait = (until + Duration::from_secs(4)).duration_since(SystemTime::now()).unwrap_or_default();
                        std::thread::sleep(wait);
                        save_auto_clip_now(&app, "Counter-Strike 2".to_string(), label, Some(from), Some(until));
                    });
                }
            }
        }
    });
}

/// One CS2 round as seen through Game State Integration: the local player's
/// kills, headshots and special kills, saved as one clip when the round ends
/// (Medal-style: 3K, 4K, ACE, Knife, Zeus, One Tap, Collateral).
#[derive(Default)]
struct Cs2Round {
    number: u64,
    kills: u64,
    headshots: u64,
    kill_times: Vec<SystemTime>,
    specials: Vec<&'static str>,
    /// Active weapon and its ammo in the previous update, and when it last changed.
    ammo: Option<(String, i64)>,
    last_shot: Option<SystemTime>,
    saved: bool,
}

impl Cs2Round {
    fn active_weapon(json: &serde_json::Value) -> Option<(String, i64)> {
        let weapons = json.get("player")?.get("weapons")?.as_object()?;
        weapons.values().find(|w| w.get("state").and_then(|s| s.as_str()) == Some("active")).map(|w| {
            (
                w.get("name").and_then(|n| n.as_str()).unwrap_or_default().to_string(),
                w.get("ammo_clip").and_then(|a| a.as_i64()).unwrap_or(-1),
            )
        })
    }

    /// Feeds one GSI update; returns a clip (label, from, until) when a round worth it ends.
    fn update(&mut self, json: &serde_json::Value, now: SystemTime, min_kills: u32) -> Option<(String, SystemTime, SystemTime)> {
        // Only the local player, never a teammate spectated while dead, and only live play.
        let provider = json.get("provider").and_then(|p| p.get("steamid")).and_then(|s| s.as_str());
        let player = json.get("player").and_then(|p| p.get("steamid")).and_then(|s| s.as_str());
        let phase = json.get("map").and_then(|m| m.get("phase")).and_then(|s| s.as_str()).unwrap_or("live");
        let round_phase = json.get("round").and_then(|r| r.get("phase")).and_then(|s| s.as_str()).unwrap_or("");
        let number = json.get("map").and_then(|m| m.get("round")).and_then(|r| r.as_u64()).unwrap_or(self.number);

        let mut out = None;
        // Round over (or a new one started): close this one.
        if number != self.number || round_phase == "over" || phase == "gameover" {
            out = self.finish(min_kills);
            if number != self.number {
                *self = Cs2Round { number, ..Default::default() };
            }
        }
        if provider.is_some() && player.is_some() && provider != player {
            return out;
        }
        if phase != "live" || round_phase == "freezetime" {
            return out;
        }

        let state = json.get("player").and_then(|p| p.get("state"));
        let kills = state.and_then(|s| s.get("round_kills")).and_then(|k| k.as_u64()).unwrap_or(self.kills);
        let hs = state.and_then(|s| s.get("round_killhs")).and_then(|k| k.as_u64()).unwrap_or(self.headshots);
        let weapon = Self::active_weapon(json);
        let ammo_drop = match (&self.ammo, &weapon) {
            (Some((pw, pa)), Some((w, a))) if pw == w && *pa >= 0 && *a >= 0 => pa - a,
            _ => 0,
        };
        let previous_shot = self.last_shot;
        if ammo_drop > 0 {
            self.last_shot = Some(now);
        }

        if kills > self.kills {
            let new = kills - self.kills;
            let new_hs = hs.saturating_sub(self.headshots);
            let name = weapon.as_ref().map(|(w, _)| w.as_str()).unwrap_or("");
            if name.contains("knife") || name.contains("bayonet") {
                self.specials.push("Knife");
            } else if name.contains("taser") {
                self.specials.push("Zeus");
            } else if new >= 2 && ammo_drop == 1 {
                self.specials.push("Collateral");
            } else if new == 1 && new_hs == 1 && ammo_drop == 1 && previous_shot.is_none_or(|t| now.duration_since(t).unwrap_or_default() >= Duration::from_millis(600)) {
                self.specials.push("One Tap");
            }
            for _ in 0..new {
                self.kill_times.push(now);
            }
            self.kills = kills;
            self.saved = false;
            // An ACE can't grow: save it now.
            if kills >= 5 {
                out = out.or_else(|| self.finish(min_kills));
            }
        }
        self.headshots = hs;
        self.ammo = weapon;
        out
    }

    fn finish(&mut self, min_kills: u32) -> Option<(String, SystemTime, SystemTime)> {
        if self.saved || self.kill_times.is_empty() {
            return None;
        }
        let multi = match self.kills {
            0 | 1 => None,
            k if k >= 5 => Some("ACE".to_string()),
            k => Some(format!("{k}K")),
        };
        let multi = multi.filter(|_| self.kills as u32 >= min_kills || self.kills >= 5);
        let mut parts: Vec<String> = multi.into_iter().collect();
        for s in &self.specials {
            if !parts.iter().any(|p| p == s) {
                parts.push(s.to_string());
            }
        }
        if parts.is_empty() {
            return None;
        }
        if self.headshots >= 2 && self.headshots == self.kills {
            parts.push("All Headshots".to_string());
        }
        self.saved = true;
        let first = *self.kill_times.first()?;
        let last = *self.kill_times.last()?;
        Some((parts.join(" · "), first - Duration::from_secs(10), last + Duration::from_secs(4)))
    }
}

fn start_dota2_gsi_listener(app: AppHandle, cooldown_guard: CooldownGuard) {
    std::thread::spawn(move || {
        let Ok(listener) = TcpListener::bind("127.0.0.1:47893") else {
            return;
        };

        let mut prev_kills: Option<u64> = None;
        let mut recent_kill_times: Vec<Instant> = Vec::new();
        let mut last_streak: u64 = 0;

        for stream in listener.incoming().flatten() {
            let mut stream = stream;
            let _ = stream.set_read_timeout(Some(Duration::from_millis(1200)));

            let body_opt = read_http_post_body(&mut stream);
            let _ = stream.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n");

            let Some(body) = body_opt else {
                continue;
            };

            let settings = load_settings(&app);
            if !settings.capture.auto_clip_dota2_gsi {
                continue;
            }

            let Ok(json) = serde_json::from_str::<serde_json::Value>(&body) else {
                continue;
            };

            let provider_id = json
                .get("provider")
                .and_then(|p| p.get("steamid"))
                .and_then(|s| s.as_str());
            let player_id = json
                .get("player")
                .and_then(|p| p.get("steamid"))
                .and_then(|s| s.as_str());
            if let (Some(prov), Some(pl)) = (provider_id, player_id) {
                if prov != pl {
                    continue;
                }
            }

            let Some(player) = json.get("player") else {
                continue;
            };
            let kills = player.get("kills").and_then(|v| v.as_u64()).unwrap_or(0);
            let streak = player
                .get("kill_streak")
                .and_then(|v| v.as_u64())
                .unwrap_or(0);

            if let Some(pk) = prev_kills {
                if kills < pk {
                    // New match started
                    recent_kill_times.clear();
                    last_streak = 0;
                } else if kills > pk {
                    let delta = (kills - pk) as usize;
                    let now = Instant::now();
                    for _ in 0..delta {
                        recent_kill_times.push(now);
                    }
                    recent_kill_times
                        .retain(|t| t.elapsed() <= Duration::from_secs(14));

                    let chain = recent_kill_times.len() as u32;
                    let mut trigger: (String, u32) = match chain {
                        5.. => ("Rampage".to_string(), chain),
                        4 => ("Ultra Kill".to_string(), 4),
                        3 => ("Triple Kill".to_string(), 3),
                        2 => ("Double Kill".to_string(), 2),
                        _ => ("Kill".to_string(), 1),
                    };
                    if chain < 2 && streak > last_streak {
                        let streak_label = match streak {
                            6 => Some("Monster Kill"),
                            8 => Some("Godlike"),
                            10.. => Some("Beyond Godlike"),
                            _ => None,
                        };
                        if let Some(l) = streak_label {
                            trigger = (l.to_string(), 2);
                        }
                    }
                    last_streak = streak;

                    if get_replay_status(&app).active {
                        request_auto_clip(
                            &app,
                            &cooldown_guard,
                            settings.capture.auto_clip_cooldown_secs.max(10) as u64,
                            "Dota 2".to_string(),
                            trigger.0,
                            trigger.1,
                            2,
                            Duration::from_millis(4000),
                            SystemTime::now(),
                        );
                    }
                }
            }
            prev_kills = Some(kills);
        }
    });
}

/// At startup: CS2 auto-clips on (once, like Medal), and Kuro's GSI config
/// kept up to date in the game folder (official Valve integration, VAC-safe).
pub fn ensure_cs2_gsi(app: &AppHandle) {
    let mut settings = load_settings(app);
    if !settings.capture.cs2_auto_enabled_once {
        settings.capture.cs2_auto_enabled_once = true;
        settings.capture.auto_clip_cs2_gsi = true;
        let _ = crate::storage::save_settings_to_disk(app, &settings);
    }
    if settings.capture.auto_clip_cs2_gsi {
        let _ = install_cs2_gsi_config();
    }
}

pub fn install_cs2_gsi_config() -> Result<String, String> {
    let cs2_dir = scan_steam_games()
        .into_iter()
        .find(|g| g.id == "730")
        .and_then(|g| g.install_dir)
        .ok_or_else(|| crate::tr!("Counter-Strike 2 (AppID 730) non détecté localement", "Counter-Strike 2 (AppID 730) is not installed"))?;

    let cfg_dir = PathBuf::from(&cs2_dir).join("game").join("csgo").join("cfg");
    if !cfg_dir.exists() {
        return Err(crate::tr!("Dossier game/csgo/cfg introuvable pour CS2", "CS2's game/csgo/cfg folder was not found"));
    }

    let cfg_path = cfg_dir.join("gamestate_integration_steamlauncher.cfg");
    let content = r#""SteamLauncher Auto-Clip"
{
    "uri" "http://127.0.0.1:47892"
    "timeout" "5.0"
    "buffer" "0.05"
    "throttle" "0.05"
    "heartbeat" "30.0"
    "data"
    {
        "provider" "1"
        "map" "1"
        "round" "1"
        "player_id" "1"
        "player_state" "1"
        "player_weapons" "1"
        "player_match_stats" "1"
    }
}
"#;
    fs::write(&cfg_path, content)
        .map_err(|e| crate::tr!("Impossible d'écrire la config GSI: {e}", "Couldn't write the GSI config: {e}"))?;
    Ok(cfg_path.to_string_lossy().to_string())
}

pub fn install_dota2_gsi_config() -> Result<String, String> {
    let dota_dir = scan_steam_games()
        .into_iter()
        .find(|g| g.id == "570")
        .and_then(|g| g.install_dir)
        .ok_or_else(|| crate::tr!("Dota 2 (AppID 570) non détecté localement", "Dota 2 (AppID 570) is not installed"))?;

    let cfg_dir = PathBuf::from(&dota_dir)
        .join("game")
        .join("dota")
        .join("cfg")
        .join("gamestate_integration");
    fs::create_dir_all(&cfg_dir)
        .map_err(|e| crate::tr!("Impossible de créer le dossier gamestate_integration: {e}", "Couldn't create the gamestate_integration folder: {e}"))?;

    let cfg_path = cfg_dir.join("gamestate_integration_steamlauncher.cfg");
    let content = r#""SteamLauncher Dota 2 Auto-Clip"
{
    "uri" "http://127.0.0.1:47893"
    "timeout" "5.0"
    "buffer" "0.1"
    "throttle" "0.5"
    "heartbeat" "30.0"
    "data"
    {
        "provider" "1"
        "map" "1"
        "player" "1"
    }
}
"#;
    fs::write(&cfg_path, content)
        .map_err(|e| crate::tr!("Impossible d'écrire la config GSI Dota 2: {e}", "Couldn't write the Dota 2 GSI config: {e}"))?;
    Ok(cfg_path.to_string_lossy().to_string())
}

fn name_matches_local_player(candidate: &str, active_player: Option<&str>) -> bool {
    let Some(local) = active_player else {
        // Fallback safely to false if active player name hasn't loaded yet
        return false;
    };
    let cand = candidate.trim();
    if cand.is_empty() {
        return false;
    }
    let local_base = local.split('#').next().unwrap_or(local).trim();
    cand.eq_ignore_ascii_case(local) || cand.eq_ignore_ascii_case(local_base)
}

/// Newest highlight involving the local player since the last poll, with its
/// priority (a Pentakill beats the Double Kill that preceded it).
fn poll_lol_live_events(
    seen_events: &mut HashSet<u64>,
    active_player_cache: &mut Option<String>,
) -> Option<(String, u32)> {
    let client = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_millis(900))
        .build()
        .ok()?;

    if active_player_cache.is_none() {
        let fetched_name: Option<String> = tauri::async_runtime::block_on(async {
            let resp = client
                .get("https://127.0.0.1:2999/liveclientdata/activeplayername")
                .send()
                .await
                .ok()?;
            if !resp.status().is_success() {
                return None;
            }
            resp.json::<String>().await.ok()
        });
        if let Some(name) = fetched_name.filter(|s| !s.trim().is_empty()) {
            *active_player_cache = Some(name);
        }
    }

    let json: serde_json::Value = tauri::async_runtime::block_on(async {
        let resp = client
            .get("https://127.0.0.1:2999/liveclientdata/eventdata")
            .send()
            .await
            .ok()?;
        if !resp.status().is_success() {
            return None;
        }
        resp.json::<serde_json::Value>().await.ok()
    })?;

    let events = json.get("Events")?.as_array()?;
    let initial_seed = seen_events.is_empty();
    let mut trigger: Option<(String, u32)> = None;
    let mut keep = |label: String, priority: u32| {
        if trigger.as_ref().is_none_or(|(_, p)| priority >= *p) {
            trigger = Some((label, priority));
        }
    };
    let local_name = active_player_cache.as_deref();

    for ev in events {
        let Some(eid) = ev.get("EventID").and_then(|v| v.as_u64()) else {
            continue;
        };
        if !seen_events.insert(eid) || initial_seed {
            continue;
        }

        let name = ev.get("EventName").and_then(|v| v.as_str()).unwrap_or("");
        let killer = ev.get("KillerName").and_then(|v| v.as_str()).unwrap_or("");
        let recipient = ev.get("Recipient").and_then(|v| v.as_str()).unwrap_or("");
        let assisted = ev
            .get("Assisters")
            .and_then(|a| a.as_array())
            .map(|arr| {
                arr.iter().any(|x| {
                    x.as_str()
                        .map(|s| name_matches_local_player(s, local_name))
                        .unwrap_or(false)
                })
            })
            .unwrap_or(false);

        match name {
            "Multikill" => {
                if name_matches_local_player(killer, local_name) {
                    let streak = ev.get("KillStreak").and_then(|v| v.as_u64()).unwrap_or(2);
                    let label = match streak {
                        2 => "Double Kill".to_string(),
                        3 => "Triple Kill".to_string(),
                        4 => "Quadra Kill".to_string(),
                        5 => "Pentakill".to_string(),
                        k => format!("{k} Kills"),
                    };
                    keep(label, streak as u32);
                }
            }
            "FirstBlood" => {
                if name_matches_local_player(recipient, local_name)
                    || name_matches_local_player(killer, local_name)
                {
                    keep("First Blood".to_string(), 2);
                }
            }
            "BaronKill" => {
                if name_matches_local_player(killer, local_name) || assisted {
                    keep("Baron Nashor".to_string(), 2);
                }
            }
            "DragonKill" => {
                if name_matches_local_player(killer, local_name) || assisted {
                    keep("Dragon".to_string(), 1);
                }
            }
            "Ace" => {
                keep("ACE".to_string(), 3);
            }
            _ => {}
        }
    }
    trigger
}

/// Kills detected in the current match (VALORANT kill feed), for the recap.
static MATCH_KILLS: AtomicU32 = AtomicU32::new(0);

/// VALORANT's log is being followed: rounds are known (see valorant::LogTail).
static VALORANT_ROUNDS: AtomicBool = AtomicBool::new(false);
/// Bumped at each round end; the OCR worker saves the round's streak then.
static VALORANT_ROUND_SEQ: AtomicU32 = AtomicU32::new(0);
/// Start of the current buy phase and of the current fight, from the log.
static VALORANT_PHASE: Mutex<(Option<SystemTime>, Option<SystemTime>)> = Mutex::new((None, None));

/// A thresholded kill-feed image worth reading: not blank (white, ~3 KB as
/// PNG) and not the same picture as the last one in this slot.
fn feed_image_changed(last: &mut HashMap<usize, u64>, slot: usize, path: &Path) -> bool {
    use std::hash::{Hash, Hasher};
    let Ok(bytes) = fs::read(path) else { return false };
    if bytes.len() < 4096 {
        return false;
    }
    let mut h = std::collections::hash_map::DefaultHasher::new();
    bytes.hash(&mut h);
    let hash = h.finish();
    last.insert(slot, hash) != Some(hash)
}

/// Clips saved live during the current VALORANT match: (path, from, until).
static VALORANT_LIVE_CLIPS: Mutex<Vec<(String, SystemTime, SystemTime)>> = Mutex::new(Vec::new());
/// When each kill was read live: lines Riot's match clock up with this PC's.
static VALORANT_LIVE_KILLS: Mutex<Vec<SystemTime>> = Mutex::new(Vec::new());
/// Match over: check its clips against Riot's record of it from this moment.
static VALORANT_RECONCILE_AT: Mutex<Option<Instant>> = Mutex::new(None);
static VALORANT_LAST_RECONCILED: Mutex<String> = Mutex::new(String::new());

/// After a VALORANT match: Riot's record of every kill (the ground truth)
/// removes clips with no real kill, renames wrong ones, and cuts the rounds
/// the live detection missed (the buffer keeps the whole match).
fn reconcile_valorant_match(app: &AppHandle) {
    let started = Instant::now();
    let record = loop {
        let found = tauri::async_runtime::block_on(crate::valorant::last_match_record());
        let fresh = found.as_ref().is_some_and(|r| {
            *VALORANT_LAST_RECONCILED.lock().unwrap_or_else(|e| e.into_inner()) != r.id
                && r.start.is_some_and(|t| t.elapsed().map(|d| d < Duration::from_secs(3 * 3600)).unwrap_or(true))
        });
        if fresh {
            break found;
        }
        // Riot publishes the record within a minute or two of the end.
        if started.elapsed() > Duration::from_secs(300) {
            record_engine_event(crate::tr!(
                "VALORANT : relevé de la partie indisponible, clips non vérifiés",
                "VALORANT: match record unavailable, clips not verified"
            ));
            return;
        }
        std::thread::sleep(Duration::from_secs(20));
    };
    let Some(record) = record else { return };
    *VALORANT_LAST_RECONCILED.lock().unwrap_or_else(|e| e.into_inner()) = record.id.clone();

    // Riot's clock vs this PC's, from the kills read live. Unsure: change nothing
    // (a wrong shift would delete good clips and cut the wrong moments).
    let live = std::mem::take(&mut *VALORANT_LIVE_KILLS.lock().unwrap_or_else(|e| e.into_inner()));
    let riot_times: Vec<SystemTime> = record.kills.iter().map(|k| k.at).collect();
    let Some(offset) = crate::valorant::align_match_clock(&live, &riot_times) else {
        std::mem::take(&mut *VALORANT_LIVE_CLIPS.lock().unwrap_or_else(|e| e.into_inner()));
        let line = format!(
            "VALORANT | Riot record {} | {} kills, {} read live: clocks not aligned, clips kept as they are",
            record.id,
            record.kills.len(),
            live.len()
        );
        record_engine_event(line.clone());
        if let Ok(dir) = buffer_dir(app) {
            ocr_debug_log(&dir.join(".ocr"), &line);
        }
        return;
    };
    let shift = |t: SystemTime| if offset >= 0 { t + Duration::from_millis(offset as u64) } else { t - Duration::from_millis(offset.unsigned_abs()) };
    let kills: Vec<SystemTime> = record.kills.iter().map(|k| shift(k.at)).collect();

    let capture = load_settings(app).capture;
    let min = if capture.auto_clip_single_kills { 1 } else { capture.valorant_min_kills.max(2) };
    let highlights: Vec<(SystemTime, SystemTime, u32)> =
        record.round_highlights(min).into_iter().map(|(a, b, n)| (shift(a), shift(b), n)).collect();

    let clips = std::mem::take(&mut *VALORANT_LIVE_CLIPS.lock().unwrap_or_else(|e| e.into_inner()));
    let (mut removed, mut renamed, mut added) = (0, 0, 0);
    let mut kept: Vec<(String, SystemTime, SystemTime)> = Vec::new();
    for (path, from, until) in clips {
        let real = kills.iter().any(|k| *k + Duration::from_secs(2) >= from && *k <= until + Duration::from_secs(2));
        if !real {
            if crate::capture::delete_capture(app, path.clone()).is_ok() {
                let _ = app.emit("capture-deleted", path);
                removed += 1;
            }
        } else {
            kept.push((path, from, until));
        }
    }
    for (first, last, n) in highlights {
        let label = kill_chain_label(n as u64);
        let overlap = kept.iter().position(|(_, f, u)| *f <= last + Duration::from_secs(2) && first <= *u + Duration::from_secs(2));
        if let Some(i) = overlap {
            let (path, f, u) = &kept[i];
            // The live clip already holds every kill of the round: just name it right.
            if *f <= first && last + Duration::from_secs(1) <= *u {
                crate::capture::set_clip_label(app, path, &label);
                renamed += 1;
                continue;
            }
        }
        for k in kills.iter().filter(|k| **k >= first && **k <= last) {
            crate::capture::add_event_marker(app, "Kill", *k);
        }
        if save_auto_clip_now(app, "VALORANT".to_string(), label, Some(first - Duration::from_secs(10)), Some(last + Duration::from_secs(5))).is_some() {
            added += 1;
            // It replaces the live clip that missed some kills of the round.
            if let Some(i) = overlap {
                let (path, _, _) = kept.remove(i);
                if crate::capture::delete_capture(app, path.clone()).is_ok() {
                    let _ = app.emit("capture-deleted", path);
                    removed += 1;
                }
            }
        }
    }
    let line = format!(
        "VALORANT | Riot record {} | {} kills (clock offset {} ms) | clips removed {removed}, checked {renamed}, added {added}",
        record.id,
        record.kills.len(),
        offset
    );
    record_engine_event(line.clone());
    if let Ok(dir) = buffer_dir(app) {
        ocr_debug_log(&dir.join(".ocr"), &line);
    }
}

/// A segment recorded during the buy phase: no kill can be in it.
fn valorant_buy_phase_at(t: SystemTime) -> bool {
    let (buy, combat) = *VALORANT_PHASE.lock().unwrap_or_else(|e| e.into_inner());
    match (buy, combat) {
        (Some(b), c) if c.is_none_or(|c| b > c) => t > b + Duration::from_secs(1),
        _ => false,
    }
}

fn follow_valorant_log(tail: &mut crate::valorant::LogTail) {
    use crate::valorant::LogEvent;
    for (event, at) in tail.poll() {
        let at = at.unwrap_or_else(SystemTime::now);
        let mut phase = VALORANT_PHASE.lock().unwrap_or_else(|e| e.into_inner());
        match event {
            LogEvent::MatchStart => {
                *phase = (Some(at), None);
                VALORANT_LIVE_CLIPS.lock().unwrap_or_else(|e| e.into_inner()).clear();
                VALORANT_LIVE_KILLS.lock().unwrap_or_else(|e| e.into_inner()).clear();
            }
            LogEvent::CombatStart => phase.1 = Some(at),
            LogEvent::RoundEnd(_) => {
                phase.0 = Some(at);
                VALORANT_ROUND_SEQ.fetch_add(1, Ordering::SeqCst);
            }
            LogEvent::MatchEnd => {
                *phase = (None, None);
                VALORANT_ROUND_SEQ.fetch_add(1, Ordering::SeqCst);
                *VALORANT_RECONCILE_AT.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
            }
        }
    }
}

/// Replay buffer length wanted by the game being played (0 = the usual).
fn ensure_buffer_override(app: &AppHandle, secs: u32, current: &mut u32) {
    if *current == secs {
        return;
    }
    *current = secs;
    crate::capture::set_buffer_override(secs);
    if get_replay_status(app).active {
        stop_replay_buffer_process();
        let _ = start_replay_buffer(app);
        let _ = app.emit("replay-status-changed", get_replay_status(app));
    }
}

/// Appends one line to `.ocr/ocr.log` (what each scanned segment read), so a
/// missed auto-clip can be explained. Trimmed past 512 KB.
fn ocr_debug_log(dir: &Path, line: &str) {
    let path = dir.join("ocr.log");
    if fs::metadata(&path).map(|m| m.len() > 512 * 1024).unwrap_or(false) {
        let _ = fs::remove_file(&path);
    }
    if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(&path) {
        let _ = writeln!(f, "{} {line}", today_ymd_hms());
    }
}

fn today_ymd_hms() -> String {
    let (date, hhmm) = current_local_date_time();
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() % 60).unwrap_or(0);
    format!("{date} {hhmm}:{secs:02}")
}

/// Game being scanned by the native screen probe (set by the watcher loop
/// while a game is focused and in a match): name and auto-clip cooldown.
static PROBE_TARGET: Mutex<Option<(String, u64)>> = Mutex::new(None);
/// The probe read a frame recently: the watcher stops sending segments to OCR.
static PROBE_HEALTHY: AtomicBool = AtomicBool::new(false);

/// HUD region holding banners / pop-ups, per game (fractions of the screen).
fn hud_roi(game: &str) -> crate::screen_probe::Roi {
    use crate::screen_probe::Roi;
    let g = game.to_ascii_lowercase();
    if g.contains("overwatch") {
        Roi { x: 0.14, y: 0.12, w: 0.72, h: 0.76 }
    } else if g.contains("valorant") {
        Roi { x: 0.15, y: 0.06, w: 0.70, h: 0.52 }
    } else {
        Roi { x: 0.13, y: 0.12, w: 0.74, h: 0.66 }
    }
}

/// VALORANT's top-right kill feed.
const FEED_ROI: crate::screen_probe::Roi = crate::screen_probe::Roi { x: 0.68, y: 0.07, w: 0.32, h: 0.24 };

/// What was read on screen at one moment, from the probe or a recorded segment.
struct Seen {
    game: String,
    /// When it was on screen.
    at: SystemTime,
    /// VALORANT kill feed: the player's victims (None when not read).
    feed_victims: Option<Vec<String>>,
    hud_texts: Vec<String>,
    cooldown_secs: u64,
    /// What OCR read in the kill feed (debug log).
    feed_text: String,
}

/// Kill feeds, streaks and banners across scans: turns what was read into clips.
#[derive(Default)]
struct Detector {
    feed: crate::valorant::KillFeedTracker,
    streaks: crate::valorant::StreakTracker,
    streak_game: String,
    ow_feed: crate::valorant::KillFeedTracker,
    ow_streak: crate::valorant::StreakTracker,
    /// Every name read in the kill feed and when it first showed (last 6 s).
    feed_names: Vec<(String, SystemTime)>,
    /// Game whose elimination pop-ups build `ow_streak` (Overwatch, Apex, THE FINALS).
    popup_game: String,
    single_kills: bool,
    round_seq: u32,
}

impl Detector {
    /// Settings, round ends, and streaks that are due (every tick).
    fn tick(&mut self, app: &AppHandle, cooldown_guard: &CooldownGuard) {
        self.streaks.rounds = VALORANT_ROUNDS.load(Ordering::SeqCst);
        let capture = load_settings(app).capture;
        self.single_kills = capture.auto_clip_single_kills;
        self.streaks.min_kills = if self.single_kills { 1 } else { capture.valorant_min_kills };
        self.ow_streak.min_kills = if self.single_kills { 1 } else { 2 };
        // Round over (from the game's log): save its streak now.
        let seq = VALORANT_ROUND_SEQ.load(Ordering::SeqCst);
        if seq != self.round_seq {
            self.round_seq = seq;
            self.streaks.end_round();
        }
        let game = self.streak_game.clone();
        save_due_streak(app, cooldown_guard, &mut self.streaks, &game);
        let popup_game = if self.popup_game.is_empty() { "Overwatch".to_string() } else { self.popup_game.clone() };
        save_due_streak(app, cooldown_guard, &mut self.ow_streak, &popup_game);
    }

    /// Returns the new kills found and the banner read (for the debug log).
    fn process(&mut self, app: &AppHandle, cooldown_guard: &CooldownGuard, seen: Seen) -> (u32, Option<String>) {
        let is_overwatch = ocr::has_elimination_popups(&seen.game);
        let mut trigger: Option<String> = None;
        let mut hud_victims: Vec<String> = Vec::new();
        for txt in &seen.hud_texts {
            if is_overwatch {
                hud_victims.extend(ocr::elimination_victims(txt));
            }
            if trigger.is_none() {
                trigger = ocr::match_highlight_keyword(&seen.game, txt);
            }
        }
        let now = Instant::now();
        let age = seen.at.elapsed().unwrap_or_default();
        let at = now.checked_sub(age).unwrap_or(now);

        let mut new_kills = 0;
        let mut kill_times: Vec<SystemTime> = Vec::new();
        if seen.feed_victims.is_some() {
            self.feed_names.retain(|(_, t)| seen.at.duration_since(*t).unwrap_or_default() < Duration::from_secs(6));
            for word in seen.feed_text.split_whitespace().filter(|w| w.chars().count() >= 3) {
                let word = word.to_lowercase();
                if !self.feed_names.iter().any(|(n, _)| *n == word) {
                    self.feed_names.push((word, seen.at));
                }
            }
        }
        if let Some(victims) = &seen.feed_victims {
            let fresh = self.feed.new_victims(victims, at);
            new_kills = fresh.len() as u32;
            if new_kills > 0 {
                MATCH_KILLS.fetch_add(new_kills, Ordering::Relaxed);
                for v in &fresh {
                    // The victim often shows a moment before the player's name is read.
                    let t = self
                        .feed_names
                        .iter()
                        .filter(|(n, _)| crate::valorant::same_name(n, v))
                        .map(|(_, t)| *t)
                        .min()
                        .unwrap_or(seen.at)
                        .min(seen.at);
                    kill_times.push(t);
                    crate::capture::add_event_marker(app, "Kill", t);
                    if seen.game.to_ascii_lowercase().contains("valorant") {
                        VALORANT_LIVE_KILLS.lock().unwrap_or_else(|e| e.into_inner()).push(t);
                    }
                }
            }
        }
        let shown = trigger.clone();
        if !get_replay_status(app).active {
            return (new_kills, shown);
        }
        // VALORANT: kills and kill banners build one streak, saved as one
        // clip once the fight / round is over (see save_due_streak).
        if seen.feed_victims.is_some() {
            self.streak_game = seen.game.clone();
            for t in &kill_times {
                self.streaks.add_kills(1, *t, now);
            }
            if let Some(banner) = trigger.as_deref() {
                self.streaks.add_banner(banner, seen.at, now);
            }
            let game = self.streak_game.clone();
            save_due_streak(app, cooldown_guard, &mut self.streaks, &game);
            return (new_kills, shown);
        }
        // Overwatch: each elimination pop-up (once per victim) builds a streak,
        // saved as one clip (Elimination, Double Kill…), like Medal's Final Blows.
        if is_overwatch {
            let new = self.ow_feed.new_kills(&hud_victims, at);
            for _ in 0..new {
                crate::capture::add_event_marker(app, "Elimination", seen.at);
            }
            self.popup_game = seen.game.clone();
            self.ow_streak.add_kills(new, seen.at, now);
            match trigger.as_deref() {
                // Play of the Game, a won match: their own clip.
                Some("POTG") | Some("Champion") | Some("Victory") | None => {}
                Some(banner) => {
                    self.ow_streak.add_banner(banner, seen.at, now);
                    trigger = None;
                }
            }
            save_due_streak(app, cooldown_guard, &mut self.ow_streak, &seen.game);
        }
        // VALORANT banners (Clutch, ACE…) also show for teammates: never a clip
        // on their own, only with the player's kills (handled above).
        if seen.game.to_ascii_lowercase().contains("valorant") {
            return (new_kills, shown);
        }
        if let Some(trigger) = trigger {
            request_auto_clip(app, cooldown_guard, seen.cooldown_secs, seen.game, trigger, 6, 1, Duration::from_millis(1500), seen.at);
        }
        (new_kills, shown)
    }
}

/// Native screen probe state inside the OCR worker (Windows).
#[derive(Default)]
struct ProbeState {
    #[cfg(target_os = "windows")]
    probe: Option<crate::screen_probe::Probe>,
    retry_at: Option<Instant>,
    last_frame: Option<Instant>,
    player: Option<(String, Option<String>, Instant)>,
    prev_feed: Option<crate::screen_probe::Gray>,
    last_hud: Option<Instant>,
}

impl ProbeState {
    /// The player's name in VALORANT, refreshed every 30 s.
    fn player(&mut self, game: &str) -> Option<String> {
        if !game.to_ascii_lowercase().contains("valorant") {
            return None;
        }
        let fresh = self.player.as_ref().is_some_and(|(g, _, t)| g == game && t.elapsed() < Duration::from_secs(30));
        if !fresh {
            self.player = Some((game.to_string(), crate::valorant::local_player().map(|(n, _)| n), Instant::now()));
        }
        self.player.as_ref().and_then(|(_, p, _)| p.clone())
    }

    /// One look at the screen (5 per second). None: nothing new to process.
    #[cfg(target_os = "windows")]
    fn scan(&mut self, game: &str, cooldown_secs: u64) -> Option<Seen> {
        use crate::screen_probe::{changed, contrast_gray, ink, upscale, white_text, Probe};
        if self.probe.is_none() {
            if self.retry_at.is_some_and(|t| Instant::now() < t) {
                return None;
            }
            match Probe::open() {
                Ok(p) => self.probe = Some(p),
                Err(_) => {
                    self.retry_at = Some(Instant::now() + Duration::from_secs(10));
                    return None;
                }
            }
        }
        let probe = self.probe.as_mut()?;
        if probe.refresh().is_err() {
            // Duplication lost (resolution change, secure desktop…): reopen later.
            self.probe = None;
            self.retry_at = Some(Instant::now() + Duration::from_secs(2));
            return None;
        }
        let now_sys = SystemTime::now();
        let player = self.player(game);
        let probe = self.probe.as_mut()?;

        // Kill feed, 5 per second; read only when it changed (and never in the buy phase).
        let mut feed_victims = None;
        let mut feed_text = String::new();
        if let Some(player) = player.as_deref() {
            let buy = VALORANT_ROUNDS.load(Ordering::SeqCst) && valorant_buy_phase_at(now_sys);
            if !buy {
                if let Ok(Some(img)) = probe.read(FEED_ROI) {
                    self.last_frame = Some(Instant::now());
                    let a = white_text(&img, 170);
                    let fresh = ink(&a) >= 40 && self.prev_feed.as_ref().is_none_or(|p| changed(p, &a) > 0.002);
                    if fresh {
                        let b = white_text(&img, 190);
                        let words_a = ocr::ocr_gray_words(&upscale(&a, 3));
                        let words_b = ocr::ocr_gray_words(&upscale(&b, 3));
                        feed_text = words_a.iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ");
                        feed_victims = Some(crate::valorant::kill_feed_victims_checked(&words_a, &words_b, player));
                    }
                    self.prev_feed = Some(a);
                }
            }
        }

        // Banners and pop-ups: often enough to catch a 2-3 s banner, at half size.
        let hud_every = if ocr::has_elimination_popups(game) { 700 } else { 1500 };
        let mut hud_texts = Vec::new();
        if self.last_hud.is_none_or(|t| t.elapsed() >= Duration::from_millis(hud_every)) {
            self.last_hud = Some(Instant::now());
            if let Ok(Some(img)) = probe.read(hud_roi(game)) {
                self.last_frame = Some(Instant::now());
                if let Some(text) = ocr::ocr_gray_text(&contrast_gray(&img, true)) {
                    hud_texts.push(text);
                }
            }
        }
        PROBE_HEALTHY.store(self.last_frame.is_some_and(|t| t.elapsed() < Duration::from_secs(5)), Ordering::SeqCst);
        if feed_victims.is_none() && hud_texts.is_empty() {
            return None;
        }
        Some(Seen { game: game.to_string(), at: now_sys, feed_victims, hud_texts, cooldown_secs, feed_text })
    }

    #[cfg(not(target_os = "windows"))]
    fn scan(&mut self, _game: &str, _cooldown_secs: u64) -> Option<Seen> {
        None
    }

    fn stop(&mut self) {
        *self = ProbeState::default();
        PROBE_HEALTHY.store(false, Ordering::SeqCst);
    }
}

fn spawn_ocr_worker(app: AppHandle, cooldown_guard: CooldownGuard) -> SyncSender<OcrJob> {
    let (tx, rx) = mpsc::sync_channel::<OcrJob>(16);
    std::thread::spawn(move || {
        // OCR runs mid-match: only on CPU time the game leaves idle.
        crate::platform::lower_current_thread_priority();
        let mut detector = Detector { round_seq: VALORANT_ROUND_SEQ.load(Ordering::SeqCst), ..Default::default() };
        let mut feed_hashes: HashMap<usize, u64> = HashMap::new();
        let mut probe = ProbeState::default();
        loop {
            let target = PROBE_TARGET.lock().unwrap_or_else(|e| e.into_inner()).clone();
            // 5 looks per second while a game is played, else wake every second
            // to save a streak that just ended.
            let wait = if target.is_some() { Duration::from_millis(200) } else { Duration::from_secs(1) };
            let job = match rx.recv_timeout(wait) {
                Ok(job) => Some(job),
                Err(mpsc::RecvTimeoutError::Timeout) => None,
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            };
            detector.tick(&app, &cooldown_guard);

            match &target {
                Some((game, cooldown)) => {
                    if let Some(seen) = probe.scan(game, *cooldown) {
                        let line = format!(
                            "{} | probe | feed: {} | victims: {:?} | hud: {}",
                            seen.game,
                            seen.feed_text,
                            seen.feed_victims,
                            seen.hud_texts.join(" / ").chars().take(160).collect::<String>()
                        );
                        let (new_kills, banner) = detector.process(&app, &cooldown_guard, seen);
                        if let Ok(dir) = buffer_dir(&app) {
                            ocr_debug_log(&dir.join(".ocr"), &format!("{line} | kills +{new_kills} | banner: {}", banner.as_deref().unwrap_or("-")));
                        }
                    }
                }
                None => probe.stop(),
            }

            // Fallback: recorded segments (when the probe can't read the screen).
            let Some(job) = job else { continue };
            if !job.ts_path.exists() {
                continue;
            }
            let is_valorant = job.game_name.to_ascii_lowercase().contains("valorant");
            let player = if is_valorant { crate::valorant::local_player().map(|(name, _)| name) } else { None };
            let frames = ocr::extract_scan_frames(&job.ts_path, &job.ocr_tmp_dir, &job.game_name, player.is_some());
            let hud_texts: Vec<String> = frames.hud.iter().filter_map(|p| ocr::ocr_image_file(p)).collect();
            let mut feed_text = String::new();
            let feed_victims = player.as_deref().map(|player| {
                let mut seen_here: Vec<String> = Vec::new();
                for frame in &frames.feed {
                    // Change gate: an empty feed (white image) or the same picture as
                    // last time has no new kill; skips most OCR (~40 ms per image).
                    let mut per_image: Vec<Vec<ocr::OcrWord>> = frame
                        .iter()
                        .enumerate()
                        .map(|(slot, p)| if feed_image_changed(&mut feed_hashes, slot, p) { ocr::ocr_image_words(p) } else { Vec::new() })
                        .collect();
                    per_image.resize_with(2, Vec::new);
                    if feed_text.is_empty() {
                        feed_text = per_image[0].iter().map(|w| w.text.as_str()).collect::<Vec<_>>().join(" ");
                    }
                    seen_here.extend(crate::valorant::kill_feed_victims_checked(&per_image[0], &per_image[1], player));
                }
                seen_here
            });
            for p in frames.hud.iter().chain(frames.feed.iter().flatten()) {
                let _ = fs::remove_file(p);
            }
            let seen = Seen {
                game: job.game_name.clone(),
                at: job.segment_time,
                feed_victims,
                hud_texts,
                cooldown_secs: job.cooldown_secs,
                feed_text: String::new(),
            };
            let (new_kills, banner) = detector.process(&app, &cooldown_guard, seen);
            ocr_debug_log(
                &job.ocr_tmp_dir,
                &format!(
                    "{} | {} | feed: {feed_text} | kills +{new_kills} | banner: {}",
                    job.game_name,
                    job.ts_path.file_name().map(|n| n.to_string_lossy()).unwrap_or_default(),
                    banner.as_deref().unwrap_or("-")
                ),
            );
        }
    });
    tx
}

/// Fortnite, like Medal: the replay buffer keeps the whole match while the
/// game runs, and each finished match's replay file gives the exact time of
/// every elimination; the clips are cut from the buffer right after.
#[derive(Default)]
struct FortniteWatcher {
    /// When the long buffer started (Fortnite opened).
    session_start: Option<SystemTime>,
    /// Fortnite closed: keep looking for the last replay a little longer.
    ended_at: Option<Instant>,
    processed: HashSet<PathBuf>,
}

const FORTNITE_BUFFER_SECS: u32 = 30 * 60;

impl FortniteWatcher {
    fn tick(&mut self, app: &AppHandle, running: bool) {
        let settings = load_settings(app);
        let enabled = settings.capture.auto_clip_fortnite && auto_clips_allowed(&settings);
        if running && enabled && self.session_start.is_none() {
            self.session_start = Some(SystemTime::now());
            self.ended_at = None;
            record_engine_event(crate::tr!(
                "Fortnite : enregistrement de la partie entière pour les clips",
                "Fortnite: recording the whole match for clips"
            ));
        }
        let Some(start) = self.session_start else { return };
        if !running && self.ended_at.is_none() {
            self.ended_at = Some(Instant::now());
        }
        self.scan(app, start);
        // The last replay is written when the match ends: look for 2 more minutes.
        if self.ended_at.is_some_and(|t| t.elapsed() > Duration::from_secs(120)) {
            *self = FortniteWatcher { processed: std::mem::take(&mut self.processed), ..Default::default() };
        }
    }

    fn wants_long_buffer(&self) -> bool {
        self.session_start.is_some()
    }

    fn scan(&mut self, app: &AppHandle, session_start: SystemTime) {
        let (Some(dir), Some(me)) = (crate::fortnite::demos_dir(), crate::fortnite::epic_user_id()) else { return };
        let Ok(entries) = fs::read_dir(&dir) else { return };
        let single = load_settings(app).capture.auto_clip_single_kills;
        for e in entries.flatten() {
            let path = e.path();
            if path.extension().and_then(|x| x.to_str()) != Some("replay") || self.processed.contains(&path) {
                continue;
            }
            let Ok(modified) = e.metadata().and_then(|m| m.modified()) else { continue };
            // Only this session's matches, once the file stopped changing.
            if modified < session_start || modified.elapsed().unwrap_or_default() < Duration::from_secs(3) {
                continue;
            }
            let Ok(bytes) = fs::read(&path) else { continue };
            // No key yet: the match is still being played.
            let Some(m) = crate::fortnite::parse_replay(&bytes, &me) else { continue };
            self.processed.insert(path);
            if m.live {
                continue;
            }
            let match_start = modified - Duration::from_millis(m.length_ms as u64);
            for k in &m.kills {
                let label = if k.knocked { "Knock" } else { "Elimination" };
                crate::capture::add_event_marker(app, label, match_start + Duration::from_millis(k.at_ms as u64));
            }
            for h in crate::fortnite::highlights(&m, single) {
                let from = match_start + Duration::from_millis(h.first_ms as u64) - Duration::from_secs(10);
                let until = match_start + Duration::from_millis(h.last_ms as u64) + Duration::from_secs(4);
                save_auto_clip_now(app, "Fortnite".to_string(), h.label, Some(from), Some(until));
            }
        }
    }
}

/// Launchers that can be closed once their game runs without harming it:
/// Blizzard offers it itself, GOG games are DRM-free, HoYoverse games and Game
/// Pass titles (Gaming Services) run on their own. Steam, Epic (cloud saves
/// after the game), EA, Ubisoft, Rockstar and Riot (DRM, anti-cheat) never.
const CLOSABLE_LAUNCHERS: &[(&str, &str, &[&str])] = &[
    ("battlenet", "Battle.net", &["battle.net.exe"]),
    ("gog", "GOG Galaxy", &["galaxyclient.exe"]),
    ("hoyo", "HoYoPlay", &["hyp.exe", "hoyoplay.exe"]),
    ("xbox", "Xbox", &["xboxpcapp.exe"]),
];

/// Closes the launcher of `source` (its own processes only, never the game's).
fn close_launcher_of(source: &str, game_pids: &[u32]) {
    let Some((_, label, names)) = CLOSABLE_LAUNCHERS.iter().find(|(s, _, _)| *s == source) else { return };
    let targets: Vec<u32> = crate::proc_scan::processes()
        .iter()
        .filter(|p| names.contains(&p.name.as_str()) && !game_pids.contains(&p.pid))
        .map(|p| p.pid)
        .collect();
    if targets.is_empty() {
        return;
    }
    let pids: Vec<sysinfo::Pid> = targets.iter().map(|p| sysinfo::Pid::from_u32(*p)).collect();
    let mut sys = System::new();
    sys.refresh_processes_specifics(ProcessesToUpdate::Some(&pids), true, ProcessRefreshKind::nothing());
    let closed = pids.iter().filter(|pid| sys.process(**pid).is_some_and(|p| p.kill())).count();
    if closed > 0 {
        record_engine_event(crate::tr!(
            "{label} fermé pendant la partie (mémoire libérée)",
            "{label} closed while you play (memory freed)"
        ));
    }
}

/// Minecraft (Java): advancements and the player's PvP kills, from the game's log.
#[derive(Default)]
struct MinecraftWatcher {
    log: Option<crate::minecraft::LogFollower>,
    retry_at: Option<Instant>,
    /// Kills close together: (count, first, last).
    streak: Option<(u32, SystemTime, SystemTime)>,
}

impl MinecraftWatcher {
    fn tick(&mut self, app: &AppHandle, cooldown_guard: &CooldownGuard, cooldown_secs: u64, game_running: bool) {
        let settings = load_settings(app);
        let capture = settings.capture.clone();
        if !game_running || !capture.auto_clip_achievements || !auto_clips_allowed(&settings) {
            self.log = None;
            return;
        }
        if self.log.as_ref().is_some_and(|l| l.is_stale()) {
            self.log = None;
        }
        if self.log.is_none() {
            if self.retry_at.is_some_and(|t| Instant::now() < t) {
                return;
            }
            self.log = crate::minecraft::LogFollower::open_active();
            self.retry_at = Some(Instant::now() + Duration::from_secs(30));
        }
        let Some(log) = self.log.as_mut() else { return };
        let (_, hhmm) = current_local_date_time();
        let secs = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| (d.as_secs() % 60) as u32).unwrap_or(0);
        let mut hm = hhmm.split(':').map(|p| p.parse::<u32>().unwrap_or(0));
        let now_sod = hm.next().unwrap_or(0) * 3600 + hm.next().unwrap_or(0) * 60 + secs;
        let now = SystemTime::now();
        for (sod, event) in log.poll() {
            let at = crate::minecraft::line_time(sod, now_sod, now);
            match event {
                crate::minecraft::McEvent::Advancement(name) => request_auto_clip(
                    app,
                    cooldown_guard,
                    cooldown_secs,
                    "Minecraft".to_string(),
                    crate::tr!("Progrès : {name}", "Advancement: {name}"),
                    2,
                    1,
                    Duration::from_millis(2500),
                    at,
                ),
                crate::minecraft::McEvent::Kill(_) => {
                    crate::capture::add_event_marker(app, "Kill", at);
                    self.streak = match self.streak {
                        Some((n, first, last)) if at.duration_since(last).unwrap_or_default() <= Duration::from_secs(15) => {
                            Some((n + 1, first, at))
                        }
                        _ => Some((1, at, at)),
                    };
                }
            }
        }
        // A fight is over 12 s after its last kill: one clip for the whole streak.
        if let Some((n, first, last)) = self.streak {
            if last.elapsed().unwrap_or_default() >= Duration::from_secs(12) {
                self.streak = None;
                if n >= 2 || capture.auto_clip_single_kills {
                    let app = app.clone();
                    std::thread::spawn(move || {
                        save_auto_clip_now(
                            &app,
                            "Minecraft".to_string(),
                            kill_chain_label(n as u64),
                            Some(first - Duration::from_secs(10)),
                            Some(last + Duration::from_secs(5)),
                        );
                    });
                }
            }
        }
    }
}

/// Saves the kill streak once it is over: one clip from just before the first
/// kill to just after the last. When the fight goes on after that (a 3rd kill
/// after a saved Double Kill), the bigger clip replaces the smaller one.
fn save_due_streak(app: &AppHandle, cooldown_guard: &CooldownGuard, streaks: &mut crate::valorant::StreakTracker, game: &str) {
    let now = Instant::now();
    let Some(s) = streaks.due(now).cloned() else {
        streaks.expire(now);
        return;
    };
    if !get_replay_status(app).active {
        return;
    }
    let kills_label = kill_chain_label(s.kills as u64);
    let label = match (&s.banner, s.kills) {
        (Some(b), k) if k >= 2 => format!("{b} · {kills_label}"),
        (Some(b), _) => b.clone(),
        (None, _) => kills_label,
    };
    // Medal-like framing: the build-up before the first kill, the reaction after the last.
    let from = s.first_at.checked_sub(Duration::from_secs(10));
    let until = s.last_at + Duration::from_secs(5);
    // The end of the clip must be recorded first (segments last 3 s): retried each second.
    if SystemTime::now() < until + Duration::from_secs(4) {
        return;
    }
    let Some(item) = save_auto_clip_now(app, game.to_string(), label, from, Some(until)) else {
        // Not saved (buffer restarting…): don't retry this size again.
        streaks.mark_saved(String::new());
        return;
    };
    *cooldown_guard.lock().unwrap_or_else(|e| e.into_inner()) = Some(Instant::now());
    if let Some((_, old)) = s.saved.filter(|(_, p)| !p.is_empty()) {
        if crate::capture::delete_capture(app, old.clone()).is_ok() {
            VALORANT_LIVE_CLIPS.lock().unwrap_or_else(|e| e.into_inner()).retain(|(p, _, _)| *p != old);
            let _ = app.emit("capture-deleted", old);
        }
    }
    if game.to_ascii_lowercase().contains("valorant") {
        if let Some(from) = from {
            VALORANT_LIVE_CLIPS.lock().unwrap_or_else(|e| e.into_inner()).push((item.path.clone(), from, until));
        }
    }
    streaks.mark_saved(item.path);
}

/// End-of-match recap: clips saved during the match (and kills read from the
/// VALORANT kill feed), shown in game and in Kuro.
fn emit_match_summary(app: &AppHandle, game: &str, with_kills: bool) {
    let (clips, autos) = crate::capture::take_match_clip_counts();
    let kills = MATCH_KILLS.swap(0, Ordering::Relaxed);
    let mut detail = crate::tr!("{clips} clip(s) dont {autos} auto", "{clips} clip(s), {autos} automatic");
    if with_kills {
        detail.push_str(&crate::tr!(" · {kills} kill(s) détecté(s)", " · {kills} kill(s) detected"));
    }
    overlay::show_overlay_notification(app, "clip", crate::tr!("Fin de partie · {game}", "Match over · {game}"), detail.clone());
    let _ = app.emit(
        "capture-notice",
        NoticePayload {
            message: crate::tr!("Fin de partie · {game} : {detail}", "Match over · {game}: {detail}"),
            kind: "summary".to_string(),
            play_sound: false,
        },
    );
    record_engine_event(crate::tr!("Fin de partie {game} · {detail}", "Match over {game} · {detail}"));
}

fn reset_match_counters() {
    let _ = crate::capture::take_match_clip_counts();
    MATCH_KILLS.store(0, Ordering::Relaxed);
}

pub fn start_background_watcher(app: AppHandle) {
    let cooldown_guard: CooldownGuard = Arc::new(Mutex::new(None));
    start_cs2_gsi_listener(app.clone(), Arc::clone(&cooldown_guard));
    start_dota2_gsi_listener(app.clone(), Arc::clone(&cooldown_guard));
    let ocr_tx = spawn_ocr_worker(app.clone(), Arc::clone(&cooldown_guard));

    std::thread::spawn(move || {
        let mut active_secs: HashMap<String, u64> = HashMap::new();
        let mut game_started_at: HashMap<String, Instant> = HashMap::new();
        // Games whose launcher was already closed (or left alone) this session.
        let mut launcher_checked: HashSet<String> = HashSet::new();
        let mut active_non_steam_sessions: HashMap<String, (u64, String, String, String)> =
            HashMap::new();
        let mut stat_mtimes: HashMap<String, SystemTime> = HashMap::new();
        let mut scanned_segments: HashMap<String, SystemTime> = HashMap::new();
        let mut lol_seen_events: HashSet<u64> = HashSet::new();
        let mut lol_active_player: Option<String> = None;
        let mut was_game_running = false;
        let mut cached_games: Vec<Game> = Vec::new();
        let mut cached_games_at: Option<Instant> = None;
        // Match bracketing for the end-of-match recap.
        let mut session_game: Option<String> = None;
        let mut session_started: Option<Instant> = None;
        let mut valorant_state: Option<String> = None;
        let mut audio_retries = 0u32;
        let mut library_print: Option<u64> = None;
        let mut loops = 0u64;
        let mut last_audio_retry: Option<Instant> = None;
        // After a failed start, wait before trying again: every attempt spawns
        // ffmpeg on each pipeline, which stutters a running game.
        let mut replay_failures = 0u32;
        let mut fortnite = FortniteWatcher::default();
        let mut minecraft = MinecraftWatcher::default();
        let mut valorant_log: Option<crate::valorant::LogTail> = None;
        let mut buffer_override = 0u32;
        let mut replay_retry_at: Option<Instant> = None;

        loop {
            std::thread::sleep(Duration::from_secs(5));
            loops += 1;

            // A game installed or removed while Kuro is open: refresh the library.
            if loops % 3 == 0 {
                let print = crate::commands::library_fingerprint();
                if library_print.is_some_and(|prev| prev != print) {
                    let _ = app.emit("library-changed", ());
                }
                library_print = Some(print);
            }

            let (running_ids, running_pids) = collect_running_games_and_pids(&app);
            let external_game = detect_active_external_game();
            let any_game_running = !running_ids.is_empty() || external_game.is_some();
            let fortnite_running = external_game.as_deref().is_some_and(|n| n.to_ascii_lowercase().contains("fortnite"))
                || running_ids
                    .iter()
                    .any(|id| cached_games.iter().any(|g| &g.id == id && g.name.to_ascii_lowercase().contains("fortnite")));
            fortnite.tick(&app, fortnite_running);
            let valorant_running = external_game.as_deref().is_some_and(|n| n.to_ascii_lowercase().contains("valorant"))
                || running_ids
                    .iter()
                    .any(|id| cached_games.iter().any(|g| &g.id == id && g.name.to_ascii_lowercase().contains("valorant")));
            if valorant_running {
                if valorant_log.is_none() {
                    valorant_log = crate::valorant::LogTail::open();
                }
                if let Some(tail) = valorant_log.as_mut() {
                    follow_valorant_log(tail);
                }
            } else if valorant_log.take().is_some() {
                *VALORANT_PHASE.lock().unwrap_or_else(|e| e.into_inner()) = (None, None);
            }
            VALORANT_ROUNDS.store(valorant_log.is_some(), Ordering::SeqCst);
            // Match over for 20 s: verify its clips against Riot's record (background).
            let due = VALORANT_RECONCILE_AT
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .take_if(|t| t.elapsed() >= Duration::from_secs(20));
            if due.is_some() && auto_clips_allowed(&load_settings(&app)) {
                let app = app.clone();
                std::thread::spawn(move || reconcile_valorant_match(&app));
            }
            // Fortnite: the whole match (clipped from its replay). VALORANT: a
            // whole round fits (a round's ACE is one clip, like Medal's).
            let wanted_buffer = if fortnite.wants_long_buffer() {
                FORTNITE_BUFFER_SECS
            } else if valorant_running && auto_clips_allowed(&load_settings(&app)) {
                // The whole match: Riot's record cuts the rounds live detection missed.
                2400
            } else if running_ids.iter().any(|id| id == "730") {
                180
            } else {
                0
            };
            ensure_buffer_override(&app, wanted_buffer, &mut buffer_override);

            let mut settings = load_settings(&app);
            let cooldown_secs = settings.capture.auto_clip_cooldown_secs.max(10) as u64;
            minecraft.tick(&app, &cooldown_guard, cooldown_secs, any_game_running);

            // 1. Replay (unless turned off): make sure it runs, with sound, while a game does.
            if settings.capture.clips_enabled {
                let status = get_replay_status(&app);
                // Started on a silent desktop, the replay falls back to video only
                // (loopback audio sends nothing until something plays). A game
                // always has an audio stream: restart once it runs to get its sound.
                if any_game_running
                    && status.active
                    && !status.audio_active
                    && !settings.capture.audio_device.eq_ignore_ascii_case("none")
                    && audio_retries < 3
                    && last_audio_retry.is_none_or(|t| t.elapsed() >= Duration::from_secs(60))
                {
                    audio_retries += 1;
                    last_audio_retry = Some(Instant::now());
                    stop_replay_buffer_process();
                    let _ = start_replay_buffer(&app);
                    let _ = app.emit("replay-status-changed", get_replay_status(&app));
                }
                if any_game_running && !status.active && replay_retry_at.is_none_or(|t| Instant::now() >= t) {
                    if start_replay_buffer(&app).is_ok() {
                        replay_failures = 0;
                        replay_retry_at = None;
                        let _ = app.emit("replay-status-changed", get_replay_status(&app));
                    } else {
                        // A game switching display mode at launch makes the first
                        // tries fail: retry soon (15 s, 30 s, 1 min), then back off
                        // (2, 4, 8, 10 min) if the capture is really broken.
                        replay_failures += 1;
                        let wait = (15u64 << (replay_failures - 1).min(6)).min(600);
                        replay_retry_at = Some(Instant::now() + Duration::from_secs(wait));
                    }
                }
            }

            if !any_game_running {
                if was_game_running {
                    // The real-time loop re-boosts on its own if another fullscreen game is up.
                    let _ = optimizer::restore_after_game();
                    optimizer::set_launcher_in_background(false);
                    crate::webview_mem::set_low_memory(&app, false);
                    was_game_running = false;
                    // Games without a match API: the session ends when the game closes.
                    if let (Some(game), Some(started)) = (session_game.take(), session_started.take()) {
                        if valorant_state.is_none() && started.elapsed() >= Duration::from_secs(120) {
                            emit_match_summary(&app, &game, false);
                        }
                    }
                    valorant_state = None;
                    audio_retries = 0;
                }
                set_active_game_telemetry(None);
                crate::focus_log::clear();
                *PROBE_TARGET.lock().unwrap_or_else(|e| e.into_inner()) = None;
                crate::discord_rpc::sync_discord_presence(
                    true,
                    crate::discord_rpc::DEFAULT_DISCORD_CLIENT_ID,
                    None,
                );
                active_secs.clear();
                game_started_at.clear();
                active_non_steam_sessions.clear();
                stat_mtimes.clear();
                scanned_segments.clear();
                lol_seen_events.clear();
                lol_active_player = None;
                continue;
            }
            if !was_game_running {
                optimizer::set_launcher_in_background(true);
                crate::webview_mem::set_low_memory(&app, true);
            }
            was_game_running = true;

            // Refresh cached games at most every 60s
            let cache_stale = cached_games_at
                .map(|t| t.elapsed() >= Duration::from_secs(60))
                .unwrap_or(true);
            if cache_stale || cached_games.is_empty() {
                cached_games = get_games_cached(&app);
                cached_games_at = Some(Instant::now());
            }

            let active_game_obj = running_ids
                .first()
                .and_then(|id| cached_games.iter().find(|g| &g.id == id));
            let active_game_name = active_game_obj
                .map(|g| g.name.clone())
                .or_else(|| external_game.clone());
            let active_game_exe = active_game_obj.and_then(|g| g.exe_path.clone());
            let active_override = active_game_obj
                .and_then(|g| settings.game_boost_profiles.get(&g.id))
                .map(|s| s.as_str());

            if session_game.is_none() {
                session_game = active_game_name.clone();
                session_started = Some(Instant::now());
                reset_match_counters();
            }

            // VALORANT: the Riot Client says when a match starts and ends.
            let is_valorant = active_game_name
                .as_deref()
                .is_some_and(|n| n.to_ascii_lowercase().contains("valorant"));
            let mut in_match = true;
            if is_valorant {
                let state = crate::valorant::session_loop_state();
                let was_in_game = valorant_state.as_deref() == Some("INGAME");
                let now_in_game = state.as_deref() == Some("INGAME");
                if now_in_game && !was_in_game {
                    reset_match_counters();
                } else if was_in_game && state.is_some() && !now_in_game {
                    emit_match_summary(&app, "VALORANT", true);
                }
                // Unknown state (API unreachable): keep scanning rather than miss kills.
                in_match = now_in_game || state.is_none();
                if state.is_some() {
                    valorant_state = state;
                }
            }

            set_active_game_telemetry(active_game_name.clone());
            crate::discord_rpc::sync_discord_presence(
                true,
                crate::discord_rpc::DEFAULT_DISCORD_CLIENT_ID,
                active_game_name.as_deref(),
            );
            if let Some(effective_boost) =
                optimizer::resolve_effective_boost_settings(&settings.boost, active_override)
            {
                if let Some(ref gname) = active_game_name {
                    optimizer::maintain_boost_for_running_game(
                        &effective_boost,
                        gname,
                        &running_pids,
                        active_game_exe.as_deref(),
                    );
                }
            }

            // 2. Live Per-Game Daily Playtime & Session Tracker
            let today = today_ymd();
            let mut dirty = false;
            for id in &running_ids {
                game_started_at.entry(id.clone()).or_insert_with(Instant::now);
                let is_non_steam =
                    id.starts_with("epic_") || id.starts_with("local_") || is_external_launcher_id(id);
                if is_non_steam && !active_non_steam_sessions.contains_key(id) {
                    let gname = cached_games
                        .iter()
                        .find(|g| &g.id == id)
                        .map(|g| g.name.clone())
                        .unwrap_or_else(|| id.clone());
                    let now_secs = SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .map(|d| d.as_secs())
                        .unwrap_or(0);
                    let (loc_date, loc_hhmm) = current_local_date_time();
                    active_non_steam_sessions
                        .insert(id.clone(), (now_secs, gname, loc_date, loc_hhmm));
                }

                let entry = active_secs.entry(id.clone()).or_insert(0);
                *entry += 5;
                if *entry >= 60 {
                    *entry -= 60;
                    let day_map = settings
                        .game_daily_playtime
                        .entry(id.clone())
                        .or_default();
                    let mins = day_map.entry(today.clone()).or_insert(0);
                    *mins = mins.saturating_add(1);

                    let act = settings.activity_log.entry(today.clone()).or_insert(0);
                    *act = act.saturating_add(1);

                    let now_secs = SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .map(|d| d.as_secs())
                        .unwrap_or(0);
                    if now_secs > 0 {
                        settings.game_last_played.insert(id.clone(), now_secs);
                    }

                    if is_non_steam {
                        if let Some((started_at, gname, s_date, s_time)) =
                            active_non_steam_sessions.get(id)
                        {
                            if let Some(existing) = settings
                                .tracked_sessions
                                .iter_mut()
                                .find(|s| s.game_id == *id && s.started_at == *started_at)
                            {
                                existing.duration_mins = existing.duration_mins.saturating_add(1);
                            } else {
                                settings.tracked_sessions.push(PlaySession {
                                    game_id: id.clone(),
                                    game_name: gname.clone(),
                                    date: s_date.clone(),
                                    start_time: s_time.clone(),
                                    duration_mins: 1,
                                    started_at: *started_at,
                                });
                                if settings.tracked_sessions.len() > 300 {
                                    let drain = settings.tracked_sessions.len() - 300;
                                    settings.tracked_sessions.drain(0..drain);
                                }
                            }
                        }
                    }
                    dirty = true;
                }
            }
            active_secs.retain(|id, _| running_ids.contains(id));
            game_started_at.retain(|id, _| running_ids.contains(id));

            // "Close the launcher once the game is running": 45 s in, when it
            // can't hurt the game (see CLOSABLE_LAUNCHERS).
            launcher_checked.retain(|id| running_ids.contains(id));
            if settings.close_launcher_after_launch {
                for id in &running_ids {
                    if launcher_checked.contains(id) || game_started_at.get(id).is_none_or(|t| t.elapsed() < Duration::from_secs(45)) {
                        continue;
                    }
                    launcher_checked.insert(id.clone());
                    let source = cached_games.iter().find(|g| &g.id == id).map(|g| g.source.clone()).unwrap_or_default();
                    close_launcher_of(&source, &running_pids);
                }
            }
            active_non_steam_sessions.retain(|id, _| running_ids.contains(id));

            if dirty {
                let _ = save_settings_to_disk(&app, &settings);
                let _ = app.emit("playtime-updated", ());
            }

            let replay_active = get_replay_status(&app).active;
            if !replay_active {
                continue;
            }

            // Foreground guard ensures desktop videos / browsers never trigger OCR or Achievements
            let custom_exes: Vec<String> = settings
                .custom_games
                .iter()
                .map(|c| c.exe_path.clone())
                .collect();
            let game_focused = is_game_in_foreground(&cached_games, &custom_exes);
            // "Clip the game only": the game's processes, to tell it apart from
            // other windows (the one in front now, when it is the game).
            crate::focus_log::add_game_pids(running_pids.iter().copied());
            #[cfg(target_os = "windows")]
            if game_focused {
                crate::focus_log::add_game_pids(crate::focus_log::front_pid());
            }

            // 3. Universal Steam Achievement Auto-Clipper (foreground + mid-session >= 20s only)
            if settings.capture.auto_clip_achievements && game_focused && !running_ids.is_empty() {
                if let (Some(steam_path), Some(acc)) =
                    (detect_steam_path(), detect_active_steam_account())
                {
                    let stats_dir = steam_path.join("appcache").join("stats");
                    for id in &running_ids {
                        if id.starts_with("epic_")
                            || id.starts_with("local_")
                            || is_external_launcher_id(id)
                        {
                            continue;
                        }
                        let elapsed_ok = game_started_at
                            .get(id)
                            .map(|t| t.elapsed() >= Duration::from_secs(20))
                            .unwrap_or(false);
                        if !elapsed_ok {
                            continue;
                        }

                        let bin_path = stats_dir.join(format!(
                            "UserGameStats_{}_{}.bin",
                            acc.account_id, id
                        ));
                        let Ok(meta) = fs::metadata(&bin_path) else {
                            continue;
                        };
                        let Ok(modified) = meta.modified() else {
                            continue;
                        };
                        match stat_mtimes.get(id) {
                            None => {
                                stat_mtimes.insert(id.clone(), modified);
                            }
                            Some(prev_mtime) if modified > *prev_mtime => {
                                stat_mtimes.insert(id.clone(), modified);
                                let gname = cached_games
                                    .iter()
                                    .find(|g| &g.id == id)
                                    .map(|g| g.name.clone())
                                    .unwrap_or_else(|| crate::tr!("Jeu {id}", "Game {id}"));
                                request_auto_clip(
                                    &app,
                                    &cooldown_guard,
                                    cooldown_secs,
                                    gname,
                                    crate::tr!("Succès Steam", "Steam achievement"),
                                    2,
                                    1,
                                    Duration::from_millis(2500),
                                    SystemTime::now(),
                                );
                            }
                            _ => {}
                        }
                    }
                }
            }

            // 4. Riot Official Live Client Data API (filtered strictly to local player)
            if settings.capture.auto_clip_lol_api
                && active_game_name.as_deref() == Some("League of Legends")
            {
                if let Some((label, priority)) =
                    poll_lol_live_events(&mut lol_seen_events, &mut lol_active_player)
                {
                    request_auto_clip(
                        &app,
                        &cooldown_guard,
                        cooldown_secs,
                        "League of Legends".to_string(),
                        label,
                        priority,
                        1,
                        Duration::from_millis(3500),
                        SystemTime::now(),
                    );
                }
            }

            // 5. Out-of-Band WinRT OCR Highlight Scanner queued to dedicated worker thread
            // Native screen probe (5 reads per second) while the game is focused
            // and in a match; recorded segments only when it can't read the screen.
            let auto_clips = auto_clips_allowed(&settings);
            let probe_target = if settings.capture.auto_clip_ocr && auto_clips && game_focused && in_match {
                active_game_name.clone().map(|g| (g, cooldown_secs))
            } else {
                None
            };
            *PROBE_TARGET.lock().unwrap_or_else(|e| e.into_inner()) = probe_target;
            if settings.capture.auto_clip_ocr && auto_clips && game_focused && in_match && !PROBE_HEALTHY.load(Ordering::SeqCst) {
                if let (Some(gname), Ok(buf_dir)) = (active_game_name.clone(), buffer_dir(&app)) {
                    let ocr_tmp_dir = buf_dir.join(".ocr");
                    if let Ok(entries) = fs::read_dir(&buf_dir) {
                        let mut finished: Vec<(SystemTime, String, PathBuf)> = entries
                            .flatten()
                            .filter_map(|e| {
                                let p = e.path();
                                if p.extension().and_then(|ext| ext.to_str()) != Some("ts") {
                                    return None;
                                }
                                let meta = e.metadata().ok()?;
                                if meta.len() < 4096 {
                                    return None;
                                }
                                let modified = meta.modified().ok()?;
                                // Only scan segments flushed >= 1.2s ago
                                if modified.elapsed().ok()? < Duration::from_millis(1200) {
                                    return None;
                                }
                                let fname = e.file_name().to_string_lossy().to_string();
                                Some((modified, fname, p))
                            })
                            .collect();

                        finished.sort_by_key(|(t, _, _)| *t);

                        // Every finished segment, oldest first: the loop runs every 5 s
                        // and segments last 3 s, so taking only the newest skipped
                        // ~40% of the footage (and the kills in it).
                        for (modified, fname, ts_path) in finished.into_iter().rev().take(3).rev() {
                            let already_scanned = scanned_segments
                                .get(&fname)
                                .map(|prev| *prev == modified)
                                .unwrap_or(false);
                            if already_scanned {
                                continue;
                            }
                            scanned_segments.insert(fname, modified);
                            // VALORANT buy phase (from the log): nothing to read, skip the OCR.
                            if VALORANT_ROUNDS.load(Ordering::SeqCst)
                                && gname.to_ascii_lowercase().contains("valorant")
                                && valorant_buy_phase_at(modified)
                            {
                                continue;
                            }
                            let _ = ocr_tx.try_send(OcrJob {
                                ts_path,
                                ocr_tmp_dir: ocr_tmp_dir.clone(),
                                game_name: gname.clone(),
                                cooldown_secs,
                                segment_time: modified,
                            });
                        }
                    }
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn gsi(round: u64, phase: &str, kills: u64, hs: u64, weapon: &str, ammo: i64, me: bool) -> serde_json::Value {
        serde_json::json!({
            "provider": {"steamid": "1"},
            "map": {"phase": "live", "round": round},
            "round": {"phase": phase},
            "player": {
                "steamid": if me { "1" } else { "2" },
                "state": {"round_kills": kills, "round_killhs": hs},
                "weapons": {"weapon_0": {"name": weapon, "state": "active", "ammo_clip": ammo}}
            }
        })
    }

    #[test]
    fn cs2_rounds_become_medal_style_clips() {
        let t = |s: u64| SystemTime::UNIX_EPOCH + Duration::from_secs(1_000 + s);
        let mut r = Cs2Round::default();
        // Round 3: three AK kills, the first a one tap; saved when the round ends.
        assert!(r.update(&gsi(3, "live", 0, 0, "weapon_ak47", 30, true), t(0), 3).is_none());
        assert!(r.update(&gsi(3, "live", 1, 1, "weapon_ak47", 29, true), t(5), 3).is_none());
        assert!(r.update(&gsi(3, "live", 2, 1, "weapon_ak47", 20, true), t(20), 3).is_none());
        assert!(r.update(&gsi(3, "live", 3, 2, "weapon_ak47", 12, true), t(40), 3).is_none());
        let (label, from, until) = r.update(&gsi(3, "over", 3, 2, "weapon_ak47", 12, true), t(45), 3).unwrap();
        assert_eq!(label, "3K · One Tap");
        assert_eq!((from, until), (t(5) - Duration::from_secs(10), t(40) + Duration::from_secs(4)));
        // Round 4: a lone knife kill is still a clip; a 2K under the 3K threshold is not.
        r.update(&gsi(4, "live", 0, 0, "weapon_knife_karambit", -1, true), t(60), 3);
        r.update(&gsi(4, "live", 1, 0, "weapon_knife_karambit", -1, true), t(62), 3);
        assert_eq!(r.update(&gsi(5, "freezetime", 0, 0, "weapon_glock", 20, true), t(80), 3).unwrap().0, "Knife");
        r.update(&gsi(5, "live", 2, 0, "weapon_glock", 10, true), t(90), 3);
        assert!(r.update(&gsi(6, "freezetime", 0, 0, "weapon_glock", 20, true), t(100), 3).is_none());
        // Spectating a teammate after dying: their kills are ignored.
        r.update(&gsi(6, "live", 4, 0, "weapon_awp", 5, false), t(110), 3);
        assert!(r.update(&gsi(7, "freezetime", 0, 0, "weapon_awp", 5, true), t(120), 3).is_none());
        // An ACE is saved right away.
        r.update(&gsi(7, "live", 4, 1, "weapon_m4a1", 10, true), t(130), 3);
        assert_eq!(r.update(&gsi(7, "live", 5, 1, "weapon_m4a1", 8, true), t(131), 3).unwrap().0, "ACE");
    }

    #[test]
    fn auto_clip_chain_upgrades_label_and_caps_delay() {
        let t0 = Instant::now();
        let mut p = PendingAutoClip {
            game: "Counter-Strike 2".to_string(),
            label: kill_chain_label(1),
            priority: 1,
            min_priority: 2,
            first_at: t0,
            due_at: t0 + Duration::from_secs(4),
            clip_end: SystemTime::now(),
        };
        // A lone kill is not worth a clip yet.
        assert!(p.priority < p.min_priority);

        extend_pending_clip(&mut p, t0 + Duration::from_secs(3), kill_chain_label(2), 2, 2, Duration::from_secs(4));
        assert_eq!(p.label, "Double Kill");
        assert_eq!(p.due_at, t0 + Duration::from_secs(7));

        // A late triple still upgrades, but the save never slips past the cap.
        extend_pending_clip(&mut p, t0 + Duration::from_secs(9), kill_chain_label(3), 3, 2, Duration::from_secs(4));
        assert_eq!(p.label, "Triple Kill");
        assert_eq!(p.due_at, t0 + AUTO_CLIP_MAX_CHAIN);

        // A weaker event never downgrades the label.
        extend_pending_clip(&mut p, t0 + Duration::from_secs(9), "Dragon".to_string(), 1, 1, Duration::from_secs(1));
        assert_eq!(p.label, "Triple Kill");
        assert!(p.priority >= p.min_priority);
    }

    struct ChunkReader {
        inner: Cursor<Vec<u8>>,
        max_chunk: usize,
    }

    impl Read for ChunkReader {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            let cap = buf.len().min(self.max_chunk);
            self.inner.read(&mut buf[..cap])
        }
    }

    #[test]
    fn test_read_http_post_body_chunked_content_length() {
        let payload = br#"{"provider":{"steamid":"123"},"player":{"state":{"round_kills":3}}}"#;
        let req = format!(
            "POST / HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: {}\r\n\r\n{}",
            payload.len(),
            String::from_utf8_lossy(payload)
        );
        let mut reader = ChunkReader {
            inner: Cursor::new(req.into_bytes()),
            max_chunk: 7,
        };
        let body = read_http_post_body(&mut reader).expect("body");
        assert_eq!(body, String::from_utf8_lossy(payload));
    }
}

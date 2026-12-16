use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::storage::load_settings;

const OVERLAY_W: f64 = 368.0;
const OVERLAY_H: f64 = 92.0;

#[derive(Debug, Clone, Serialize)]
pub struct OverlayToastPayload {
    pub id: u64,
    pub kind: String,
    pub title: String,
    pub subtitle: String,
    pub duration_ms: u64,
}

static LATEST_TOAST: OnceLock<Mutex<Option<OverlayToastPayload>>> = OnceLock::new();
static OVERLAY_GEN: AtomicU64 = AtomicU64::new(0);

fn toast_store() -> &'static Mutex<Option<OverlayToastPayload>> {
    LATEST_TOAST.get_or_init(|| Mutex::new(None))
}

pub fn get_latest_overlay_toast() -> Option<OverlayToastPayload> {
    toast_store().lock().ok().and_then(|g| g.clone())
}

fn trigger_overlay_internal(
    app: &AppHandle,
    kind: String,
    title: String,
    subtitle: String,
    duration_ms: u64,
    position: String,
) {
    let id = OVERLAY_GEN.fetch_add(1, Ordering::Relaxed) + 1;
    let payload = OverlayToastPayload {
        id,
        kind,
        title,
        subtitle,
        duration_ms,
    };

    if let Ok(mut g) = toast_store().lock() {
        *g = Some(payload.clone());
    }

    let app_handle = app.clone();
    std::thread::spawn(move || {
        let win = if let Some(existing) = app_handle.get_webview_window("overlay") {
            existing
        } else {
            let Ok(created) = WebviewWindowBuilder::new(
                &app_handle,
                "overlay",
                WebviewUrl::App("index.html?overlay=1".into()),
            )
            .title("Overlay")
            .inner_size(OVERLAY_W, OVERLAY_H)
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .focused(false)
            .shadow(false)
            .visible(false)
            .build()
            else {
                return;
            };
            // Brief wait on first creation so WebView2 listener mounts cleanly
            std::thread::sleep(Duration::from_millis(220));
            created
        };

        if let Ok(Some(mon)) = app_handle.primary_monitor() {
            let scale = mon.scale_factor().max(1.0);
            let sw = mon.size().width as f64 / scale;
            let sh = mon.size().height as f64 / scale;
            let margin = 24.0;
            let (x, y) = match position.as_str() {
                "top-left" => (margin, margin),
                "bottom-left" => (margin, (sh - OVERLAY_H - margin).max(margin)),
                "bottom-right" => (
                    (sw - OVERLAY_W - margin).max(margin),
                    (sh - OVERLAY_H - margin).max(margin),
                ),
                _ => ((sw - OVERLAY_W - margin).max(margin), margin),
            };
            let _ = win.set_position(tauri::Position::Logical(tauri::LogicalPosition::new(x, y)));
        }

        let _ = win.set_ignore_cursor_events(true);
        let _ = win.show();
        let _ = win.emit("overlay-toast", payload.clone());

        std::thread::sleep(Duration::from_millis(duration_ms + 320));
        if OVERLAY_GEN.load(Ordering::Relaxed) == id {
            if let Some(w) = app_handle.get_webview_window("overlay") {
                let _ = w.hide();
            }
        }
    });
}

pub fn show_overlay_notification(
    app: &AppHandle,
    kind: &str,
    title: String,
    subtitle: String,
) {
    let cap = load_settings(app).capture;
    if !cap.overlay_enabled {
        return;
    }
    trigger_overlay_internal(
        app,
        kind.to_string(),
        title,
        subtitle,
        3600,
        cap.overlay_position,
    );
}

pub fn show_overlay_notification_force(
    app: &AppHandle,
    kind: &str,
    title: String,
    subtitle: String,
) {
    let cap = load_settings(app).capture;
    trigger_overlay_internal(
        app,
        kind.to_string(),
        title,
        subtitle,
        3600,
        cap.overlay_position,
    );
}

/// Short two-note chime played by Windows itself: heard in-game even when a
/// fullscreen game hides Kuro's notification window (and the WebView sleeps).
pub fn play_chime(kind: &str) {
    #[cfg(target_os = "windows")]
    {
        use std::sync::OnceLock;
        static CLIP: OnceLock<Vec<u8>> = OnceLock::new();
        static SHOT: OnceLock<Vec<u8>> = OnceLock::new();
        let wav = if kind == "screenshot" {
            SHOT.get_or_init(|| chime_wav(&[(1318.5, 0.07)]))
        } else {
            CLIP.get_or_init(|| chime_wav(&[(880.0, 0.08), (1318.5, 0.12)]))
        };
        unsafe {
            use windows::Win32::Media::Audio::{PlaySoundW, SND_ASYNC, SND_MEMORY, SND_NODEFAULT};
            // The bytes live in a static: safe for the asynchronous playback.
            let _ = PlaySoundW(windows::core::PCWSTR(wav.as_ptr() as *const u16), None, SND_MEMORY | SND_ASYNC | SND_NODEFAULT);
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = kind;
}

/// 16-bit mono PCM WAV of soft sine notes (frequency Hz, seconds).
fn chime_wav(notes: &[(f32, f32)]) -> Vec<u8> {
    const RATE: u32 = 44_100;
    let mut samples: Vec<i16> = Vec::new();
    for (freq, secs) in notes {
        let n = (RATE as f32 * secs) as usize;
        for i in 0..n {
            let t = i as f32 / RATE as f32;
            // Quick attack, smooth decay: no click.
            let env = (i as f32 / 200.0).min(1.0) * (1.0 - i as f32 / n as f32).powf(1.5);
            samples.push(((2.0 * std::f32::consts::PI * freq * t).sin() * env * 0.28 * i16::MAX as f32) as i16);
        }
    }
    let data_len = (samples.len() * 2) as u32;
    let mut wav = Vec::with_capacity(44 + data_len as usize);
    wav.extend_from_slice(b"RIFF");
    wav.extend_from_slice(&(36 + data_len).to_le_bytes());
    wav.extend_from_slice(b"WAVEfmt ");
    wav.extend_from_slice(&16u32.to_le_bytes());
    wav.extend_from_slice(&1u16.to_le_bytes()); // PCM
    wav.extend_from_slice(&1u16.to_le_bytes()); // mono
    wav.extend_from_slice(&RATE.to_le_bytes());
    wav.extend_from_slice(&(RATE * 2).to_le_bytes());
    wav.extend_from_slice(&2u16.to_le_bytes());
    wav.extend_from_slice(&16u16.to_le_bytes());
    wav.extend_from_slice(b"data");
    wav.extend_from_slice(&data_len.to_le_bytes());
    for s in samples {
        wav.extend_from_slice(&s.to_le_bytes());
    }
    wav
}

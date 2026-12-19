//! While a game runs, Kuro's web view (WebView2 on Windows) drops its caches
//! and gives memory back to the game; full speed returns when the game ends
//! or Kuro is brought back to the front.

use tauri::{AppHandle, Manager};

#[cfg(target_os = "windows")]
pub fn set_low_memory(app: &AppHandle, low: bool) {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
    };
    use windows_core::Interface;
    let Some(window) = app.get_webview_window("main") else { return };
    let _ = window.with_webview(move |wv| unsafe {
        let Ok(core) = wv.controller().CoreWebView2() else { return };
        // Older WebView2 runtimes (before 1.0.2210) lack it: nothing to do.
        let Ok(core) = core.cast::<ICoreWebView2_19>() else { return };
        let level = if low { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW } else { COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL };
        let _ = core.SetMemoryUsageTargetLevel(level);
    });
}

/// WebKitGTK and WKWebView have no equivalent: the hidden-page pauses in the
/// UI already stop its work there.
#[cfg(not(target_os = "windows"))]
pub fn set_low_memory(_app: &AppHandle, _low: bool) {}

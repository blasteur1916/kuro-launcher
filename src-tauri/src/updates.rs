//! Signed in-app updates with two channels.
//!
//! - `stable`: the latest published release (`releases/latest`), the same
//!   endpoint as tauri.conf.json. Drafts and pre-releases are never offered.
//! - `dev`: the rolling `dev-latest` pre-release that CI rebuilds on every push
//!   to the dev branch (versions like `2.1.0-dev.42`).
//!
//! Both channels are verified against the same public key from tauri.conf.json.

use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_updater::{Update, UpdaterExt};

const STABLE_ENDPOINT: &str =
    "https://github.com/Kurolauncher/kuro-launcher/releases/latest/download/latest.json";
const DEV_ENDPOINT: &str =
    "https://github.com/Kurolauncher/kuro-launcher/releases/download/dev-latest/latest.json";

/// The update found by the last check, kept until it is installed.
#[derive(Default)]
pub struct PendingUpdate(pub Mutex<Option<Update>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current_version: String,
    pub body: Option<String>,
    pub channel: String,
    /// Stable offered to a dev build: never installed without the user's click.
    pub downgrade: bool,
}

#[derive(Clone, Serialize)]
struct ProgressPayload {
    received: u64,
    total: Option<u64>,
}

#[tauri::command]
pub async fn check_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<Option<UpdateInfo>, String> {
    let channel = crate::storage::load_settings(&app).update_channel;
    let dev = channel == "dev";
    let endpoint = if dev { DEV_ENDPOINT } else { STABLE_ENDPOINT };
    let url = endpoint.parse().map_err(|e| format!("{e}"))?;

    let updater = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|e| e.to_string())?
        .timeout(Duration::from_secs(15))
        .version_comparator(move |current, remote| {
            if dev {
                // Dev builds share a base version, so any other build is the one to take.
                remote.version != current
            } else if !current.pre.is_empty() {
                // Back from the dev channel: take the stable release even if it is older.
                remote.version.pre.is_empty() && remote.version != current
            } else {
                remote.version > current
            }
        })
        .build()
        .map_err(|e| e.to_string())?;

    let update = updater.check().await.map_err(|e| e.to_string())?;
    let on_dev_build = !app.package_info().version.pre.is_empty();
    let info = update.as_ref().map(|u| UpdateInfo {
        version: u.version.clone(),
        current_version: u.current_version.clone(),
        body: u.body.clone(),
        channel: channel.clone(),
        downgrade: !dev && on_dev_build,
    });
    *pending.0.lock().map_err(|e| e.to_string())? = update;
    Ok(info)
}

/// Downloads, verifies and installs the pending update. The frontend restarts Kuro afterwards.
#[tauri::command]
pub async fn install_update(
    app: AppHandle,
    pending: State<'_, PendingUpdate>,
) -> Result<(), String> {
    let update = pending
        .0
        .lock()
        .map_err(|e| e.to_string())?
        .take()
        .ok_or_else(|| crate::tr!("Aucune mise à jour en attente.", "No pending update."))?;

    let progress_app = app.clone();
    let mut received: u64 = 0;
    update
        .download_and_install(
            move |chunk, total| {
                received += chunk as u64;
                let _ = progress_app.emit("kuro://update-progress", ProgressPayload { received, total });
            },
            move || {
                let _ = app.emit("kuro://update-installing", ());
            },
        )
        .await
        .map_err(|e| e.to_string())
}

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, Wry};

use crate::capture;
use crate::i18n::pick as t;
use crate::storage::load_settings;

const TRAY_ID: &str = "kuro-tray";
const RECENT_MAX: usize = 8;
/// Games shown right at the top of the menu.
const TOP_GAMES: usize = 5;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TrayGame {
    pub id: String,
    pub name: String,
}

/// Last played games, pushed by the frontend whenever its library changes.
static RECENT: Mutex<Vec<TrayGame>> = Mutex::new(Vec::new());

/// What a tray click asks the frontend to do (`tray-action` event).
#[derive(Clone, Serialize)]
#[serde(tag = "action", rename_all = "lowercase")]
enum TrayAction<'a> {
    Play { id: &'a str },
    Navigate { view: &'a str },
}

pub fn init(app: &AppHandle) -> tauri::Result<()> {
    let menu = build_menu(app)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("Kuro")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| handle_menu(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)?;
    Ok(())
}

/// Laid out like Epic's: the last played games right at the top (one click
/// plays), then the pages, the clip controls, and Quit at the bottom.
fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let clips_on = load_settings(app).capture.clips_enabled;
    let recent = RECENT.lock().map(|r| r.clone()).unwrap_or_default();
    let item = |id: &str, label: &str, enabled: bool| MenuItem::with_id(app, id, label, enabled, None::<&str>);

    let games = recent
        .iter()
        .take(TOP_GAMES)
        .map(|g| item(&format!("play:{}", g.id), &g.name, true))
        .collect::<tauri::Result<Vec<_>>>()?;
    let pages = [
        item("nav:library", t(["Bibliothèque", "Library", "Biblioteca", "Bibliothek", "Biblioteka"]), true)?,
        item("nav:catalog", t(["Catalogue", "Store", "Catálogo", "Katalog", "Katalog"]), true)?,
        item("nav:downloads", t(["Téléchargements", "Downloads", "Descargas", "Downloads", "Pobrane"]), true)?,
        item("nav:captures", t(["Clips et captures", "Clips & captures", "Clips y capturas", "Clips & Aufnahmen", "Klipy i zrzuty"]), true)?,
    ];
    let save_clip = item("save_clip", t(["Sauvegarder un clip", "Save clip", "Guardar clip", "Clip speichern", "Zapisz klip"]), clips_on)?;
    let clips_toggle = CheckMenuItem::with_id(app, "clips", t(["Clips activés", "Clipping enabled", "Clips activados", "Clips aktiviert", "Klipy włączone"]), true, clips_on, None::<&str>)?;
    let screenshot = item("screenshot", t(["Prendre un screenshot", "Take screenshot", "Hacer captura", "Screenshot aufnehmen", "Zrób zrzut ekranu"]), true)?;
    let folder = item("captures", t(["Ouvrir le dossier des captures", "Open captures folder", "Abrir carpeta de capturas", "Aufnahmeordner öffnen", "Otwórz folder nagrań"]), true)?;
    let more = Submenu::with_items(
        app,
        t(["Captures", "Captures", "Capturas", "Aufnahmen", "Nagrania"]),
        true,
        &[&screenshot as &dyn IsMenuItem<Wry>, &folder],
    )?;
    let settings = item("nav:settings", t(["Paramètres", "Settings", "Ajustes", "Einstellungen", "Ustawienia"]), true)?;
    let quit = item("quit", t(["Quitter", "Exit", "Salir", "Beenden", "Zamknij"]), true)?;
    let (sep1, sep2, sep3) = (PredefinedMenuItem::separator(app)?, PredefinedMenuItem::separator(app)?, PredefinedMenuItem::separator(app)?);

    let mut items: Vec<&dyn IsMenuItem<Wry>> = games.iter().map(|g| g as &dyn IsMenuItem<Wry>).collect();
    if !items.is_empty() {
        items.push(&sep1);
    }
    items.extend(pages.iter().map(|p| p as &dyn IsMenuItem<Wry>));
    items.extend([&sep2 as &dyn IsMenuItem<Wry>, &save_clip, &clips_toggle, &more, &sep3, &settings, &quit]);
    Menu::with_items(app, &items)
}

/// Rebuilds the menu so its checkbox and enabled items match the settings.
pub fn refresh(app: &AppHandle) {
    if let (Some(tray), Ok(menu)) = (app.tray_by_id(TRAY_ID), build_menu(app)) {
        let _ = tray.set_menu(Some(menu));
    }
}

/// Replaces the "Recent games" submenu; the menu is rebuilt only when it changed.
#[tauri::command]
pub fn set_tray_recent(app: AppHandle, games: Vec<TrayGame>) {
    let games: Vec<TrayGame> = games.into_iter().take(RECENT_MAX).collect();
    {
        let Ok(mut recent) = RECENT.lock() else { return };
        if *recent == games {
            return;
        }
        *recent = games;
    }
    refresh(&app);
}

fn handle_menu(app: &AppHandle, id: &str) {
    if let Some(game) = id.strip_prefix("play:") {
        let _ = app.emit("tray-action", TrayAction::Play { id: game });
        return;
    }
    if let Some(view) = id.strip_prefix("nav:") {
        show_main(app);
        let _ = app.emit("tray-action", TrayAction::Navigate { view });
        return;
    }
    match id {
        "show" => show_main(app),
        "clips" => {
            let enabled = !load_settings(app).capture.clips_enabled;
            let _ = capture::set_clips_enabled(app, enabled);
        }
        "save_clip" => {
            let app = app.clone();
            std::thread::spawn(move || capture::save_clip_with_feedback(&app));
        }
        "screenshot" => {
            let app = app.clone();
            std::thread::spawn(move || capture::screenshot_with_feedback(&app));
        }
        "captures" => {
            let _ = capture::open_captures_folder(app);
        }
        "quit" => app.exit(0),
        _ => {}
    }
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

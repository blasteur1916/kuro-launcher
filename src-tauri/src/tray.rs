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

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let clips_on = load_settings(app).capture.clips_enabled;
    let recent = RECENT.lock().map(|r| r.clone()).unwrap_or_default();
    let recent_items = recent
        .iter()
        .map(|g| MenuItem::with_id(app, format!("play:{}", g.id), &g.name, true, None::<&str>))
        .collect::<tauri::Result<Vec<_>>>()?;
    let recent_refs: Vec<&dyn IsMenuItem<Wry>> = recent_items.iter().map(|i| i as &dyn IsMenuItem<Wry>).collect();
    let recent_menu = Submenu::with_items(
        app,
        t(["Jeux récents", "Recent games", "Juegos recientes", "Zuletzt gespielt", "Ostatnie gry"]),
        !recent_refs.is_empty(),
        &recent_refs,
    )?;
    Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "show", t(["Ouvrir Kuro", "Open Kuro", "Abrir Kuro", "Kuro öffnen", "Otwórz Kuro"]), true, None::<&str>)?,
            &recent_menu,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "nav:library", t(["Bibliothèque", "Library", "Biblioteca", "Bibliothek", "Biblioteka"]), true, None::<&str>)?,
            &MenuItem::with_id(app, "nav:captures", t(["Clips et captures", "Clips & captures", "Clips y capturas", "Clips & Aufnahmen", "Klipy i zrzuty"]), true, None::<&str>)?,
            &MenuItem::with_id(app, "nav:downloads", t(["Téléchargements", "Downloads", "Descargas", "Downloads", "Pobrane"]), true, None::<&str>)?,
            &MenuItem::with_id(app, "nav:settings", t(["Paramètres", "Settings", "Ajustes", "Einstellungen", "Ustawienia"]), true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &CheckMenuItem::with_id(app, "clips", t(["Clips activés", "Clipping enabled", "Clips activados", "Clips aktiviert", "Klipy włączone"]), true, clips_on, None::<&str>)?,
            &MenuItem::with_id(app, "save_clip", t(["Sauvegarder un clip", "Save clip", "Guardar clip", "Clip speichern", "Zapisz klip"]), clips_on, None::<&str>)?,
            &MenuItem::with_id(app, "screenshot", t(["Prendre un screenshot", "Take screenshot", "Hacer captura", "Screenshot aufnehmen", "Zrób zrzut ekranu"]), true, None::<&str>)?,
            &MenuItem::with_id(app, "captures", t(["Ouvrir le dossier des captures", "Open captures folder", "Abrir carpeta de capturas", "Aufnahmeordner öffnen", "Otwórz folder nagrań"]), true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", t(["Quitter", "Quit", "Salir", "Beenden", "Zamknij"]), true, None::<&str>)?,
        ],
    )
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

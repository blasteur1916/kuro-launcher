//! Community plugins: JavaScript modules the user drops into
//! `<app config dir>/plugins/<id>/`. Each folder holds a `plugin.json`
//! manifest plus the entry script it names. The backend only lists, reads and
//! toggles them; the frontend imports the code (src/plugins/).
//!
//! Plugins are off until the user turns them on, and are never loaded from
//! anywhere else. See docs/plugins/ for the authoring guide.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use tauri::{AppHandle, Manager};

use crate::storage::{load_settings, save_settings_to_disk};

/// Plugin API version this build implements. A plugin asking for a newer one
/// is listed but not loaded.
pub const API_VERSION: u32 = 1;

const MANIFEST: &str = "plugin.json";
/// Entry scripts and stylesheets bigger than this are refused.
const MAX_FILE_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Debug, Clone, Deserialize)]
pub(crate) struct Manifest {
    pub(crate) id: String,
    name: String,
    #[serde(default)]
    version: String,
    #[serde(default)]
    author: String,
    #[serde(default)]
    description: String,
    /// "extension" (adds things) or "overhaul" (replaces the look).
    #[serde(default = "default_kind")]
    kind: String,
    #[serde(default = "default_main")]
    main: String,
    #[serde(default)]
    style: Option<String>,
    #[serde(default = "default_api")]
    api: u32,
    #[serde(default)]
    homepage: Option<String>,
    /// Optional Rust crate with the plugin's native side (see native_plugins.rs).
    #[serde(default)]
    pub(crate) native: Option<crate::native_plugins::NativeManifest>,
}

fn default_kind() -> String {
    "extension".into()
}
fn default_main() -> String {
    "index.js".into()
}
fn default_api() -> u32 {
    API_VERSION
}

#[derive(Debug, Clone, Serialize)]
pub struct UserPluginInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub author: String,
    pub description: String,
    pub kind: String,
    pub api: u32,
    pub homepage: Option<String>,
    pub dir: String,
    pub enabled: bool,
    /// Set when the folder can't be loaded (bad manifest, missing entry, newer API...).
    pub error: Option<String>,
    /// Present when the plugin has a Rust crate.
    pub native: Option<crate::native_plugins::NativeStatus>,
}

#[derive(Debug, Clone, Serialize)]
pub struct UserPluginSource {
    pub id: String,
    pub code: String,
    pub style: Option<String>,
}

pub fn plugins_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map(|d| d.join("plugins"))
        .map_err(|e| crate::tr!("Dossier introuvable: {e}", "Folder not found: {e}"))
}

/// Also rejects "--": overhaul theme ids are "<plugin>--<overhaul>", so a plugin
/// named "a--b" could otherwise shadow plugin "a"'s overhaul "b--…".
pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && !id.contains("--")
        && id.len() <= 64
        && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-' || b == b'_')
        && id.as_bytes()[0].is_ascii_alphanumeric()
}

/// A path from the manifest, kept inside the plugin folder.
pub(crate) fn inner_path(dir: &Path, rel: &str) -> Option<PathBuf> {
    let rel = Path::new(rel);
    if rel.components().all(|c| matches!(c, Component::Normal(_) | Component::CurDir)) {
        Some(dir.join(rel))
    } else {
        None
    }
}

/// Resolves symlinks and refuses files that end up outside the plugin folder.
pub(crate) fn contained_file(dir: &Path, rel: &str) -> Result<PathBuf, String> {
    let path = inner_path(dir, rel).ok_or_else(|| format!("\"{rel}\" must be a path inside the plugin folder"))?;
    let root = fs::canonicalize(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let real = fs::canonicalize(&path).map_err(|e| format!("{rel}: {e}"))?;
    if !real.starts_with(&root) {
        return Err(format!("\"{rel}\" points outside the plugin folder"));
    }
    Ok(real)
}

fn read_small(path: &Path) -> Result<String, String> {
    let meta = fs::metadata(path).map_err(|e| format!("{}: {e}", path.display()))?;
    if meta.len() > MAX_FILE_BYTES {
        return Err(format!("{} is larger than 4 MB", path.display()));
    }
    fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))
}

fn check(dir: &Path, folder: &str, m: &Manifest) -> Option<String> {
    if m.id != folder {
        return Some(format!("\"id\" ({}) must match the folder name ({folder})", m.id));
    }
    if !valid_id(&m.id) {
        return Some("\"id\" may only use a-z, 0-9, - and _".into());
    }
    if m.kind != "extension" && m.kind != "overhaul" {
        return Some(format!("unknown \"kind\": {}", m.kind));
    }
    if m.api > API_VERSION {
        return Some(format!("needs plugin API {}, this Kuro has {API_VERSION}", m.api));
    }
    match inner_path(dir, &m.main) {
        Some(p) if p.is_file() => {}
        Some(_) => return Some(format!("entry file \"{}\" not found", m.main)),
        None => return Some("\"main\" must be a path inside the plugin folder".into()),
    }
    if let Some(style) = &m.style {
        if !inner_path(dir, style).is_some_and(|p| p.is_file()) {
            return Some(format!("style file \"{style}\" not found"));
        }
    }
    if let Some(n) = &m.native {
        if let Err(e) = crate::native_plugins::crate_dir(dir, n) {
            return Some(e);
        }
    }
    None
}

fn read_manifest(dir: &Path) -> Result<Manifest, String> {
    let raw = read_small(&dir.join(MANIFEST))?;
    serde_json::from_str(&raw).map_err(|e| format!("plugin.json: {e}"))
}

fn list(app: &AppHandle, enabled: &[String]) -> Vec<UserPluginInfo> {
    let Ok(root) = plugins_dir(app) else {
        return Vec::new();
    };
    let Ok(entries) = fs::read_dir(&root) else {
        return Vec::new();
    };
    let mut out: Vec<UserPluginInfo> = entries
        .flatten()
        .filter(|e| e.path().is_dir())
        .map(|e| {
            let dir = e.path();
            let folder = e.file_name().to_string_lossy().to_string();
            let is_on = enabled.contains(&folder);
            match read_manifest(&dir) {
                Ok(m) => UserPluginInfo {
                    error: check(&dir, &folder, &m),
                    native: m.native.as_ref().map(|n| crate::native_plugins::status(&folder, &dir, n)),
                    id: folder,
                    name: m.name,
                    version: m.version,
                    author: m.author,
                    description: m.description,
                    kind: m.kind,
                    api: m.api,
                    homepage: m.homepage,
                    dir: dir.to_string_lossy().to_string(),
                    enabled: is_on,
                },
                Err(err) => UserPluginInfo {
                    id: folder.clone(),
                    name: folder,
                    version: String::new(),
                    author: String::new(),
                    description: String::new(),
                    kind: default_kind(),
                    api: 0,
                    homepage: None,
                    dir: dir.to_string_lossy().to_string(),
                    enabled: is_on,
                    error: Some(err),
                    native: None,
                },
            }
        })
        .collect();
    out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    out
}

#[tauri::command]
pub fn list_user_plugins(app: AppHandle) -> Vec<UserPluginInfo> {
    list(&app, &load_settings(&app).enabled_user_plugins)
}

#[tauri::command]
pub fn set_user_plugin_enabled(app: AppHandle, id: String, enabled: bool) -> Result<Vec<UserPluginInfo>, String> {
    if !valid_id(&id) {
        return Err(format!("Invalid plugin id: {id}"));
    }
    let mut settings = load_settings(&app);
    settings.enabled_user_plugins.retain(|p| p != &id);
    if enabled {
        settings.enabled_user_plugins.push(id);
    } else {
        crate::native_plugins::stop(&id);
    }
    save_settings_to_disk(&app, &settings)?;
    Ok(list(&app, &settings.enabled_user_plugins))
}

/// Folder and manifest of a plugin that is turned on and valid.
pub(crate) fn enabled_plugin(app: &AppHandle, id: &str) -> Result<(PathBuf, Manifest), String> {
    if !valid_id(id) {
        return Err(format!("Invalid plugin id: {id}"));
    }
    if !load_settings(app).enabled_user_plugins.iter().any(|p| p == id) {
        return Err(format!("Plugin {id} is turned off"));
    }
    let dir = plugins_dir(app)?.join(id);
    let m = read_manifest(&dir)?;
    if let Some(err) = check(&dir, id, &m) {
        return Err(err);
    }
    Ok((dir, m))
}

/// Code and stylesheet of an enabled, valid plugin.
#[tauri::command]
pub fn read_user_plugin(app: AppHandle, id: String) -> Result<UserPluginSource, String> {
    if !valid_id(&id) {
        return Err(format!("Invalid plugin id: {id}"));
    }
    let (dir, m) = enabled_plugin(&app, &id)?;
    let code = read_small(&contained_file(&dir, &m.main)?)?;
    let style = match &m.style {
        Some(s) => Some(read_small(&contained_file(&dir, s)?)?),
        None => None,
    };
    Ok(UserPluginSource { id, code, style })
}

#[tauri::command]
pub fn open_user_plugins_folder(app: AppHandle) -> Result<(), String> {
    let dir = plugins_dir(&app)?;
    let _ = fs::create_dir_all(&dir);
    crate::platform::open_folder(&dir)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids() {
        assert!(valid_id("hello-tab"));
        assert!(valid_id("a_1"));
        assert!(!valid_id(""));
        assert!(!valid_id("-x"));
        assert!(!valid_id("Hello"));
        assert!(!valid_id("../x"));
        assert!(!valid_id("a--b"));
    }

    #[test]
    fn paths_stay_inside() {
        let d = Path::new("/p");
        assert_eq!(inner_path(d, "index.js"), Some(PathBuf::from("/p/index.js")));
        assert_eq!(inner_path(d, "./dist/main.js"), Some(PathBuf::from("/p/./dist/main.js")));
        assert_eq!(inner_path(d, "../x.js"), None);
        assert_eq!(inner_path(d, "/etc/passwd"), None);
    }

    #[cfg(unix)]
    #[test]
    fn symlinks_cannot_escape() {
        let root = std::env::temp_dir().join(format!("kuro-plg-{}", std::process::id()));
        let dir = root.join("p");
        fs::create_dir_all(&dir).unwrap();
        fs::write(root.join("secret.txt"), "x").unwrap();
        fs::write(dir.join("index.js"), "export function activate() {}").unwrap();
        std::os::unix::fs::symlink(root.join("secret.txt"), dir.join("leak.js")).unwrap();
        assert!(contained_file(&dir, "index.js").is_ok());
        assert!(contained_file(&dir, "leak.js").is_err());
        let _ = fs::remove_dir_all(&root);
    }
}

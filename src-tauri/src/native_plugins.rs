//! Native side of community plugins: a Rust crate inside the plugin folder,
//! with whatever dependencies it wants.
//!
//! Kuro builds the crate on the user's machine (`cargo build --release`, from
//! Settings → Plugins) and runs the binary as a child process. The two sides
//! talk newline-delimited JSON over stdin/stdout:
//!
//! - Kuro → plugin: `{"id": 1, "method": "now_playing", "params": {...}}`
//! - plugin → Kuro: `{"id": 1, "result": ...}` or `{"id": 1, "error": "..."}`
//! - plugin → Kuro, any time: `{"event": "track", "data": ...}`
//!
//! The process starts on the first call, gets its stdin closed when the plugin
//! is turned off (it should exit on EOF) and is killed with Kuro. Its stderr goes
//! to Kuro's log. A crash only fails the pending calls; the next call restarts it.
//! See docs/plugins/README.md, section "Native (Rust) code".

use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const CALL_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Deserialize)]
pub struct NativeManifest {
    /// Crate folder inside the plugin, holding Cargo.toml. Default "native".
    #[serde(default = "default_crate", rename = "crate")]
    pub crate_path: String,
    /// Binary name; default: the package name from Cargo.toml.
    #[serde(default)]
    pub bin: Option<String>,
}

fn default_crate() -> String {
    "native".into()
}

#[derive(Debug, Clone, Serialize)]
pub struct NativeStatus {
    pub crate_dir: String,
    pub binary: String,
    pub built: bool,
    pub running: bool,
}

/// The crate folder, checked to stay inside the plugin and to hold a Cargo.toml.
pub fn crate_dir(plugin_dir: &Path, n: &NativeManifest) -> Result<PathBuf, String> {
    let dir = crate::user_plugins::inner_path(plugin_dir, &n.crate_path)
        .ok_or_else(|| format!("\"native.crate\" ({}) must be a path inside the plugin folder", n.crate_path))?;
    if !dir.join("Cargo.toml").is_file() {
        return Err(format!("native crate: {}/Cargo.toml not found", n.crate_path));
    }
    Ok(dir)
}

/// `name = "…"` under `[package]`; enough for the Cargo.toml files plugins ship.
fn package_name(cargo_toml: &str) -> Option<String> {
    let mut in_package = false;
    for line in cargo_toml.lines() {
        let line = line.trim();
        if line.starts_with('[') {
            in_package = line == "[package]";
            continue;
        }
        if in_package {
            if let Some(rest) = line.strip_prefix("name") {
                let v = rest.trim_start().strip_prefix('=')?.trim();
                return Some(v.trim_matches('"').to_string());
            }
        }
    }
    None
}

fn binary_path(crate_dir: &Path, n: &NativeManifest) -> Result<PathBuf, String> {
    let name = match &n.bin {
        Some(b) => b.clone(),
        None => std::fs::read_to_string(crate_dir.join("Cargo.toml"))
            .ok()
            .and_then(|t| package_name(&t))
            .ok_or("native crate: can't read the package name from Cargo.toml")?,
    };
    if name.is_empty() || !name.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
        return Err(format!("native crate: invalid binary name \"{name}\""));
    }
    let file = if cfg!(windows) { format!("{name}.exe") } else { name };
    Ok(crate_dir.join("target").join("release").join(file))
}

pub fn status(id: &str, plugin_dir: &Path, n: &NativeManifest) -> NativeStatus {
    let dir = crate_dir(plugin_dir, n).unwrap_or_else(|_| plugin_dir.join(&n.crate_path));
    let bin = binary_path(&dir, n).unwrap_or_default();
    NativeStatus {
        crate_dir: dir.to_string_lossy().into(),
        binary: bin.to_string_lossy().into(),
        built: bin.is_file(),
        running: procs().lock().unwrap_or_else(|e| e.into_inner()).contains_key(id),
    }
}

/// Inside an AppImage, Kuro's bundled-library variables would break cargo and
/// the plugin binary (they link against the system libraries).
fn host_env(cmd: &mut Command) -> &mut Command {
    if std::env::var_os("APPIMAGE").is_some() {
        for k in [
            "LD_LIBRARY_PATH", "LD_PRELOAD", "GST_PLUGIN_SYSTEM_PATH", "GST_PLUGIN_SYSTEM_PATH_1_0",
            "GST_PLUGIN_SCANNER", "GIO_MODULE_DIR", "GDK_PIXBUF_MODULE_FILE", "GTK_PATH", "GTK_EXE_PREFIX",
            "GTK_DATA_PREFIX", "PYTHONHOME", "PYTHONPATH", "PERLLIB", "QT_PLUGIN_PATH",
        ] {
            cmd.env_remove(k);
        }
    }
    crate::platform::no_window(cmd)
}

/// `cargo`, also when Kuro was started from a desktop entry without ~/.cargo/bin on PATH.
fn cargo() -> PathBuf {
    if let Some(c) = std::env::var_os("CARGO").map(PathBuf::from).filter(|p| p.is_file()) {
        return c;
    }
    let home = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from);
    let exe = if cfg!(windows) { "cargo.exe" } else { "cargo" };
    if let Some(p) = home.map(|h| h.join(".cargo").join("bin").join(exe)).filter(|p| p.is_file()) {
        return p;
    }
    PathBuf::from(exe)
}

// ---- processes ----

struct Proc {
    child: Child,
    stdin: ChildStdin,
    next_id: u64,
    generation: u64,
}

type Reply = mpsc::Sender<Result<Value, String>>;

fn procs() -> &'static Mutex<HashMap<String, Proc>> {
    static P: OnceLock<Mutex<HashMap<String, Proc>>> = OnceLock::new();
    P.get_or_init(Default::default)
}

fn pending() -> &'static Mutex<HashMap<(String, u64), Reply>> {
    static P: OnceLock<Mutex<HashMap<(String, u64), Reply>>> = OnceLock::new();
    P.get_or_init(Default::default)
}

fn next_generation() -> u64 {
    static G: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(1);
    G.fetch_add(1, std::sync::atomic::Ordering::Relaxed)
}

#[derive(Serialize, Clone)]
struct EventPayload {
    plugin: String,
    event: String,
    data: Value,
}

fn spawn(app: &AppHandle, id: &str) -> Result<Proc, String> {
    let (dir, m) = crate::user_plugins::enabled_plugin(app, id)?;
    let n = m.native.as_ref().ok_or_else(|| format!("Plugin {id} has no native crate"))?;
    let cdir = crate_dir(&dir, n)?;
    let bin = binary_path(&cdir, n)?;
    if !bin.is_file() {
        return Err(format!("Plugin {id}: native part not built yet (Settings → Plugins → Build)"));
    }
    // The binary must really be inside the plugin folder (no symlink out).
    let rel = bin.strip_prefix(&dir).map_err(|_| "binary outside the plugin folder".to_string())?;
    let bin = crate::user_plugins::contained_file(&dir, &rel.to_string_lossy())?;

    let mut child = host_env(
        Command::new(&bin)
            .current_dir(&dir)
            .env("KURO_PLUGIN_ID", id)
            .env("KURO_PLUGIN_DIR", &dir)
            .env("KURO_PLUGIN_API", crate::user_plugins::API_VERSION.to_string())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped()),
    )
    .spawn()
    .map_err(|e| format!("Plugin {id}: can't start {}: {e}", bin.display()))?;

    let stdin = child.stdin.take().ok_or("no stdin")?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let stderr = child.stderr.take().ok_or("no stderr")?;
    let generation = next_generation();

    let pid = id.to_string();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            eprintln!("[plugin:{pid}] {line}");
        }
    });

    let pid = id.to_string();
    let app = app.clone();
    std::thread::spawn(move || {
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let Ok(msg) = serde_json::from_str::<Value>(&line) else {
                eprintln!("[plugin:{pid}] not JSON on stdout: {line}");
                continue;
            };
            if let Some(n) = msg.get("id").and_then(Value::as_u64) {
                let reply = match msg.get("error") {
                    Some(e) if !e.is_null() => Err(e.as_str().map(str::to_string).unwrap_or_else(|| e.to_string())),
                    _ => Ok(msg.get("result").cloned().unwrap_or(Value::Null)),
                };
                if let Some(tx) = pending().lock().unwrap_or_else(|e| e.into_inner()).remove(&(pid.clone(), n)) {
                    let _ = tx.send(reply);
                }
            } else if let Some(event) = msg.get("event").and_then(Value::as_str) {
                let _ = app.emit(
                    "native-plugin-event",
                    EventPayload { plugin: pid.clone(), event: event.to_string(), data: msg.get("data").cloned().unwrap_or(Value::Null) },
                );
            }
        }
        // stdout closed: the process ended. Forget it and fail what was waiting.
        let mut ps = procs().lock().unwrap_or_else(|e| e.into_inner());
        if ps.get(&pid).is_some_and(|p| p.generation == generation) {
            if let Some(mut p) = ps.remove(&pid) {
                let _ = p.child.wait();
            }
        }
        drop(ps);
        pending().lock().unwrap_or_else(|e| e.into_inner()).retain(|(p, _), tx| {
            if p == &pid {
                let _ = tx.send(Err(format!("Plugin {pid}: native process exited")));
                false
            } else {
                true
            }
        });
    });

    Ok(Proc { child, stdin, next_id: 1, generation })
}

fn send(app: &AppHandle, id: &str, method: &str, params: Value) -> Result<mpsc::Receiver<Result<Value, String>>, String> {
    let mut ps = procs().lock().unwrap_or_else(|e| e.into_inner());
    if !ps.contains_key(id) {
        let p = spawn(app, id)?;
        ps.insert(id.to_string(), p);
    }
    let p = ps.get_mut(id).ok_or("process vanished")?;
    let n = p.next_id;
    p.next_id += 1;
    let (tx, rx) = mpsc::channel();
    pending().lock().unwrap_or_else(|e| e.into_inner()).insert((id.to_string(), n), tx);
    let line = serde_json::json!({ "id": n, "method": method, "params": params }).to_string();
    if let Err(e) = writeln!(p.stdin, "{line}").and_then(|_| p.stdin.flush()) {
        pending().lock().unwrap_or_else(|e| e.into_inner()).remove(&(id.to_string(), n));
        if let Some(mut dead) = ps.remove(id) {
            let _ = dead.child.kill();
        }
        return Err(format!("Plugin {id}: native process not reachable: {e}"));
    }
    Ok(rx)
}

/// Closes the plugin's stdin (asks it to exit) and kills it if it lingers.
pub fn stop(id: &str) {
    let Some(mut p) = procs().lock().unwrap_or_else(|e| e.into_inner()).remove(id) else {
        return;
    };
    std::thread::spawn(move || {
        drop(p.stdin);
        for _ in 0..20 {
            if matches!(p.child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let _ = p.child.kill();
        let _ = p.child.wait();
    });
}

pub fn kill_all() {
    for (_, mut p) in procs().lock().unwrap_or_else(|e| e.into_inner()).drain() {
        let _ = p.child.kill();
    }
}

// ---- commands ----

#[tauri::command]
pub async fn native_plugin_call(app: AppHandle, id: String, method: String, params: Option<Value>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let rx = send(&app, &id, &method, params.unwrap_or(Value::Null))?;
        match rx.recv_timeout(CALL_TIMEOUT) {
            Ok(r) => r,
            Err(_) => Err(format!("Plugin {id}: \"{method}\" timed out")),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn native_plugin_stop(id: String) {
    stop(&id);
}

/// Builds the plugin's crate with `cargo build --release`. Returns cargo's output (tail).
#[tauri::command]
pub async fn build_native_plugin(app: AppHandle, id: String) -> Result<String, String> {
    let (dir, m) = crate::user_plugins::enabled_plugin(&app, &id)?;
    let n = m.native.ok_or_else(|| format!("Plugin {id} has no native crate"))?;
    let cdir = crate_dir(&dir, &n)?;
    stop(&id);
    tauri::async_runtime::spawn_blocking(move || {
        let out = host_env(
            Command::new(cargo())
                .args(["build", "--release", "--color", "never", "--manifest-path"])
                .arg(cdir.join("Cargo.toml"))
                .arg("--target-dir")
                .arg(cdir.join("target"))
                .current_dir(&cdir),
        )
        .output()
        .map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "cargo not found: install Rust from https://rustup.rs".to_string()
            } else {
                e.to_string()
            }
        })?;
        let log = String::from_utf8_lossy(&out.stderr);
        let tail: Vec<&str> = log.lines().rev().take(60).collect();
        let tail = tail.into_iter().rev().collect::<Vec<_>>().join("\n");
        if out.status.success() {
            Ok(tail)
        } else {
            Err(tail)
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_package_name() {
        let t = "[package]\nname = \"spotify-native\"\nversion = \"0.1.0\"\n\n[dependencies]\nname = \"x\"\n";
        assert_eq!(package_name(t).as_deref(), Some("spotify-native"));
        assert_eq!(package_name("[dependencies]\nname = \"x\"\n"), None);
    }

    #[test]
    fn crate_must_stay_inside() {
        let n = NativeManifest { crate_path: "../x".into(), bin: None };
        assert!(crate_dir(Path::new("/p"), &n).is_err());
    }

    #[test]
    fn binary_names_are_checked() {
        let n = NativeManifest { crate_path: "native".into(), bin: Some("../../bin/sh".into()) };
        assert!(binary_path(Path::new("/p/native"), &n).is_err());
    }
}

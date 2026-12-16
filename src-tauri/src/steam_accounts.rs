//! Switches between the Steam accounts already remembered on this PC
//! (like TcNo Account Switcher): sets the auto-login account, then restarts
//! Steam. No password is stored: Steam keeps its own "Remember me" token.

use serde::Serialize;
use std::fs;
use std::path::Path;
use std::process::Command;
use std::time::{Duration, Instant};

use crate::steam_local::{detect_steam_path, local_avatar_path};
use crate::vdf::parse_vdf;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct SteamAccount {
    pub steam_id: String,
    pub account_name: String,
    pub persona_name: String,
    pub avatar_path: Option<String>,
    /// Signed in now (auto-login target).
    pub active: bool,
    /// Steam remembers its sign-in: switching needs no password.
    pub remembered: bool,
}

/// Accounts listed in `loginusers.vdf`; `auto_login_user` marks the active one.
pub fn parse_accounts(content: &str, auto_login_user: Option<&str>) -> Vec<SteamAccount> {
    let Ok(parsed) = parse_vdf(content) else { return Vec::new() };
    let Some(users) = parsed.get_ci("users").and_then(|u| u.as_map()) else { return Vec::new() };
    let flag = |v: &crate::vdf::VdfValue, k: &str| v.get_str_ci(k).map(|s| s.trim() == "1").unwrap_or(false);
    let mut out: Vec<(u64, SteamAccount)> = users
        .iter()
        .filter(|(id, _)| id.trim().parse::<u64>().is_ok())
        .map(|(id, v)| {
            let account_name = v.get_str_ci("AccountName").unwrap_or_default().trim().to_string();
            let active = match auto_login_user {
                Some(user) if !user.is_empty() => account_name.eq_ignore_ascii_case(user),
                _ => flag(v, "MostRecent") || flag(v, "AutoLogin"),
            };
            let ts = v.get_str_ci("Timestamp").and_then(|s| s.trim().parse().ok()).unwrap_or(0);
            (
                ts,
                SteamAccount {
                    steam_id: id.trim().to_string(),
                    persona_name: v.get_str_ci("PersonaName").unwrap_or(&account_name).trim().to_string(),
                    account_name,
                    avatar_path: None,
                    active,
                    remembered: flag(v, "RememberPassword"),
                },
            )
        })
        .filter(|(_, a)| !a.account_name.is_empty())
        .collect();
    out.sort_by_key(|(ts, _)| std::cmp::Reverse(*ts));
    out.into_iter().map(|(_, a)| a).collect()
}

/// Marks `account_name` as the auto-login account in `loginusers.vdf`:
/// inside each user block, the flag values follow its AccountName. The
/// file's layout is kept, only those values change.
pub fn set_auto_login_flags(content: &str, account_name: &str) -> String {
    let lines: Vec<&str> = content.lines().collect();
    let mut out = String::with_capacity(content.len());
    let mut i = 0;
    while i < lines.len() {
        let t = lines[i].trim();
        let is_user = t.starts_with('"') && t.trim_matches('"').parse::<u64>().is_ok();
        if is_user && lines.get(i + 1).map(|l| l.trim() == "{").unwrap_or(false) {
            // Collect the block.
            let start = i;
            let mut end = i + 2;
            while end < lines.len() && lines[end].trim() != "}" {
                end += 1;
            }
            let block = &lines[start..=end.min(lines.len() - 1)];
            let name = block
                .iter()
                .find_map(|l| {
                    let parts: Vec<&str> = l.trim().split('"').collect();
                    (parts.len() >= 4 && parts[1].eq_ignore_ascii_case("AccountName")).then(|| parts[3].to_string())
                })
                .unwrap_or_default();
            let target = name.eq_ignore_ascii_case(account_name);
            for l in block {
                let trimmed = l.trim_start();
                let parts: Vec<&str> = trimmed.split('"').collect();
                if parts.len() >= 4 && matches!(parts[1].to_ascii_lowercase().as_str(), "mostrecent" | "autologin" | "allowautologin") {
                    let indent = &l[..l.len() - trimmed.len()];
                    out.push_str(&format!("{indent}\"{}\"\t\t\"{}\"\n", parts[1], if target { 1 } else { 0 }));
                } else {
                    out.push_str(l);
                    out.push('\n');
                }
            }
            i = end + 1;
            continue;
        }
        out.push_str(lines[i]);
        out.push('\n');
        i += 1;
    }
    out
}

#[cfg(target_os = "windows")]
fn auto_login_user() -> Option<String> {
    use winreg::enums::HKEY_CURRENT_USER;
    winreg::RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Valve\Steam")
        .ok()?
        .get_value::<String, _>("AutoLoginUser")
        .ok()
}

#[cfg(not(target_os = "windows"))]
fn auto_login_user() -> Option<String> {
    None
}

pub fn list_accounts() -> Vec<SteamAccount> {
    let Some(steam) = detect_steam_path() else { return Vec::new() };
    let Ok(content) = fs::read_to_string(steam.join("config").join("loginusers.vdf")) else { return Vec::new() };
    let mut accounts = parse_accounts(&content, auto_login_user().as_deref());
    for a in &mut accounts {
        a.avatar_path = local_avatar_path(&steam, &a.steam_id);
    }
    accounts
}

pub fn steam_running() -> bool {
    let mut sys = sysinfo::System::new();
    sys.refresh_processes(sysinfo::ProcessesToUpdate::All, true);
    sys.processes()
        .values()
        .any(|p| p.name().to_string_lossy().eq_ignore_ascii_case("steam.exe") || p.name().to_string_lossy() == "steam")
}

/// Asks Steam to quit and waits for it (forced after 20 s).
#[cfg(target_os = "windows")]
pub fn close_steam(exe: &Path) {
    if !steam_running() {
        return;
    }
    let _ = Command::new(exe).arg("-shutdown").spawn();
    let started = Instant::now();
    while steam_running() && started.elapsed() < Duration::from_secs(20) {
        std::thread::sleep(Duration::from_millis(400));
    }
    if steam_running() {
        let mut kill = Command::new("taskkill");
        kill.args(["/IM", "steam.exe", "/F"]);
        crate::platform::no_window(&mut kill);
        let _ = kill.status();
        std::thread::sleep(Duration::from_millis(800));
    }
}

/// Makes `account_name` the auto-login account and restarts Steam on it.
#[cfg(target_os = "windows")]
pub fn switch_account(account_name: &str) -> Result<(), String> {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_SET_VALUE};
    let steam = detect_steam_path().ok_or_else(|| crate::tr!("Steam introuvable", "Steam not found"))?;
    let exe = steam.join("steam.exe");
    let accounts = list_accounts();
    let target = accounts
        .iter()
        .find(|a| a.account_name.eq_ignore_ascii_case(account_name))
        .ok_or_else(|| crate::tr!("Compte Steam introuvable sur ce PC", "Steam account not found on this PC"))?;
    if !target.remembered {
        return Err(crate::tr!(
            "Connectez-vous une fois à ce compte dans Steam avec « Se souvenir de moi », puis réessayez.",
            "Sign in to this account once in Steam with \"Remember me\", then try again."
        ));
    }

    // 1. Close Steam cleanly (it rewrites loginusers.vdf on exit).
    close_steam(&exe);

    // 2. Auto-login target: registry + loginusers.vdf flags.
    let key = winreg::RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey_with_flags(r"Software\Valve\Steam", KEY_SET_VALUE)
        .map_err(|e| crate::tr!("Registre Steam inaccessible : {e}", "Couldn't open Steam's registry key: {e}"))?;
    key.set_value("AutoLoginUser", &target.account_name)
        .map_err(|e| crate::tr!("Écriture du registre impossible : {e}", "Couldn't write the registry: {e}"))?;
    let _ = key.set_value("RememberPassword", &1u32);
    let users = steam.join("config").join("loginusers.vdf");
    if let Ok(content) = fs::read_to_string(&users) {
        let _ = fs::write(&users, set_auto_login_flags(&content, &target.account_name));
    }

    // 3. Start Steam on the new account.
    Command::new(&exe)
        .current_dir(Path::new(&steam))
        .spawn()
        .map_err(|e| crate::tr!("Impossible de relancer Steam : {e}", "Couldn't restart Steam: {e}"))?;
    Ok(())
}

#[cfg(not(target_os = "windows"))]
pub fn switch_account(_account_name: &str) -> Result<(), String> {
    Err(crate::tr!("Changement de compte Steam disponible sur Windows", "Steam account switching is available on Windows"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "\"users\"\n{\n\t\"76561199823069613\"\n\t{\n\t\t\"AccountName\"\t\t\"alice\"\n\t\t\"PersonaName\"\t\t\"Alice\"\n\t\t\"RememberPassword\"\t\t\"1\"\n\t\t\"AutoLogin\"\t\t\"1\"\n\t\t\"timestamp\"\t\t\"1797006921\"\n\t}\n\t\"76561198615028718\"\n\t{\n\t\t\"AccountName\"\t\t\"bob\"\n\t\t\"PersonaName\"\t\t\"Bob\"\n\t\t\"RememberPassword\"\t\t\"1\"\n\t\t\"AutoLogin\"\t\t\"0\"\n\t\t\"timestamp\"\t\t\"1795347679\"\n\t}\n}\n";

    #[test]
    fn accounts_are_listed_newest_first() {
        let a = parse_accounts(SAMPLE, None);
        assert_eq!(a.iter().map(|x| x.account_name.as_str()).collect::<Vec<_>>(), ["alice", "bob"]);
        assert!(a[0].active && !a[1].active && a[1].remembered);
        let b = parse_accounts(SAMPLE, Some("BOB"));
        assert!(!b[0].active && b[1].active);
    }

    #[test]
    fn switching_moves_the_auto_login_flag() {
        let out = set_auto_login_flags(SAMPLE, "bob");
        let a = parse_accounts(&out, None);
        assert!(!a.iter().find(|x| x.account_name == "alice").unwrap().active);
        assert!(a.iter().find(|x| x.account_name == "bob").unwrap().active);
        // Layout kept: same lines apart from the flag values.
        assert_eq!(out.lines().count(), SAMPLE.lines().count());
        assert!(out.contains("\t\t\"PersonaName\"\t\t\"Bob\""));
    }
}

#[cfg(test)]
mod real {
    /// Read-only check on this PC: `cargo test -- --ignored steam_accounts_real --nocapture`
    #[test]
    #[ignore]
    fn steam_accounts_real() {
        for a in super::list_accounts() {
            println!("account: active={} remembered={} avatar={}", a.active, a.remembered, a.avatar_path.is_some());
        }
    }
}

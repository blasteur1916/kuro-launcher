//! Achievements from Steam's local cache (`appcache/stats`), so the tracker
//! works with a private profile and offline.
//!
//! - `UserGameStatsSchema_<appid>.bin`: achievement list (names, icons, bits).
//! - `UserGameStats_<accountid>_<appid>.bin`: the user's unlocked bits + times.
//!
//! Both are binary KeyValues.

use std::collections::HashMap;
use std::path::Path;

use crate::models::{GameAchievementsSummary, SteamAchievementItem};

#[derive(Debug, Clone, PartialEq)]
pub enum Kv {
    Map(Vec<(String, Kv)>),
    Str(String),
    Int(i64),
    Float(f32),
}

impl Kv {
    pub fn get(&self, key: &str) -> Option<&Kv> {
        match self {
            Kv::Map(items) => items.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map(|(_, v)| v),
            _ => None,
        }
    }

    fn entries(&self) -> &[(String, Kv)] {
        match self {
            Kv::Map(items) => items,
            _ => &[],
        }
    }

    fn as_i64(&self) -> Option<i64> {
        match self {
            Kv::Int(v) => Some(*v),
            Kv::Str(s) => s.trim().parse().ok(),
            Kv::Float(f) => Some(*f as i64),
            Kv::Map(_) => None,
        }
    }

    fn as_str(&self) -> Option<&str> {
        match self {
            Kv::Str(s) => Some(s),
            _ => None,
        }
    }
}

/// Parses binary KeyValues (the root is an implicit map).
pub fn parse_binary_kv(data: &[u8]) -> Option<Kv> {
    let mut pos = 0;
    parse_map(data, &mut pos, 0)
}

fn read_cstr(data: &[u8], pos: &mut usize) -> Option<String> {
    let rest = data.get(*pos..)?;
    let end = rest.iter().position(|&b| b == 0)?;
    let s = String::from_utf8_lossy(&rest[..end]).into_owned();
    *pos += end + 1;
    Some(s)
}

fn read_bytes<const N: usize>(data: &[u8], pos: &mut usize) -> Option<[u8; N]> {
    let bytes: [u8; N] = data.get(*pos..*pos + N)?.try_into().ok()?;
    *pos += N;
    Some(bytes)
}

fn parse_map(data: &[u8], pos: &mut usize, depth: usize) -> Option<Kv> {
    if depth > 32 {
        return None;
    }
    let mut items = Vec::new();
    while *pos < data.len() {
        let kind = data[*pos];
        *pos += 1;
        if kind == 0x08 || kind == 0x0B {
            break;
        }
        let name = read_cstr(data, pos)?;
        let value = match kind {
            0x00 => parse_map(data, pos, depth + 1)?,
            0x01 => Kv::Str(read_cstr(data, pos)?),
            0x02 | 0x04 | 0x06 => Kv::Int(i32::from_le_bytes(read_bytes::<4>(data, pos)?) as i64),
            0x03 => Kv::Float(f32::from_le_bytes(read_bytes::<4>(data, pos)?)),
            0x07 | 0x0A => Kv::Int(i64::from_le_bytes(read_bytes::<8>(data, pos)?)),
            _ => return None,
        };
        items.push((name, value));
    }
    Some(Kv::Map(items))
}

/// Localized display string: the UI language, then English, then any.
fn localized(node: Option<&Kv>, steam_lang: &str) -> String {
    match node {
        Some(Kv::Str(s)) => s.clone(),
        Some(map @ Kv::Map(_)) => map
            .get(steam_lang)
            .or_else(|| map.get("english"))
            .and_then(Kv::as_str)
            .or_else(|| map.entries().iter().find(|(k, _)| k != "token").and_then(|(_, v)| v.as_str()))
            .unwrap_or_default()
            .to_string(),
        _ => String::new(),
    }
}

/// Combines a schema and a user stats file into a summary.
pub fn build_summary(appid: &str, schema: &Kv, user: Option<&Kv>, steam_lang: &str) -> Option<GameAchievementsSummary> {
    let stats = schema.entries().first().map(|(_, v)| v)?.get("stats")?;
    let cache = user.and_then(|u| u.get("cache"));
    let mut achievements = Vec::new();

    for (stat_id, stat) in stats.entries() {
        let Some(bits) = stat.get("bits") else { continue };
        let user_stat = cache.and_then(|c| c.get(stat_id));
        let data = user_stat.and_then(|s| s.get("data")).and_then(Kv::as_i64).unwrap_or(0) as u32;
        let times = user_stat.and_then(|s| s.get("AchievementTimes"));

        for (bit_key, bit) in bits.entries() {
            let Some(index) = bit.get("bit").and_then(Kv::as_i64).or_else(|| bit_key.parse().ok()) else {
                continue;
            };
            if !(0..32).contains(&index) {
                continue;
            }
            let unlocked = data & (1u32 << index) != 0;
            let display = bit.get("display");
            let icon = display
                .and_then(|d| d.get(if unlocked { "icon" } else { "icon_gray" }))
                .and_then(Kv::as_str)
                .unwrap_or_default();
            let unlock_time = times
                .and_then(|t| t.get(&index.to_string()))
                .and_then(Kv::as_i64)
                .filter(|t| unlocked && *t > 0)
                .map(|t| t as u64);
            achievements.push(SteamAchievementItem {
                api_name: bit.get("name").and_then(Kv::as_str).unwrap_or_default().to_string(),
                name: localized(display.and_then(|d| d.get("name")), steam_lang),
                description: localized(display.and_then(|d| d.get("desc")), steam_lang),
                icon_url: if icon.is_empty() {
                    String::new()
                } else {
                    format!("https://cdn.cloudflare.steamstatic.com/steamcommunity/public/images/apps/{appid}/{icon}")
                },
                unlocked,
                unlock_time,
            });
        }
    }

    if achievements.is_empty() {
        return None;
    }
    let total = achievements.len();
    let unlocked = achievements.iter().filter(|a| a.unlocked).count();
    Some(GameAchievementsSummary {
        appid: appid.to_string(),
        total,
        unlocked,
        percent: ((unlocked * 100) / total) as u32,
        achievements,
        source: "local".to_string(),
    })
}

/// Reads a game's achievements from Steam's cache for the signed-in account.
pub fn read_local_achievements(steam_path: &Path, account_id: u64, appid: &str, steam_lang: &str) -> Option<GameAchievementsSummary> {
    let dir = steam_path.join("appcache").join("stats");
    let schema = parse_binary_kv(&std::fs::read(dir.join(format!("UserGameStatsSchema_{appid}.bin"))).ok()?)?;
    let user = std::fs::read(dir.join(format!("UserGameStats_{account_id}_{appid}.bin")))
        .ok()
        .and_then(|d| parse_binary_kv(&d));
    build_summary(appid, &schema, user.as_ref(), steam_lang)
}

/// App ids that have a local stats file for this account (games played here).
pub fn local_stats_appids(steam_path: &Path, account_id: u64) -> HashMap<String, std::time::SystemTime> {
    let prefix = format!("UserGameStats_{account_id}_");
    let mut out = HashMap::new();
    if let Ok(entries) = std::fs::read_dir(steam_path.join("appcache").join("stats")) {
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if let Some(appid) = name.strip_prefix(&prefix).and_then(|r| r.strip_suffix(".bin")) {
                let modified = e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH);
                out.insert(appid.to_string(), modified);
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn map(name: &str, body: Vec<u8>) -> Vec<u8> {
        let mut v = vec![0x00];
        v.extend(name.as_bytes());
        v.push(0);
        v.extend(body);
        v.push(0x08);
        v
    }
    fn s(name: &str, value: &str) -> Vec<u8> {
        let mut v = vec![0x01];
        v.extend(name.as_bytes());
        v.push(0);
        v.extend(value.as_bytes());
        v.push(0);
        v
    }
    fn i(name: &str, value: i32) -> Vec<u8> {
        let mut v = vec![0x02];
        v.extend(name.as_bytes());
        v.push(0);
        v.extend(value.to_le_bytes());
        v
    }

    #[test]
    fn local_stats_give_unlocked_bits_and_times() {
        let bit = |n: &str, en: &str, fr: &str| {
            let display = [map("name", [s("english", en), s("french", fr)].concat()), s("icon", "a.jpg"), s("icon_gray", "b.jpg")].concat();
            [s("name", n), map("display", display)].concat()
        };
        let bits = [map("0", bit("FIRST", "First", "Premier")), map("1", bit("SECOND", "Second", "Second"))].concat();
        let mut schema = map("42", map("stats", map("2", map("bits", bits))));
        schema.push(0x08);
        let times = map("AchievementTimes", i("0", 1_700_000_000));
        let mut user = map("cache", [i("crc", 1), map("2", [i("data", 1), times].concat())].concat());
        user.push(0x08);

        let schema = parse_binary_kv(&schema).unwrap();
        let user = parse_binary_kv(&user).unwrap();
        let sum = build_summary("42", &schema, Some(&user), "french").unwrap();
        assert_eq!((sum.total, sum.unlocked, sum.percent), (2, 1, 50));
        assert_eq!(sum.achievements[0].name, "Premier");
        assert_eq!(sum.achievements[0].unlock_time, Some(1_700_000_000));
        assert!(sum.achievements[0].icon_url.ends_with("/42/a.jpg"));
        assert!(!sum.achievements[1].unlocked);
        assert!(sum.achievements[1].icon_url.ends_with("/42/b.jpg"));
    }

    /// Reads the real cache of the signed-in account: `cargo test -- --ignored local_achievements_scan --nocapture`
    #[test]
    #[ignore]
    fn local_achievements_scan() {
        let steam = crate::steam_local::detect_steam_path().expect("steam");
        let account = crate::steam_local::detect_active_steam_account().expect("account");
        for appid in local_stats_appids(&steam, account.account_id).keys() {
            if let Some(sum) = read_local_achievements(&steam, account.account_id, appid, "english") {
                let first = sum.achievements.iter().find(|a| a.unlocked).map(|a| a.name.clone()).unwrap_or_default();
                println!("{appid}: {}/{} {first}", sum.unlocked, sum.total);
            }
        }
    }

    #[test]
    fn truncated_data_is_rejected() {
        assert!(parse_binary_kv(&[0x02, b'x', 0, 1]).is_none());
    }
}

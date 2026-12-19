//! Roblox experiences in the library, added by name or link without opening
//! Roblox: each one starts straight into its game (`roblox://` link).
//! Data from Roblox's public web APIs (search, universes, thumbnails).

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::models::Game;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RobloxExperience {
    pub place_id: u64,
    pub universe_id: u64,
    pub name: String,
    /// Square icon (library cover).
    #[serde(default)]
    pub icon_url: String,
    /// Wide screenshot (background).
    #[serde(default)]
    pub thumb_url: String,
}

pub const ID_PREFIX: &str = "roblox_place_";

/// Place id in a pasted link ("roblox.com/games/17625359962/RIVALS") or a bare number.
pub fn place_id_in(text: &str) -> Option<u64> {
    let t = text.trim();
    if let Ok(id) = t.parse::<u64>() {
        return Some(id);
    }
    let rest = t.split("/games/").nth(1).or_else(|| t.split("placeId=").nth(1))?;
    rest.chars().take_while(char::is_ascii_digit).collect::<String>().parse().ok()
}

/// Roblox names carry emoji tags ("[🏆] RIVALS"): drop leading bracket tags.
pub fn clean_name(name: &str) -> String {
    let mut s = name.trim();
    while let Some(rest) = s.strip_prefix('[').and_then(|r| r.split_once(']')).map(|(_, r)| r.trim_start()) {
        if rest.is_empty() {
            break;
        }
        s = rest;
    }
    s.to_string()
}

async fn get_json(url: &str) -> Option<Value> {
    let client = reqwest::Client::builder().timeout(std::time::Duration::from_secs(12)).build().ok()?;
    let resp = client.get(url).header("User-Agent", "Kuro Launcher").send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.json().await.ok()
}

/// Search by name, or resolve a pasted link / place id.
pub async fn search(query: &str) -> Vec<RobloxExperience> {
    let mut found: Vec<(u64, u64, String)> = Vec::new();
    if let Some(place) = place_id_in(query) {
        let universe = get_json(&format!("https://apis.roblox.com/universes/v1/places/{place}/universe"))
            .await
            .and_then(|v| v.get("universeId")?.as_u64());
        if let Some(universe) = universe {
            let name = get_json(&format!("https://games.roblox.com/v1/games?universeIds={universe}"))
                .await
                .and_then(|v| v.get("data")?.get(0)?.get("name")?.as_str().map(str::to_string))
                .unwrap_or_else(|| format!("Roblox {place}"));
            found.push((place, universe, name));
        }
    } else if !query.trim().is_empty() {
        let q: String = url_encode(query.trim());
        let url = format!("https://apis.roblox.com/search-api/omni-search?searchQuery={q}&sessionId=00000000-0000-4000-8000-00000000c0de&pageType=all");
        if let Some(v) = get_json(&url).await {
            found = parse_search(&v);
        }
    }
    found.truncate(12);
    if found.is_empty() {
        return Vec::new();
    }
    let ids = found.iter().map(|(_, u, _)| u.to_string()).collect::<Vec<_>>().join(",");
    let icons = get_json(&format!("https://thumbnails.roblox.com/v1/games/icons?universeIds={ids}&size=512x512&format=Png&isCircular=false")).await;
    let thumbs = get_json(&format!("https://thumbnails.roblox.com/v1/games/multiget/thumbnails?universeIds={ids}&countPerUniverse=1&size=768x432&format=Png")).await;
    let image = |v: &Option<Value>, id: u64, key: &str| -> String {
        v.as_ref()
            .and_then(|v| v.get("data")?.as_array().cloned())
            .unwrap_or_default()
            .iter()
            .find(|d| d.get(key).and_then(Value::as_u64) == Some(id))
            .and_then(|d| {
                d.get("imageUrl")
                    .or_else(|| d.get("thumbnails")?.get(0)?.get("imageUrl"))
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
            .unwrap_or_default()
    };
    found
        .into_iter()
        .map(|(place_id, universe_id, name)| RobloxExperience {
            place_id,
            universe_id,
            name: clean_name(&name),
            icon_url: image(&icons, universe_id, "targetId"),
            thumb_url: image(&thumbs, universe_id, "universeId"),
        })
        .collect()
}

/// Games of an omni-search answer: (place, universe, name).
fn parse_search(v: &Value) -> Vec<(u64, u64, String)> {
    v.get("searchResults")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|g| g.get("contentGroupType").and_then(Value::as_str) == Some("Game"))
        .flat_map(|g| g.get("contents").and_then(Value::as_array).cloned().unwrap_or_default())
        .filter_map(|c| {
            Some((
                c.get("rootPlaceId")?.as_u64()?,
                c.get("universeId")?.as_u64()?,
                c.get("name")?.as_str()?.to_string(),
            ))
        })
        .collect()
}

fn url_encode(s: &str) -> String {
    s.bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
            _ => format!("%{b:02X}"),
        })
        .collect()
}

/// Library entry for a saved experience.
pub fn to_game(e: &RobloxExperience) -> Game {
    Game {
        id: format!("{ID_PREFIX}{}", e.place_id),
        appid: Some(e.place_id.to_string()),
        name: e.name.clone(),
        source: "roblox".to_string(),
        size_on_disk: 0,
        last_played: 0,
        playtime_minutes: 0,
        playtime_2weeks_minutes: 0,
        install_dir: None,
        exe_path: None,
        hero_url: e.thumb_url.clone(),
        logo_url: String::new(),
        cover_url: e.icon_url.clone(),
        icon_url: e.icon_url.clone(),
        is_favorite: false,
        tag: "Roblox".to_string(),
    }
}

/// Starts the experience straight away (Roblox opens on it, no website).
pub fn launch(place_id: &str) -> Result<(), String> {
    let place: u64 = place_id.parse().map_err(|_| format!("Invalid Roblox place: {place_id}"))?;
    crate::platform::open_uri(&format!("roblox://experiences/start?placeId={place}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_names_and_search_results_are_read() {
        assert_eq!(place_id_in("https://www.roblox.com/games/17625359962/RIVALS"), Some(17625359962));
        assert_eq!(place_id_in("17625359962"), Some(17625359962));
        assert_eq!(place_id_in("roblox://experiences/start?placeId=42"), Some(42));
        assert_eq!(place_id_in("rivals"), None);
        assert_eq!(clean_name("[🏆] RIVALS"), "RIVALS");
        assert_eq!(clean_name("[FPS] [NEW] One Tap"), "One Tap");
        assert_eq!(clean_name("[only tag]"), "[only tag]");
        let v: Value = serde_json::from_str(
            r#"{"searchResults":[{"contentGroupType":"Game","contents":[{"universeId":6035872082,"rootPlaceId":17625359962,"name":"RIVALS"}]},{"contentGroupType":"User","contents":[{"name":"x"}]}]}"#,
        )
        .unwrap();
        assert_eq!(parse_search(&v), vec![(17625359962, 6035872082, "RIVALS".to_string())]);
    }
}

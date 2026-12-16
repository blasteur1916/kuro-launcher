//! VALORANT has no game-event API for third-party apps, so kills are read from
//! the kill feed (OCR) and matched against the signed-in player's Riot name.
//! The Riot Client's local API (its lockfile) gives that name and whether a
//! match is being played (`sessionLoopState`), which brackets a match for the
//! end-of-match clip recap and keeps menus / agent select out of the OCR.

use serde_json::Value;

use crate::ocr::OcrWord;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

struct RiotApi {
    port: String,
    auth: String,
}

fn lockfile_path() -> Option<PathBuf> {
    std::env::var_os("LOCALAPPDATA")
        .map(|d| PathBuf::from(d).join("Riot Games").join("Riot Client").join("Config").join("lockfile"))
}

fn base64_encode(input: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b = [chunk[0], *chunk.get(1).unwrap_or(&0), *chunk.get(2).unwrap_or(&0)];
        let n = (b[0] as u32) << 16 | (b[1] as u32) << 8 | b[2] as u32;
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(T[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

/// `Riot Client:<pid>:<port>:<password>:https`
fn riot_api() -> Option<RiotApi> {
    let raw = std::fs::read_to_string(lockfile_path()?).ok()?;
    let parts: Vec<&str> = raw.trim().split(':').collect();
    if parts.len() < 5 {
        return None;
    }
    Some(RiotApi {
        port: parts[2].to_string(),
        auth: format!("Basic {}", base64_encode(format!("riot:{}", parts[3]).as_bytes())),
    })
}

fn get_json(path: &str) -> Option<Value> {
    let api = riot_api()?;
    let client = reqwest::Client::builder()
        // The local API uses Riot's self-signed certificate on 127.0.0.1 only.
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_millis(1500))
        .build()
        .ok()?;
    let url = format!("https://127.0.0.1:{}{path}", api.port);
    tauri::async_runtime::block_on(async {
        let resp = client.get(url).header("Authorization", api.auth).send().await.ok()?;
        if !resp.status().is_success() {
            return None;
        }
        resp.json::<Value>().await.ok()
    })
}

/// One of the player's kills from Riot's own record of the match.
#[derive(Debug, Clone, PartialEq)]
pub struct MatchKill {
    /// Round index (0-based).
    pub round: u32,
    pub at: SystemTime,
    pub victim: String,
}

/// The finished match as Riot recorded it: the ground truth for clips.
#[derive(Debug, Clone, Default)]
pub struct MatchRecord {
    pub id: String,
    /// `gameStartMillis`.
    pub start: Option<SystemTime>,
    pub kills: Vec<MatchKill>,
}

impl MatchRecord {
    /// Rounds worth a clip: (first kill, last kill, kills) with `min_kills`+ kills.
    pub fn round_highlights(&self, min_kills: u32) -> Vec<(SystemTime, SystemTime, u32)> {
        let mut rounds: Vec<u32> = self.kills.iter().map(|k| k.round).collect();
        rounds.dedup();
        rounds
            .into_iter()
            .filter_map(|r| {
                let ks: Vec<&MatchKill> = self.kills.iter().filter(|k| k.round == r).collect();
                let n = ks.len() as u32;
                (n >= min_kills.max(1)).then(|| (ks[0].at, ks[ks.len() - 1].at, n))
            })
            .collect()
    }
}

/// Riot's match clock vs this PC's: the shift (ms, PC minus Riot) that lines
/// the most Riot kills up with a kill read live (OCR reads it 0-3 s late).
/// None when too few line up to trust it: then nothing must be changed.
pub fn align_match_clock(live: &[SystemTime], riot: &[SystemTime]) -> Option<i64> {
    let ms = |a: SystemTime, b: SystemTime| match a.duration_since(b) {
        Ok(d) => d.as_millis() as i64,
        Err(e) => -(e.duration().as_millis() as i64),
    };
    let mut best: Option<(usize, i64, i64)> = None;
    for l in live {
        for k in riot {
            let off = ms(*l, *k);
            if off.abs() > 15 * 60_000 {
                continue;
            }
            let (mut score, mut error) = (0usize, 0i64);
            for r in riot {
                if let Some(e) = live.iter().map(|l2| (ms(*l2, *r) - off).abs()).filter(|e| *e <= 3000).min() {
                    score += 1;
                    error += e;
                }
            }
            let better = match best {
                None => true,
                Some((s, e, _)) => score > s || (score == s && error < e),
            };
            if better {
                best = Some((score, error, off));
            }
        }
    }
    let (score, _, off) = best?;
    let distinct = |mut v: Vec<SystemTime>| {
        v.sort();
        v.dedup_by(|a, b| a.duration_since(*b).unwrap_or_default() < Duration::from_millis(500));
        v.len()
    };
    // Live reads (at different moments) that land on a Riot kill: one read
    // can sit between two close kills by chance, two can't.
    let used: Vec<SystemTime> = live
        .iter()
        .copied()
        .filter(|l| riot.iter().any(|r| (ms(*l, *r) - off).abs() <= 3000))
        .collect();
    let needed = distinct(live.to_vec()).min(riot.len()).div_ceil(2).max(2);
    (score >= needed && distinct(used) >= 2).then_some(off)
}

/// Reads `match-details`: every kill by `puuid`, at `gameStartMillis + gameTime`.
pub fn parse_match_details(v: &Value, puuid: &str) -> Option<MatchRecord> {
    let info = v.get("matchInfo")?;
    let id = info.get("matchId")?.as_str()?.to_string();
    let start_ms = info.get("gameStartMillis")?.as_u64()?;
    let to_time = |game_ms: u64| SystemTime::UNIX_EPOCH + Duration::from_millis(start_ms + game_ms);
    let mut kills: Vec<MatchKill> = Vec::new();
    let mut push = |k: &Value, round_hint: Option<u32>| {
        if k.get("killer").and_then(|x| x.as_str()) != Some(puuid) {
            return;
        }
        let Some(game_ms) = k.get("gameTime").and_then(|x| x.as_u64()) else { return };
        let round = k.get("round").and_then(|x| x.as_u64()).map(|r| r as u32).or(round_hint).unwrap_or(0);
        let victim = k.get("victim").and_then(|x| x.as_str()).unwrap_or_default().to_string();
        let kill = MatchKill { round, at: to_time(game_ms), victim };
        if !kills.contains(&kill) {
            kills.push(kill);
        }
    };
    if let Some(list) = v.get("kills").and_then(|k| k.as_array()) {
        for k in list {
            push(k, None);
        }
    } else if let Some(rounds) = v.get("roundResults").and_then(|r| r.as_array()) {
        for r in rounds {
            let n = r.get("roundNum").and_then(|x| x.as_u64()).map(|x| x as u32);
            for ps in r.get("playerStats").and_then(|p| p.as_array()).into_iter().flatten() {
                for k in ps.get("kills").and_then(|k| k.as_array()).into_iter().flatten() {
                    push(k, n);
                }
            }
        }
    }
    kills.sort_by_key(|k| k.at);
    Some(MatchRecord { id, start: Some(to_time(0)), kills })
}

/// Riot's remote "pd" endpoints, with the signed-in player's own tokens
/// (the same requests the game client and stats sites make, read-only).
async fn riot_pd_json(path: &str) -> Option<Value> {
    let api = riot_api()?;
    let local = reqwest::Client::builder()
        .danger_accept_invalid_certs(true)
        .timeout(Duration::from_secs(5))
        .build()
        .ok()?;
    let local_get = |p: &str| local.get(format!("https://127.0.0.1:{}{p}", api.port)).header("Authorization", api.auth.clone());
    let tokens: Value = local_get("/entitlements/v1/token").send().await.ok()?.json().await.ok()?;
    let access = tokens.get("accessToken")?.as_str()?.to_string();
    let entitlement = tokens.get("token")?.as_str()?.to_string();
    let sessions: Value = local_get("/product-session/v1/external-sessions").send().await.ok()?.json().await.ok()?;
    let log = std::fs::read_to_string(PathBuf::from(std::env::var("LOCALAPPDATA").ok()?).join(r"VALORANT\Saved\Logs\ShooterGame.log")).unwrap_or_default();
    let version = sessions
        .as_object()
        .and_then(|m| m.values().find(|s| s.get("productId").and_then(|p| p.as_str()) == Some("valorant")))
        .and_then(|s| s.get("version").and_then(|v| v.as_str()).map(str::to_string))
        .or_else(|| log.split("CI server version: ").nth(1).and_then(|r| r.split_whitespace().next()).map(str::to_string));
    // Last resort: the public version API used by the community tools.
    let version = match version {
        Some(v) => v,
        None => {
            let v: Value = reqwest::get("https://valorant-api.com/v1/version").await.ok()?.json().await.ok()?;
            v.get("data")?.get("riotClientVersion")?.as_str()?.to_string()
        }
    };
    // Shard from the URLs the game itself called ("https://pd.eu.a.pvp.net/...").
    let shard: String = log.split("https://pd.").nth(1)?.chars().take_while(|c| c.is_ascii_alphabetic()).collect();
    if shard.is_empty() {
        return None;
    }
    let platform = base64_encode(
        br#"{"platformType":"PC","platformOS":"Windows","platformOSVersion":"10.0.19042.1.256.64bit","platformChipset":"Unknown"}"#,
    );
    let remote = reqwest::Client::builder().timeout(Duration::from_secs(15)).build().ok()?;
    let resp = remote
        .get(format!("https://pd.{shard}.a.pvp.net{path}"))
        .header("Authorization", format!("Bearer {access}"))
        .header("X-Riot-Entitlements-JWT", entitlement)
        .header("X-Riot-ClientPlatform", platform)
        .header("X-Riot-ClientVersion", version)
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.json().await.ok()
}

/// The player's latest match as Riot recorded it (None until Riot has it,
/// usually within a minute of the end).
pub async fn last_match_record() -> Option<MatchRecord> {
    let (_, puuid) = local_player()?;
    let history = riot_pd_json(&format!("/match-history/v1/history/{puuid}?startIndex=0&endIndex=1")).await?;
    let id = history.get("History")?.as_array()?.first()?.get("MatchID")?.as_str()?.to_string();
    let details = riot_pd_json(&format!("/match-details/v1/matches/{id}")).await?;
    parse_match_details(&details, &puuid)
}

/// Signed-in player: (Riot game name, puuid). Cached once found.
pub fn local_player() -> Option<(String, String)> {
    static CACHE: Mutex<Option<(String, String)>> = Mutex::new(None);
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    if cache.is_none() {
        let session = get_json("/chat/v1/session")?;
        let name = session.get("game_name")?.as_str()?.trim().to_string();
        let puuid = session.get("puuid")?.as_str()?.to_string();
        if name.is_empty() {
            return None;
        }
        *cache = Some((name, puuid));
    }
    cache.clone()
}

/// "MENUS", "PREGAME" (agent select) or "INGAME".
pub fn session_loop_state() -> Option<String> {
    let (_, puuid) = local_player()?;
    let presences = get_json("/chat/v4/presences")?;
    let mine = presences.get("presences")?.as_array()?.iter().find(|p| {
        p.get("puuid").and_then(Value::as_str) == Some(puuid.as_str())
            && p.get("product").and_then(Value::as_str) == Some("valorant")
    })?;
    let private = mine.get("private")?.as_str()?;
    let decoded = crate::epic_local::decode_base64(private)?;
    let json: Value = serde_json::from_slice(&decoded).ok()?;
    json.get("matchPresenceData")
        .and_then(|m| m.get("sessionLoopState"))
        .or_else(|| json.get("sessionLoopState"))
        .and_then(Value::as_str)
        .map(str::to_string)
}

fn norm(s: &str) -> String {
    s.chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect()
}

/// Victims of the player's kills in one kill-feed frame. Each feed row reads
/// "Killer [weapon] Victim": OCR words are grouped into rows by height, and a
/// row is a kill when a name sits to the right of the player's name past the
/// weapon icon. Text right next to the player's name is OCR noise from the
/// agent icon (that is how a death row looks), never a victim. Each victim is
/// keyed by its first word past the icon (the agent icon after it reads as noise).
pub fn kill_feed_victims(words: &[OcrWord], player: &str) -> Vec<String> {
    let Some(first) = player.split_whitespace().map(norm).find(|t| !t.is_empty()) else {
        return Vec::new();
    };
    let mut sorted: Vec<&OcrWord> = words.iter().filter(|w| !norm(&w.text).is_empty()).collect();
    sorted.sort_by(|a, b| a.y.total_cmp(&b.y));

    let mut rows: Vec<Vec<&OcrWord>> = Vec::new();
    for w in sorted {
        let center = w.y + w.h / 2.0;
        match rows.last_mut() {
            Some(row) if (row[0].y + row[0].h / 2.0 - center).abs() < row[0].h.max(w.h) * 0.6 => row.push(w),
            _ => rows.push(vec![w]),
        }
    }

    // A very short name ("Me") is easily read out of noise: it must match
    // exactly, letter case included (the feed keeps the name's case).
    let raw_first: String = player
        .split_whitespace()
        .find(|t| !norm(t).is_empty())
        .map(|t| t.chars().filter(|c| c.is_alphanumeric()).collect())
        .unwrap_or_default();
    let short = first.chars().count() <= 3;
    let is_me = |w: &OcrWord| {
        if short {
            w.text.chars().filter(|c| c.is_alphanumeric()).collect::<String>() == raw_first
        } else {
            norm(&w.text) == first
        }
    };

    let mut victims = Vec::new();
    for mut row in rows {
        row.sort_by(|a, b| a.x.total_cmp(&b.x));
        let Some(pos) = row.iter().position(|w| is_me(w)) else {
            continue;
        };
        let me = row[pos];
        // The weapon icon between the two names is at least ~2 letters tall wide.
        let min_x = me.x + me.w + me.h * 2.0;
        if let Some(victim) = row[pos + 1..]
            .iter()
            .filter(|w| w.x >= min_x)
            .map(|w| norm(&w.text))
            // Riot IDs have 3+ characters: shorter bits ("0o", "il") are icon noise.
            .find(|t| t.chars().count() >= 3 && t.chars().filter(|c| c.is_alphabetic()).count() >= 2 && *t != first)
        {
            victims.push(victim);
        }
    }
    victims
}

/// Victims read from the two thresholds of one kill-feed picture. The player's
/// name must be on the cleaner one (`primary`): the noisier one only helps
/// read a victim's name the primary one missed.
pub fn kill_feed_victims_checked(primary: &[OcrWord], secondary: &[OcrWord], player: &str) -> Vec<String> {
    let victims = kill_feed_victims(primary, player);
    if !victims.is_empty() {
        return victims;
    }
    // The name is on the primary picture but its victim was unreadable there.
    let alnum = |s: &str| s.chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    let first = player.split_whitespace().map(alnum).find(|t| !t.is_empty()).unwrap_or_default();
    let short = first.chars().count() <= 3;
    let name_seen = !first.is_empty()
        && primary.iter().any(|w| if short { alnum(&w.text) == first } else { norm(&w.text) == norm(&first) });
    if name_seen { kill_feed_victims(secondary, player) } else { Vec::new() }
}

/// What the game's own log says (`%LOCALAPPDATA%\VALORANT\Saved\Logs\ShooterGame.log`),
/// read-only like Overwolf does: matches, buy phase vs combat, round ends.
#[derive(Debug, Clone, PartialEq)]
pub enum LogEvent {
    MatchStart,
    MatchEnd,
    /// The buy phase is over: the round's fight starts.
    CombatStart,
    RoundEnd(u32),
}

/// `[2026.12.12-21.22.53:262]` (UTC) to a SystemTime.
fn log_time(line: &str) -> Option<SystemTime> {
    let s = line.get(1..24)?;
    let n = |a: usize, b: usize| s.get(a..b)?.parse::<i64>().ok();
    let (y, mo, d, h, mi, se, ms) = (n(0, 4)?, n(5, 7)?, n(8, 10)?, n(11, 13)?, n(14, 16)?, n(17, 19)?, n(20, 23)?);
    // Days from civil (Howard Hinnant).
    let (y2, m2) = if mo <= 2 { (y - 1, mo + 9) } else { (y, mo - 3) };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let doy = (153 * m2 + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    let secs = days * 86_400 + h * 3600 + mi * 60 + se;
    Some(SystemTime::UNIX_EPOCH + Duration::from_millis((secs * 1000 + ms).max(0) as u64))
}

pub fn parse_log_line(line: &str) -> Option<(LogEvent, Option<SystemTime>)> {
    let event = if line.contains("Transitioning from TransitionToInGame to InGame") {
        LogEvent::MatchStart
    } else if line.contains("Transitioning from InGame to") {
        LogEvent::MatchEnd
    } else if let Some(rest) = line.split("OnRoundEnded for round '").nth(1) {
        LogEvent::RoundEnd(rest.split('\'').next()?.trim().parse().ok()?)
    } else if let Some(rest) = line.split("Gameplay started at local time ").nth(1) {
        // "0.000000" right after a round ends is the new round's buy phase.
        let t: f32 = rest.split_whitespace().next()?.parse().ok()?;
        if t < 1.0 {
            return None;
        }
        LogEvent::CombatStart
    } else {
        return None;
    };
    Some((event, log_time(line)))
}

/// Follows the log as the game writes it.
pub struct LogTail {
    path: PathBuf,
    offset: u64,
}

impl LogTail {
    /// Starts at the end of the current log: only what happens from now on.
    pub fn open() -> Option<Self> {
        let path = PathBuf::from(std::env::var("LOCALAPPDATA").ok()?).join(r"VALORANT\Saved\Logs\ShooterGame.log");
        let offset = std::fs::metadata(&path).ok()?.len();
        Some(Self { path, offset })
    }

    pub fn poll(&mut self) -> Vec<(LogEvent, Option<SystemTime>)> {
        use std::io::{Read, Seek, SeekFrom};
        let Ok(mut f) = std::fs::File::open(&self.path) else { return Vec::new() };
        let len = f.metadata().map(|m| m.len()).unwrap_or(0);
        if len < self.offset {
            // A new game session rotated the log.
            self.offset = 0;
        }
        if len == self.offset || f.seek(SeekFrom::Start(self.offset)).is_err() {
            return Vec::new();
        }
        let mut buf = Vec::new();
        if f.take(8 * 1024 * 1024).read_to_end(&mut buf).is_err() {
            return Vec::new();
        }
        // Only complete lines; a partial one is read next time.
        let Some(end) = buf.iter().rposition(|b| *b == b'\n') else { return Vec::new() };
        self.offset += end as u64 + 1;
        String::from_utf8_lossy(&buf[..end]).lines().filter_map(parse_log_line).collect()
    }
}

/// Two OCR readings of the same name ("sova" / "s0va", "jett" / "jetti").
pub fn same_name(a: &str, b: &str) -> bool {
    if a == b {
        return true;
    }
    let (la, lb) = (a.chars().count(), b.chars().count());
    if la.min(lb) >= 3 && (a.starts_with(b) || b.starts_with(a)) {
        return true;
    }
    let allowed = match la.max(lb) {
        0..=3 => 0,
        4..=7 => 1,
        _ => 2,
    };
    allowed > 0 && edit_distance(a, b) <= allowed
}

fn edit_distance(a: &str, b: &str) -> usize {
    let b: Vec<char> = b.chars().collect();
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for (i, ca) in a.chars().enumerate() {
        let mut cur = vec![i + 1; b.len() + 1];
        for (j, cb) in b.iter().enumerate() {
            cur[j + 1] = (prev[j] + usize::from(ca != *cb)).min(prev[j + 1] + 1).min(cur[j] + 1);
        }
        prev = cur;
    }
    prev[b.len()]
}

/// Counts each kill once: a feed entry stays on screen for several seconds,
/// so it shows up in several frames and segments, not always read the same.
/// A player dies once per round, so a name is remembered for the whole fight.
#[derive(Default)]
pub struct KillFeedTracker {
    recent: Vec<(String, Instant)>,
}

impl KillFeedTracker {
    pub fn new_kills(&mut self, victims: &[String], now: Instant) -> u32 {
        self.new_victims(victims, now).len() as u32
    }

    /// The victims not counted yet.
    pub fn new_victims(&mut self, victims: &[String], now: Instant) -> Vec<String> {
        const REMEMBER: Duration = Duration::from_secs(25);
        self.recent.retain(|(_, t)| now.duration_since(*t) < REMEMBER);
        let mut found = Vec::new();
        for v in victims {
            if !self.recent.iter().any(|(seen, _)| same_name(seen, v)) {
                self.recent.push((v.clone(), now));
                found.push(v.clone());
            }
        }
        found
    }
}

/// A streak of the player's kills, saved as ONE clip once it is over: an ACE
/// is one "ACE" clip holding the 5 kills, not a "Double Kill" cut short.
#[derive(Debug, Clone)]
pub struct KillStreak {
    pub kills: u32,
    /// When the first and last kills happened (recording time).
    pub first_at: SystemTime,
    pub last_at: SystemTime,
    /// When the last kill was read (OCR runs a few seconds behind).
    pub last_seen: Instant,
    /// A HUD banner of this fight ("Clutch", "ACE").
    pub banner: Option<String>,
    /// Kill count of the clip already saved for this streak, and its path.
    pub saved: Option<(u32, String)>,
    /// The game's log said the round is over: save now.
    pub round_over: bool,
}

/// Kills further apart than this are separate fights (rounds are longer apart).
pub const STREAK_GAP: Duration = Duration::from_secs(30);
/// The streak is saved after this long without a new kill.
pub const STREAK_SETTLE: Duration = Duration::from_secs(8);

#[derive(Default)]
pub struct StreakTracker {
    pub current: Option<KillStreak>,
    /// Kills needed for a clip (0 = the default, 2).
    pub min_kills: u32,
    /// Rounds come from the game's log: a streak is the whole round, saved
    /// when it ends (Medal-style), instead of guessing from gaps between kills.
    pub rounds: bool,
}

/// A whole VALORANT round (100 s fight + plant) when rounds are known.
const ROUND_GAP: Duration = Duration::from_secs(110);

impl StreakTracker {
    fn gap(&self) -> Duration {
        if self.rounds { ROUND_GAP } else { STREAK_GAP }
    }

    /// The round is over: the streak is saved on the next `due`, then a new one starts.
    pub fn end_round(&mut self) {
        if let Some(s) = self.current.as_mut() {
            s.round_over = true;
        }
    }

    /// Adds `kills` that happened at `at`. Kills far from the streak start a new one.
    pub fn add_kills(&mut self, kills: u32, at: SystemTime, now: Instant) {
        if kills == 0 {
            return;
        }
        let gap = self.gap();
        match self.current.as_mut() {
            Some(s) if !s.round_over && at.duration_since(s.last_at).unwrap_or_default() <= gap && now.duration_since(s.last_seen) <= gap => {
                s.kills += kills;
                s.first_at = s.first_at.min(at);
                s.last_at = s.last_at.max(at);
                s.last_seen = now;
            }
            _ => {
                self.current = Some(KillStreak { kills, first_at: at, last_at: at, last_seen: now, banner: None, saved: None, round_over: false });
            }
        }
    }

    /// A HUD banner: "ACE", "Quadra Kill" or "Triple Kill" sets at least that
    /// many kills (the feed may have missed one), "Clutch" names the clip.
    pub fn add_banner(&mut self, label: &str, at: SystemTime, now: Instant) {
        let floor = match label {
            "ACE" => 5,
            "Quadra Kill" => 4,
            "Triple Kill" => 3,
            _ => 0,
        };
        // The game also shows "CLUTCH" / "ACE" when a TEAMMATE makes it: a banner
        // only completes the player's own kills this round (the feed may have
        // missed the last one), it never makes a clip on its own.
        let gap = self.gap();
        let needed = match floor {
            5 => 4,
            4 => 3,
            3 => 2,
            // Clutch: a 1v1 won by a teammate also shows it; 2 own kills at least.
            _ => 2,
        };
        let Some(s) = self
            .current
            .as_mut()
            .filter(|s| !s.round_over && now.duration_since(s.last_seen) <= gap && s.kills >= needed)
        else {
            return;
        };
        {
            s.kills = s.kills.max(floor);
            s.last_at = s.last_at.max(at);
            s.last_seen = now;
            if floor == 0 {
                s.banner = Some(label.to_string());
            }
        }
    }

    /// The streak to save now, if any: over (no kill for STREAK_SETTLE) or an
    /// ACE, worth a clip (2+ kills or a banner), and bigger than what was saved.
    pub fn due(&self, now: Instant) -> Option<&KillStreak> {
        let s = self.current.as_ref()?;
        let min = if self.min_kills == 0 { 2 } else { self.min_kills };
        // Only the player's own kills make a clip; a banner just names it.
        let worth = s.kills >= min;
        // With rounds known, wait for the round to end (a 3K can become an ACE).
        let settled = s.kills >= 5 || s.round_over || (!self.rounds && now.duration_since(s.last_seen) >= STREAK_SETTLE);
        let grew = s.saved.as_ref().is_none_or(|(k, _)| s.kills > *k);
        (worth && settled && grew).then_some(s)
    }

    pub fn mark_saved(&mut self, path: String) {
        if let Some(s) = self.current.as_mut() {
            s.saved = Some((s.kills, path));
        }
    }

    /// Forgets a streak that is long over.
    pub fn expire(&mut self, now: Instant) {
        let gap = self.gap();
        if self.current.as_ref().is_some_and(|s| s.round_over || now.duration_since(s.last_seen) > gap + STREAK_SETTLE) {
            self.current = None;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_matches_reference() {
        assert_eq!(base64_encode(b"riot:abc"), "cmlvdDphYmM=");
        assert_eq!(base64_encode(b"ab"), "YWI=");
        assert_eq!(base64_encode(b"abc"), "YWJj");
    }

    fn w(text: &str, x: f32, y: f32) -> OcrWord {
        OcrWord { text: text.to_string(), x, y, w: text.chars().count() as f32 * 10.0, h: 20.0 }
    }

    #[test]
    fn reads_kills_not_deaths_from_feed_rows() {
        let frame = vec![
            // Row 1: "Brave ツ [Sheriff] Me ミ": the player died.
            w("Bravey", 330.0, 30.0),
            w("Me", 480.0, 31.0),
            // Row 2: "Me ミ [Vandal] Sova": the player's kill, symbol read as noise.
            w("Me", 300.0, 75.0),
            w("三", 330.0, 76.0),
            w("Sova", 480.0, 74.0),
            // Row 3: a teammate's kill.
            w("Enzo", 300.0, 120.0),
            w("Omen", 480.0, 120.0),
        ];
        assert_eq!(kill_feed_victims(&frame, "Me ミ"), vec!["sova".to_string()]);
    }

    #[test]
    fn icon_noise_after_the_players_name_is_not_a_kill() {
        // "Jett [Vandal] Me Il": the player died, the agent icon read as "Il".
        let frame = vec![w("Jett", 300.0, 30.0), w("Me", 470.0, 30.0), w("Il", 495.0, 31.0)];
        assert!(kill_feed_victims(&frame, "Me").is_empty());
        // "Me [Vandal] Jett 0O": a kill, trailing noise is not taken as the name.
        let frame = vec![w("Me", 300.0, 30.0), w("Jett", 470.0, 30.0), w("0O", 515.0, 31.0)];
        assert_eq!(kill_feed_victims(&frame, "Me"), vec!["jett".to_string()]);
    }

    #[test]
    fn a_short_name_read_out_of_noise_is_not_a_kill() {
        // The 2026-12-15 11:02 false Double Kill: the player ("Me ミ") is not in
        // the feed; the noisier picture read "Me" in another player's row.
        let primary = vec![w("Lee", 300.0, 30.0), w("Heeseung", 340.0, 30.0), w("SuicideBoyG59", 480.0, 30.0)];
        let noisy = vec![w("Me", 300.0, 30.0), w("SuicideBoyG59", 480.0, 30.0)];
        assert!(kill_feed_victims_checked(&primary, &noisy, "Me ミ").is_empty());
        // Lower-case "me" in a word read out of an icon is not the name either.
        assert!(kill_feed_victims(&[w("me", 300.0, 30.0), w("Sova", 480.0, 30.0)], "Me ミ").is_empty());
        // The real kill: the name on the clean picture, the victim only on the noisy one.
        let primary = vec![w("Me", 300.0, 30.0), w("0O", 480.0, 31.0)];
        let noisy = vec![w("Me", 300.0, 30.0), w("Sova", 480.0, 30.0)];
        assert_eq!(kill_feed_victims_checked(&primary, &noisy, "Me ミ"), vec!["sova".to_string()]);
    }

    #[test]
    fn counts_each_kill_once() {
        let mut t = KillFeedTracker::default();
        let t0 = Instant::now();
        assert_eq!(t.new_kills(&["sova".into()], t0), 1);
        assert_eq!(t.new_kills(&["sova".into()], t0 + Duration::from_secs(2)), 0);
        assert_eq!(t.new_kills(&["sova".into(), "omen".into()], t0 + Duration::from_secs(3)), 1);
        // Same agent killed again next round: counted again.
        assert_eq!(t.new_kills(&["sova".into()], t0 + Duration::from_secs(40)), 1);
    }

    #[test]
    fn one_kill_read_differently_is_still_one_kill() {
        // The bug: "Double Kill" clips for a single kill.
        let mut t = KillFeedTracker::default();
        let t0 = Instant::now();
        assert_eq!(t.new_kills(&["sova".into()], t0), 1);
        assert_eq!(t.new_kills(&["s0va".into(), "sov".into()], t0 + Duration::from_secs(3)), 0);
        assert_eq!(t.new_kills(&["jettmain".into()], t0 + Duration::from_secs(4)), 1);
        assert_eq!(t.new_kills(&["jetmain".into()], t0 + Duration::from_secs(12)), 0);
        // Different players are not merged.
        assert_eq!(t.new_kills(&["omen".into(), "neon".into()], t0 + Duration::from_secs(13)), 2);
        assert!(!same_name("ash", "ace"));
    }

    #[test]
    fn an_ace_is_one_ace_clip_not_a_double_kill() {
        let mut s = StreakTracker::default();
        let t0 = Instant::now();
        let r0 = SystemTime::now();
        let at = |secs| r0 + Duration::from_secs(secs);
        let now = |secs| t0 + Duration::from_secs(secs);
        // Kills at 0, 3, 15, 27, 40 s: an ACE over a whole round.
        s.add_kills(1, at(0), now(4));
        s.add_kills(1, at(3), now(7));
        // A double kill so far, but the fight is not over: nothing saved yet.
        assert!(s.due(now(9)).is_none());
        s.add_kills(1, at(15), now(18));
        s.add_kills(1, at(27), now(30));
        s.add_kills(1, at(40), now(43));
        let due = s.due(now(43)).expect("the 5th kill saves at once");
        assert_eq!((due.kills, due.first_at, due.last_at), (5, at(0), at(40)));
        s.mark_saved("ace.mp4".into());
        assert!(s.due(now(60)).is_none());
    }

    #[test]
    fn rounds_from_the_log_make_one_clip_per_round() {
        let mut s = StreakTracker { min_kills: 3, rounds: true, ..Default::default() };
        let t0 = Instant::now();
        let r0 = SystemTime::now();
        // 3 kills 40 s apart in one round: one streak, nothing saved mid-round.
        s.add_kills(1, r0, t0);
        s.add_kills(1, r0 + Duration::from_secs(40), t0 + Duration::from_secs(42));
        s.add_kills(1, r0 + Duration::from_secs(80), t0 + Duration::from_secs(82));
        assert!(s.due(t0 + Duration::from_secs(95)).is_none());
        s.end_round();
        assert_eq!(s.due(t0 + Duration::from_secs(96)).unwrap().kills, 3);
        // A 2K is below the 3K threshold: no clip, and the next round starts fresh.
        let mut s = StreakTracker { min_kills: 3, rounds: true, ..Default::default() };
        s.add_kills(2, r0, t0);
        s.end_round();
        assert!(s.due(t0).is_none());
        s.expire(t0);
        assert!(s.current.is_none());
    }

    #[test]
    fn log_lines_are_understood() {
        let l = |x: &str| parse_log_line(x).map(|(e, _)| e);
        assert_eq!(l("[2026.12.12-21.22.53:262][ 84]LogShooterGameState: Warning: AShooterGameState::OnRoundEnded for round '0'"), Some(LogEvent::RoundEnd(0)));
        assert_eq!(l("[2026.12.12-21.23.23:288][393]LogShooterGameState: Warning: Gameplay started at local time 29.953125 (server time 30.292187)"), Some(LogEvent::CombatStart));
        assert_eq!(l("[2026.12.12-21.22.53:759][ 84]LogShooterGameState: Warning: Gameplay started at local time 0.000000 (server time 0.000000)"), None);
        assert_eq!(l("[2026.12.12-21.18.40:001][  1]LogGameFlowStateManager: Transitioning from TransitionToInGame to InGame"), Some(LogEvent::MatchStart));
        let (_, t) = parse_log_line("[2026.12.12-21.22.53:262][ 84]LogShooterGameState: Warning: AShooterGameState::OnRoundEnded for round '0'").unwrap();
        let secs = t.unwrap().duration_since(SystemTime::UNIX_EPOCH).unwrap().as_millis();
        assert_eq!(secs, 1_797_110_573_262);
    }

    #[test]
    fn a_streak_that_grows_after_its_clip_is_saved_again() {
        let mut s = StreakTracker::default();
        let t0 = Instant::now();
        let r0 = SystemTime::now();
        s.add_kills(2, r0, t0);
        let due = s.due(t0 + STREAK_SETTLE).unwrap();
        assert_eq!(due.kills, 2);
        s.mark_saved("double.mp4".into());
        // A 3rd kill 20 s later: a Triple Kill clip replaces the Double Kill one.
        s.add_kills(1, r0 + Duration::from_secs(20), t0 + Duration::from_secs(22));
        let due = s.due(t0 + Duration::from_secs(22) + STREAK_SETTLE).unwrap();
        assert_eq!((due.kills, due.saved.as_ref().map(|(k, p)| (*k, p.as_str()))), (3, Some((2, "double.mp4"))));
        // A lone kill is not a clip; a kill in the next round starts a new streak.
        let mut s = StreakTracker::default();
        s.add_kills(1, r0, t0);
        assert!(s.due(t0 + Duration::from_secs(20)).is_none());
        s.add_kills(1, r0 + Duration::from_secs(60), t0 + Duration::from_secs(62));
        assert_eq!(s.current.as_ref().unwrap().kills, 1);
        // A teammate's ACE or CLUTCH banner while the player has 1 kill: ignored.
        s.add_banner("ACE", r0 + Duration::from_secs(63), t0 + Duration::from_secs(65));
        s.add_banner("Clutch", r0 + Duration::from_secs(63), t0 + Duration::from_secs(65));
        assert_eq!(s.current.as_ref().unwrap().kills, 1);
        assert!(s.current.as_ref().unwrap().banner.is_none());
        // With 4 kills of their own, the ACE banner completes a missed 5th kill.
        s.add_kills(3, r0 + Duration::from_secs(70), t0 + Duration::from_secs(72));
        s.add_banner("ACE", r0 + Duration::from_secs(71), t0 + Duration::from_secs(73));
        assert_eq!(s.due(t0 + Duration::from_secs(73)).unwrap().kills, 5);
        // No kill this round: a CLUTCH banner alone never makes a clip.
        let mut s = StreakTracker::default();
        s.add_banner("Clutch", r0, t0);
        assert!(s.current.is_none() && s.due(t0 + Duration::from_secs(30)).is_none());
    }
}

#[cfg(test)]
mod live_player {
    /// `cargo test -- --ignored valorant_player --nocapture` (VALORANT open)
    #[test]
    #[ignore]
    fn valorant_player() {
        println!("PLAYER {:?}", super::local_player());
    }
}

#[cfg(test)]
mod match_record {
    use super::*;

    #[test]
    fn riot_clock_is_aligned_on_the_kills_read_live_or_not_at_all() {
        let t = |s: u64| SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000 + s);
        // Riot's clock 95 s behind; live reads 1 s late; one kill missed live.
        let riot = [t(100), t(105), t(112), t(240), t(242)];
        let live = [t(196), t(201), t(337), t(337)];
        assert_eq!(align_match_clock(&live, &riot), Some(96_000));
        // A single live kill can't be trusted to place the whole match.
        assert_eq!(align_match_clock(&[t(500)], &riot), None);
        assert_eq!(align_match_clock(&[], &riot), None);
    }

    #[test]
    fn riot_match_details_give_the_players_kills_per_round() {
        // Shape from valapidocs.techchrism.me/endpoint/match-details.
        let v: Value = serde_json::from_str(
            r#"{"matchInfo":{"matchId":"m1","gameStartMillis":1797300000000},
                "kills":[
                  {"gameTime":60000,"roundTime":20000,"round":0,"killer":"me","victim":"a"},
                  {"gameTime":65000,"roundTime":25000,"round":0,"killer":"other","victim":"me"},
                  {"gameTime":150000,"roundTime":15000,"round":1,"killer":"me","victim":"b"},
                  {"gameTime":160000,"roundTime":25000,"round":1,"killer":"me","victim":"c"},
                  {"gameTime":171000,"roundTime":36000,"round":1,"killer":"me","victim":"d"}]}"#,
        )
        .unwrap();
        let r = parse_match_details(&v, "me").unwrap();
        assert_eq!((r.id.as_str(), r.kills.len()), ("m1", 4));
        let t = |ms: u64| SystemTime::UNIX_EPOCH + Duration::from_millis(1_797_300_000_000 + ms);
        assert_eq!(r.round_highlights(2), vec![(t(150_000), t(171_000), 3)]);
        assert_eq!(r.round_highlights(1).len(), 2);
        // Older shape: kills only inside roundResults[].playerStats[].
        let v: Value = serde_json::from_str(
            r#"{"matchInfo":{"matchId":"m2","gameStartMillis":0},"roundResults":[{"roundNum":4,"playerStats":[{"subject":"me","kills":[{"gameTime":5,"killer":"me","victim":"x"}]}]}]}"#,
        )
        .unwrap();
        assert_eq!(parse_match_details(&v, "me").unwrap().kills[0].round, 4);
    }
}

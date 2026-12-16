//! Minecraft (Java): the game's own log says when the player makes an
//! advancement or kills another player. Works for every launcher (vanilla,
//! Modrinth, CurseForge, Prism, MultiMC) since they all write `logs/latest.log`.

use std::path::PathBuf;
use std::time::{Duration, SystemTime};

#[derive(Debug, Clone, PartialEq)]
pub enum McEvent {
    /// Advancement, goal or challenge (its name).
    Advancement(String),
    /// The player killed someone (the victim).
    Kill(String),
}

/// Every `logs/latest.log` the known launchers write.
fn candidate_logs() -> Vec<PathBuf> {
    let mut out = Vec::new();
    let roaming = std::env::var("APPDATA").map(PathBuf::from).ok();
    let home = std::env::var("USERPROFILE").map(PathBuf::from).ok();
    if let Some(r) = &roaming {
        out.push(r.join(r".minecraft\logs\latest.log"));
        for dir in [r.join(r"ModrinthApp\profiles"), r.join(r"com.modrinth.theseus\profiles")] {
            push_instances(&mut out, &dir, r"logs\latest.log");
        }
        for dir in [r.join(r"PrismLauncher\instances"), r.join(r"PolyMC\instances")] {
            push_instances(&mut out, &dir, r".minecraft\logs\latest.log");
        }
        for dir in [r.join(r"ATLauncher\instances"), r.join(r"gdlauncher_next\instances")] {
            push_instances(&mut out, &dir, r"logs\latest.log");
        }
    }
    if let Some(h) = &home {
        out.push(h.join(r".lunarclient\offline\multiver\logs\latest.log"));
        push_instances(&mut out, &h.join(r"curseforge\minecraft\Instances"), r"logs\latest.log");
    }
    out
}

fn push_instances(out: &mut Vec<PathBuf>, dir: &std::path::Path, rel: &str) {
    if let Ok(entries) = std::fs::read_dir(dir) {
        out.extend(entries.flatten().map(|e| e.path().join(rel)));
    }
}

/// The player's name, from the "Setting user: X" line near the top.
fn player_in(text: &str) -> Option<String> {
    text.lines()
        .find_map(|l| l.split_once("Setting user: ").map(|(_, n)| n.trim().to_string()))
        .filter(|n| !n.is_empty())
}

/// "[12:34:56] [Render thread/INFO]: [System] [CHAT] <message>": time of day and message.
fn chat_line(line: &str) -> Option<(u32, &str)> {
    let (_, msg) = line.split_once("[CHAT] ")?;
    let t = line.get(1..9)?;
    let mut parts = t.split(':').map(|p| p.parse::<u32>().ok());
    let (h, m, s) = (parts.next()??, parts.next()??, parts.next()??);
    Some((h * 3600 + m * 60 + s, msg.trim()))
}

pub fn parse_chat(msg: &str, player: &str) -> Option<McEvent> {
    // "<Name> said something" is a chat message, never an event.
    if msg.starts_with('<') {
        return None;
    }
    const ADVANCEMENT: &[&str] = &[
        " has made the advancement [",
        " has reached the goal [",
        " has completed the challenge [",
        " a accompli le progrès [",
        " a atteint l'objectif [",
        " a relevé le défi [",
    ];
    for marker in ADVANCEMENT {
        if let Some((who, rest)) = msg.split_once(marker) {
            if who.trim() == player {
                let name = rest.split(']').next().unwrap_or_default().trim();
                return Some(McEvent::Advancement(name.to_string()));
            }
            return None;
        }
    }
    // Death messages: "<victim> was shot by <killer>[ using <item>]",
    // "<victim> walked into fire whilst fighting <killer>", FR "... par <killer>".
    let victim = msg.split_whitespace().next()?;
    if victim == player {
        return None;
    }
    for marker in [" by ", " whilst fighting ", " while fighting ", " par ", " en combattant "] {
        if let Some((_, killer)) = msg.rsplit_once(marker) {
            let killer = killer.split(" using ").next().unwrap_or(killer).split(" avec ").next().unwrap_or(killer);
            if killer.trim() == player {
                return Some(McEvent::Kill(victim.to_string()));
            }
        }
    }
    None
}

/// Follows the latest.log of the Minecraft instance being played.
pub struct LogFollower {
    path: PathBuf,
    offset: u64,
    player: Option<String>,
}

impl LogFollower {
    /// The log written in the last 2 minutes (the instance being played), from its end.
    pub fn open_active() -> Option<Self> {
        let now = SystemTime::now();
        let (path, _) = candidate_logs()
            .into_iter()
            .filter_map(|p| {
                let m = std::fs::metadata(&p).ok()?.modified().ok()?;
                (now.duration_since(m).unwrap_or_default() < Duration::from_secs(120)).then_some((p, m))
            })
            .max_by_key(|(_, m)| *m)?;
        let head = std::fs::read(&path).ok()?;
        let player = player_in(&String::from_utf8_lossy(&head[..head.len().min(512 * 1024)]));
        Some(Self { offset: head.len() as u64, path, player })
    }

    pub fn is_stale(&self) -> bool {
        std::fs::metadata(&self.path)
            .and_then(|m| m.modified())
            .map(|m| SystemTime::now().duration_since(m).unwrap_or_default() > Duration::from_secs(600))
            .unwrap_or(true)
    }

    /// New events since the last poll, with their time of day (seconds).
    pub fn poll(&mut self) -> Vec<(u32, McEvent)> {
        use std::io::{Read, Seek, SeekFrom};
        let Ok(mut f) = std::fs::File::open(&self.path) else { return Vec::new() };
        let len = f.metadata().map(|m| m.len()).unwrap_or(0);
        if len < self.offset {
            self.offset = 0;
        }
        if len == self.offset || f.seek(SeekFrom::Start(self.offset)).is_err() {
            return Vec::new();
        }
        let mut buf = Vec::new();
        if f.take(4 * 1024 * 1024).read_to_end(&mut buf).is_err() {
            return Vec::new();
        }
        let Some(end) = buf.iter().rposition(|b| *b == b'\n') else { return Vec::new() };
        self.offset += end as u64 + 1;
        let text = String::from_utf8_lossy(&buf[..end]);
        if let Some(p) = player_in(&text) {
            self.player = Some(p);
        }
        let Some(player) = self.player.clone() else { return Vec::new() };
        text.lines()
            .filter_map(chat_line)
            .filter_map(|(t, msg)| parse_chat(msg, &player).map(|e| (t, e)))
            .collect()
    }
}

/// When a log line written at `line_sod` (local time of day) happened.
pub fn line_time(line_sod: u32, now_sod: u32, now: SystemTime) -> SystemTime {
    let ago = (now_sod + 86_400 - line_sod) % 86_400;
    if ago > 600 {
        return now;
    }
    now - Duration::from_secs(ago as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_players_advancements_and_kills_are_read_from_chat() {
        let me = "Blasteur19";
        let line = "[11:01:07] [Render thread/INFO]: [System] [CHAT] lechat404 was shot by Blasteur19";
        let (t, msg) = chat_line(line).unwrap();
        assert_eq!(t, 11 * 3600 + 67);
        assert_eq!(parse_chat(msg, me), Some(McEvent::Kill("lechat404".into())));
        assert_eq!(
            parse_chat("Blasteur19 has made the advancement [Stone Age]", me),
            Some(McEvent::Advancement("Stone Age".into()))
        );
        assert_eq!(
            parse_chat("Steve was slain by Blasteur19 using [Netherite Sword]", me),
            Some(McEvent::Kill("Steve".into()))
        );
        // Someone else's advancement, the player's own death, a chat message.
        assert_eq!(parse_chat("Ilaxoo has made the advancement [Acquire Hardware]", me), None);
        assert_eq!(parse_chat("Blasteur19 was slain by Vindicator", me), None);
        assert_eq!(parse_chat("<lechat404> killed by Blasteur19 lol", me), None);
        assert_eq!(player_in("[19:33:03] [Render thread/INFO]: Setting user: Blasteur19\n"), Some(me.into()));
    }

    #[test]
    fn log_times_are_placed_back_in_the_past() {
        let now = SystemTime::now();
        assert_eq!(line_time(100, 130, now), now - Duration::from_secs(30));
        assert_eq!(line_time(86_390, 5, now), now - Duration::from_secs(15));
        assert_eq!(line_time(0, 50_000, now), now);
    }
}

//! Fortnite highlights from the game's own replay files, like Medal does.
//!
//! Fortnite writes every match to `%LOCALAPPDATA%\FortniteGame\Saved\Demos`
//! (Settings > Game > Replays). Once the match ends, the file holds every
//! elimination (victim, eliminator, weapon, knock, positions, time in ms),
//! AES-256 encrypted with a key stored in the same file. Kuro reads only those
//! event chunks: no screen reading, nothing touching the game.

use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq)]
pub struct FortniteKill {
    /// Time in the match (ms from the replay start).
    pub at_ms: u32,
    pub knocked: bool,
    pub gun: u8,
    pub distance_m: f32,
}

#[derive(Debug, Clone, Default)]
pub struct FortniteMatch {
    pub length_ms: u32,
    pub live: bool,
    pub kills: Vec<FortniteKill>,
    pub deaths: Vec<u32>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Highlight {
    pub label: String,
    pub first_ms: u32,
    pub last_ms: u32,
}

struct Reader<'a> {
    b: &'a [u8],
    p: usize,
}

impl<'a> Reader<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let s = self.b.get(self.p..self.p.checked_add(n)?)?;
        self.p += n;
        Some(s)
    }
    fn u32(&mut self) -> Option<u32> {
        Some(u32::from_le_bytes(self.take(4)?.try_into().ok()?))
    }
    fn i32(&mut self) -> Option<i32> {
        Some(i32::from_le_bytes(self.take(4)?.try_into().ok()?))
    }
    fn skip_fstring(&mut self) -> Option<()> {
        let n = self.i32()?;
        let len = if n < 0 { n.unsigned_abs() as usize * 2 } else { n as usize };
        self.take(len).map(|_| ())
    }
    fn fstring(&mut self) -> Option<String> {
        let n = self.i32()?;
        if n < 0 {
            let raw = self.take(n.unsigned_abs() as usize * 2)?;
            let units: Vec<u16> = raw.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
            Some(String::from_utf16_lossy(&units).trim_end_matches('\0').to_string())
        } else {
            Some(String::from_utf8_lossy(self.take(n as usize)?).trim_end_matches('\0').to_string())
        }
    }
}

const MAGIC: u32 = 0x1CA2_E27F;

fn decrypt(key: &[u8], data: &[u8]) -> Option<Vec<u8>> {
    use aes::cipher::{generic_array::GenericArray, BlockDecrypt, KeyInit};
    if key.len() != 32 || !data.len().is_multiple_of(16) {
        return None;
    }
    let cipher = aes::Aes256::new_from_slice(key).ok()?;
    let mut out = data.to_vec();
    for block in out.chunks_exact_mut(16) {
        cipher.decrypt_block(GenericArray::from_mut_slice(block));
    }
    Some(out)
}

fn f64_at(p: &[u8], o: usize) -> Option<f64> {
    Some(f64::from_le_bytes(p.get(o..o + 8)?.try_into().ok()?))
}

/// One decrypted `playerElim` event: (victim id, eliminator id, gun, knocked, distance in m).
fn parse_elim(p: &[u8]) -> Option<(String, String, u8, bool, f32)> {
    // Two player ids, each `0x11 0x10 <16 bytes>`, then the weapon and the knock flag.
    let i = (0..p.len().saturating_sub(41)).find(|&i| p[i] == 0x11 && p[i + 1] == 0x10 && p[i + 18] == 0x11 && p[i + 19] == 0x10)?;
    let hex = |s: &[u8]| s.iter().map(|b| format!("{b:02x}")).collect::<String>();
    let victim = hex(&p[i + 2..i + 18]);
    let killer = hex(&p[i + 20..i + 36]);
    let gun = p[i + 36];
    let knocked = u32::from_le_bytes(p.get(i + 37..i + 41)?.try_into().ok()?) != 0;
    // Victim and eliminator transforms (rotation, location, scale as doubles):
    // locations at 37 and 117 in the current format; checked for sanity.
    let loc = |o: usize| -> Option<[f64; 3]> { Some([f64_at(p, o)?, f64_at(p, o + 8)?, f64_at(p, o + 16)?]) };
    let distance_m = match (loc(37), loc(117)) {
        (Some(a), Some(b)) if a.iter().chain(b.iter()).all(|v| v.is_finite() && v.abs() < 1e7) => {
            (((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt() / 100.0) as f32
        }
        _ => 0.0,
    };
    Some((victim, killer, gun, knocked, distance_m))
}

/// Reads the eliminations of `me` (Epic account id, 32 hex) from a replay.
/// None when the file is not a replay, or still being written (no key yet).
pub fn parse_replay(bytes: &[u8], me: &str) -> Option<FortniteMatch> {
    let me = me.to_ascii_lowercase();
    let mut r = Reader { b: bytes, p: 0 };
    if r.u32()? != MAGIC {
        return None;
    }
    let version = r.u32()?;
    if version >= 6 {
        let n = r.i32()?;
        for _ in 0..n.clamp(0, 1000) {
            r.take(20)?;
        }
    }
    let length_ms = r.u32()?;
    let _network = r.u32()?;
    let _changelist = r.u32()?;
    r.skip_fstring()?;
    let live = r.u32()? != 0;
    if version >= 3 {
        r.take(8)?;
    }
    if version >= 2 {
        r.u32()?;
    }
    let (encrypted, key) = if version >= 6 {
        let enc = r.u32()? != 0;
        let n = r.i32()?.clamp(0, 64) as usize;
        (enc, r.take(n)?.to_vec())
    } else {
        (false, Vec::new())
    };
    if encrypted && key.iter().all(|b| *b == 0) {
        // Fortnite writes the key only when the match ends.
        return None;
    }

    let mut out = FortniteMatch { length_ms, live, ..Default::default() };
    while r.p + 8 <= bytes.len() {
        let kind = r.u32()?;
        let size = r.i32()?.max(0) as usize;
        let start = r.p;
        if kind == 3 {
            let _id = r.fstring();
            let group = r.fstring().unwrap_or_default();
            let _meta = r.fstring();
            let t0 = r.u32().unwrap_or(0);
            let _t1 = r.u32();
            let dsize = r.i32().unwrap_or(0).max(0) as usize;
            if group == "playerElim" {
                if let Some(data) = r.take(dsize) {
                    let plain = if encrypted { decrypt(&key, data) } else { Some(data.to_vec()) };
                    if let Some((victim, killer, gun, knocked, distance_m)) = plain.as_deref().and_then(parse_elim) {
                        if killer == me && victim != me {
                            out.kills.push(FortniteKill { at_ms: t0, knocked, gun, distance_m });
                        } else if victim == me && !knocked {
                            out.deaths.push(t0);
                        }
                    }
                }
            }
        }
        r.p = start.saturating_add(size);
    }
    out.kills.sort_by_key(|k| k.at_ms);
    Some(out)
}

/// Eliminations further apart than this are separate fights.
const FIGHT_GAP_MS: u32 = 12_000;
pub const LONG_SHOT_M: f32 = 100.0;
pub const LUDICROUS_SHOT_M: f32 = 200.0;

/// Clips worth saving, Medal-style: multi-kills (2+ eliminations in one
/// fight) and long shots. Single close-range eliminations are skipped
/// unless `single_kills` is on.
pub fn highlights(m: &FortniteMatch, single_kills: bool) -> Vec<Highlight> {
    let elims: Vec<&FortniteKill> = m.kills.iter().filter(|k| !k.knocked).collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < elims.len() {
        let mut j = i;
        while j + 1 < elims.len() && elims[j + 1].at_ms - elims[j].at_ms <= FIGHT_GAP_MS {
            j += 1;
        }
        let fight = &elims[i..=j];
        // The fight starts at the first knock that led to it.
        let first = m
            .kills
            .iter()
            .filter(|k| k.knocked && k.at_ms <= fight[0].at_ms && fight[0].at_ms - k.at_ms <= FIGHT_GAP_MS)
            .map(|k| k.at_ms)
            .min()
            .unwrap_or(fight[0].at_ms);
        let longest = fight.iter().map(|k| k.distance_m).fold(0.0_f32, f32::max);
        let label = match fight.len() {
            1 if longest >= LUDICROUS_SHOT_M => format!("Ludicrous Shot ({longest:.0} m)"),
            1 if longest >= LONG_SHOT_M => format!("Long Distance Shot ({longest:.0} m)"),
            1 if single_kills => "Elimination".to_string(),
            1 => String::new(),
            2 => "Double Kill".to_string(),
            3 => "Triple Kill".to_string(),
            n => format!("Multi Kill ({n})"),
        };
        if !label.is_empty() {
            out.push(Highlight { label, first_ms: first, last_ms: fight[fight.len() - 1].at_ms });
        }
        i = j + 1;
    }
    out
}

pub fn demos_dir() -> Option<PathBuf> {
    let local = std::env::var("LOCALAPPDATA").ok()?;
    Some(Path::new(&local).join(r"FortniteGame\Saved\Demos"))
}

/// The signed-in Epic account (32 hex), from the Fortnite launcher's log.
pub fn epic_user_id() -> Option<String> {
    let local = std::env::var("LOCALAPPDATA").ok()?;
    let log = std::fs::read_to_string(Path::new(&local).join(r"FortniteGame\Saved\Logs\FortniteLauncher.log")).ok()?;
    let at = log.rfind("-epicuserid=")? + "-epicuserid=".len();
    let id: String = log[at..].chars().take_while(|c| c.is_ascii_hexdigit()).collect();
    (id.len() == 32).then(|| id.to_ascii_lowercase())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kill(at_s: u32, knocked: bool, d: f32) -> FortniteKill {
        FortniteKill { at_ms: at_s * 1000, knocked, gun: 3, distance_m: d }
    }

    #[test]
    fn fights_become_medal_style_highlights() {
        let m = FortniteMatch {
            kills: vec![
                kill(70, true, 30.0),
                kill(73, false, 30.0),
                kill(80, false, 5.0), // double kill 73-80, started by the knock at 70
                kill(200, false, 5.0), // lone close kill: skipped
                kill(400, false, 152.0), // long shot
                kill(500, false, 3.0),
                kill(505, false, 3.0),
                kill(510, false, 3.0), // triple
            ],
            ..Default::default()
        };
        let h = highlights(&m, false);
        assert_eq!(
            h,
            vec![
                Highlight { label: "Double Kill".into(), first_ms: 70_000, last_ms: 80_000 },
                Highlight { label: "Long Distance Shot (152 m)".into(), first_ms: 400_000, last_ms: 400_000 },
                Highlight { label: "Triple Kill".into(), first_ms: 500_000, last_ms: 510_000 },
            ]
        );
        assert_eq!(highlights(&m, true).len(), 4);
    }

    #[test]
    fn rejects_non_replays() {
        assert!(parse_replay(b"not a replay at all", "x").is_none());
    }

    /// Read-only, on this PC's replays: `cargo test -- --ignored fortnite_real --nocapture`
    #[test]
    #[ignore]
    fn fortnite_real() {
        let me = epic_user_id().expect("epic id");
        let dir = demos_dir().unwrap();
        let mut files: Vec<_> = std::fs::read_dir(dir).unwrap().flatten().map(|e| e.path()).collect();
        files.sort();
        for f in files.iter().rev().take(4) {
            let m = parse_replay(&std::fs::read(f).unwrap(), &me).unwrap();
            println!(
                "FN {} | {} kills ({} knocks) | highlights {:?}",
                f.file_name().unwrap().to_string_lossy(),
                m.kills.iter().filter(|k| !k.knocked).count(),
                m.kills.iter().filter(|k| k.knocked).count(),
                highlights(&m, false).iter().map(|h| format!("{} @{}s", h.label, h.first_ms / 1000)).collect::<Vec<_>>()
            );
        }
    }
}

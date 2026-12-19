//! When the game was in front: lets a clip leave out what was recorded while
//! the player had alt-tabbed to another window ("Clip the game only").
//!
//! Twice a second while a game runs, the foreground window's process is
//! compared with the game's: two cheap system calls, nothing measurable.

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

/// Moments the game came to the front (true) or went behind (false).
static LOG: Mutex<Vec<(SystemTime, bool)>> = Mutex::new(Vec::new());
/// Processes of the game being played (the watcher keeps it up to date).
static GAME_PIDS: Mutex<Option<HashSet<u32>>> = Mutex::new(None);
/// Older entries are useless: the replay buffer never goes further back.
const KEEP: Duration = Duration::from_secs(45 * 60);

/// Adds processes of the game being played (seen in front, or known to it).
pub fn add_game_pids(pids: impl IntoIterator<Item = u32>) {
    let pids: Vec<u32> = pids.into_iter().collect();
    if pids.is_empty() {
        return;
    }
    GAME_PIDS.lock().unwrap_or_else(|e| e.into_inner()).get_or_insert_with(HashSet::new).extend(pids);
}

/// No game running any more: nothing to follow.
pub fn clear() {
    *GAME_PIDS.lock().unwrap_or_else(|e| e.into_inner()) = None;
    LOG.lock().unwrap_or_else(|e| e.into_inner()).clear();
}

/// The process of the window in front (Windows).
#[cfg(target_os = "windows")]
pub fn front_pid() -> Option<u32> {
    foreground_pid()
}

#[cfg(target_os = "windows")]
fn foreground_pid() -> Option<u32> {
    use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};
    let hwnd = unsafe { GetForegroundWindow() };
    if hwnd.0.is_null() {
        return None;
    }
    let mut pid = 0u32;
    unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
    (pid != 0).then_some(pid)
}

/// Starts the background check (Windows; elsewhere clips stay whole).
pub fn start() {
    #[cfg(target_os = "windows")]
    std::thread::spawn(|| loop {
        std::thread::sleep(Duration::from_millis(500));
        let pids = GAME_PIDS.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let Some(pids) = pids else { continue };
        let in_front = foreground_pid().is_some_and(|p| pids.contains(&p));
        let mut log = LOG.lock().unwrap_or_else(|e| e.into_inner());
        if log.last().map(|(_, f)| *f) != Some(in_front) {
            log.push((SystemTime::now(), in_front));
        }
        let cutoff = SystemTime::now() - KEEP;
        // Keep the last change before the cutoff: it says the state after it.
        let old = log.iter().filter(|(t, _)| *t < cutoff).count();
        if old > 1 {
            log.drain(..old - 1);
        }
    });
}

/// Share of [from, to] the game was in front (1.0 when nothing is known).
fn front_share(log: &[(SystemTime, bool)], from: SystemTime, to: SystemTime) -> f64 {
    let total = to.duration_since(from).unwrap_or_default().as_secs_f64();
    if total <= 0.0 {
        return 1.0;
    }
    // Before the first entry: unknown, counted as in front.
    let mut state = log.iter().take_while(|(t, _)| *t <= from).last().map(|(_, f)| *f).unwrap_or(true);
    let mut at = from;
    let mut front = 0.0;
    for (t, f) in log.iter().filter(|(t, _)| *t > from && *t < to) {
        if state {
            front += t.duration_since(at).unwrap_or_default().as_secs_f64();
        }
        state = *f;
        at = *t;
    }
    if state {
        front += to.duration_since(at).unwrap_or_default().as_secs_f64();
    }
    front / total
}

/// Replay segments (end time, file), oldest first: the newest `take` of them
/// recorded while the game was in front. None when nothing was left out.
pub fn game_only_segments(segments: &[(SystemTime, PathBuf)], take: usize, segment: Duration) -> Option<Vec<(SystemTime, PathBuf)>> {
    let log = LOG.lock().unwrap_or_else(|e| e.into_inner());
    if log.is_empty() {
        return None;
    }
    let mut kept = Vec::new();
    let mut skipped = false;
    for i in (0..segments.len()).rev() {
        let end = segments[i].0;
        // A segment starts when the one before it ended.
        let start = if i > 0 { segments[i - 1].0 } else { end - segment };
        if front_share(&log, start, end) >= 0.5 {
            kept.push(segments[i].clone());
            if kept.len() == take {
                break;
            }
        } else {
            skipped = true;
        }
    }
    if !skipped || kept.is_empty() {
        return None;
    }
    kept.reverse();
    Some(kept)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn time_behind_another_window_is_measured() {
        let t = |s: u64| SystemTime::UNIX_EPOCH + Duration::from_secs(1_000 + s);
        let log = [(t(0), true), (t(10), false), (t(14), true)];
        assert_eq!(front_share(&log, t(2), t(8)), 1.0);
        assert_eq!(front_share(&log, t(10), t(13)), 0.0);
        assert!((front_share(&log, t(9), t(15)) - 2.0 / 6.0).abs() < 1e-9);
        assert_eq!(front_share(&[], t(0), t(3)), 1.0);
    }
}

//! Offline voice commands: "Kuro, clip", "Kuro, lance Overwatch"…
//!
//! Windows' own speech recognizer with a fixed grammar (SRGS): it only
//! listens for Kuro's phrases, runs on the PC and sends no audio anywhere.
//! Every phrase starts with "Kuro" so normal talk in voice chat never
//! triggers anything.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};

use tauri::{AppHandle, Emitter};

#[derive(Clone, Debug, PartialEq)]
pub enum VoiceCommand {
    Clip,
    Screenshot,
    Bookmark,
    Show,
    /// Library id of the game.
    Launch(String),
}

/// Bumped to stop the running listener (turned off, or restarted).
static GENERATION: AtomicU64 = AtomicU64::new(0);

/// Starts or stops listening.
pub fn apply(app: &AppHandle, enabled: bool) {
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    if !enabled {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        #[cfg(target_os = "windows")]
        if let Err(e) = listen(&app, generation) {
            crate::capture::record_engine_event(crate::tr!("Commandes vocales : {e}", "Voice commands: {e}"));
            let _ = app.emit("voice-status", e);
        }
        #[cfg(not(target_os = "windows"))]
        let _ = (&app, generation);
    });
}

/// How a game name is said: no ™/®, punctuation or symbols the recognizer can't voice.
pub fn spoken_name(name: &str, fr: bool) -> String {
    let mut s = String::new();
    for c in name.chars() {
        match c {
            '&' => s.push_str(if fr { " et " } else { " and " }),
            '+' => s.push_str(" plus "),
            c if c.is_alphanumeric() || c == '\'' => s.extend(c.to_lowercase()),
            _ => s.push(' '),
        }
    }
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Every phrase Kuro listens for, and what it does.
pub fn phrases(fr: bool, games: &[(String, String)]) -> Vec<(String, VoiceCommand)> {
    let mut out: Vec<(String, VoiceCommand)> = Vec::new();
    let mut add = |phrase: String, cmd: VoiceCommand| {
        if !phrase.is_empty() && !out.iter().any(|(p, _)| *p == phrase) {
            out.push((phrase, cmd));
        }
    };
    // Both languages, whatever the recognizer: players say "Kuro clip that"
    // to a French recognizer (Medal's phrase) as often as "Kuro clippe ça".
    let _ = fr;
    let fixed: &[(&str, VoiceCommand)] = &[
            ("kuro clip", VoiceCommand::Clip),
            ("kuro clippe", VoiceCommand::Clip),
            ("kuro clippe ça", VoiceCommand::Clip),
            ("kuro clip ça", VoiceCommand::Clip),
            ("kuro enregistre", VoiceCommand::Clip),
            ("kuro sauvegarde", VoiceCommand::Clip),
            ("kuro capture d'écran", VoiceCommand::Screenshot),
            ("kuro screenshot", VoiceCommand::Screenshot),
            ("kuro photo", VoiceCommand::Screenshot),
            ("kuro marqueur", VoiceCommand::Bookmark),
            ("kuro marque ça", VoiceCommand::Bookmark),
            ("kuro ouvre toi", VoiceCommand::Show),
            ("kuro affiche toi", VoiceCommand::Show),
            ("kuro clip that", VoiceCommand::Clip),
            ("kuro clip it", VoiceCommand::Clip),
            ("kuro save that", VoiceCommand::Clip),
            ("kuro screenshot", VoiceCommand::Screenshot),
            ("kuro take a screenshot", VoiceCommand::Screenshot),
            ("kuro bookmark", VoiceCommand::Bookmark),
            ("kuro mark that", VoiceCommand::Bookmark),
            ("kuro open", VoiceCommand::Show),
            ("kuro show yourself", VoiceCommand::Show),
        ];
    for (p, cmd) in fixed {
        add(p.to_string(), cmd.clone());
    }
    let verbs: &[&str] = &["lance", "ouvre le jeu", "joue à", "launch", "play", "start"];
    for (id, name) in games {
        let full = spoken_name(name, fr);
        // "Overwatch 2", but also "Overwatch"; "Call of Duty: Black Ops 6" and "Call of Duty".
        let short = name
            .split([':', '-', '–', '(', '|'])
            .next()
            .map(|s| spoken_name(s, fr))
            .unwrap_or_default();
        let mut names = vec![full.clone()];
        if !short.is_empty() && short != full {
            names.push(short.clone());
        }
        if let Some(stripped) = full.strip_suffix(|c: char| c.is_ascii_digit()).map(str::trim_end) {
            if !stripped.is_empty() && stripped.chars().count() >= 4 {
                names.push(stripped.to_string());
            }
        }
        for n in names.into_iter().filter(|n| n.chars().count() >= 2 && n.chars().count() <= 48) {
            for verb in verbs {
                add(format!("kuro {verb} {n}"), VoiceCommand::Launch(id.clone()));
            }
        }
    }
    out
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

/// SRGS grammar: one rule, one item per phrase.
pub fn grammar_xml(lang_tag: &str, phrases: &[(String, VoiceCommand)]) -> String {
    let items: String = phrases.iter().map(|(p, _)| format!("      <item>{}</item>\n", xml_escape(p))).collect();
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<grammar version=\"1.0\" xml:lang=\"{lang_tag}\" root=\"command\" xmlns=\"http://www.w3.org/2001/06/grammar\">\n  <rule id=\"command\" scope=\"public\">\n    <one-of>\n{items}    </one-of>\n  </rule>\n</grammar>\n"
    )
}

fn run(app: &AppHandle, cmd: VoiceCommand) {
    use crate::overlay::show_overlay_notification as notify;
    let app = app.clone();
    std::thread::spawn(move || match cmd {
        VoiceCommand::Clip => match crate::capture::save_replay_clip(&app) {
            Ok(item) => {
                if load_sound(&app) {
                    crate::overlay::play_chime("clip");
                }
                notify(&app, "clip", crate::tr!("Clip sauvegardé", "Clip saved"), item.game_name.clone().unwrap_or_else(|| item.filename.clone()));
                let _ = app.emit("capture-created", item);
            }
            Err(e) => notify(&app, "error", crate::tr!("Clip impossible", "Couldn't save the clip"), e),
        },
        VoiceCommand::Screenshot => match crate::capture::take_screenshot(&app) {
            Ok(item) => {
                if load_sound(&app) {
                    crate::overlay::play_chime("screenshot");
                }
                notify(&app, "screenshot", crate::tr!("Capture d'écran enregistrée", "Screenshot saved"), item.filename.clone());
                let _ = app.emit("capture-created", item);
            }
            Err(e) => notify(&app, "error", crate::tr!("Capture impossible", "Couldn't take the screenshot"), e),
        },
        VoiceCommand::Bookmark => crate::capture::add_timeline_bookmark(&app, Some(crate::tr!("Marqueur vocal", "Voice bookmark")), "bookmark"),
        VoiceCommand::Show => crate::tray::show_main(&app),
        VoiceCommand::Launch(id) => {
            let Some(game) = crate::commands::get_games_cached(&app).into_iter().find(|g| g.id == id) else { return };
            let name = game.name.clone();
            match crate::commands::launch_game(app.clone(), game.id, game.source, game.exe_path) {
                Ok(()) => notify(&app, "autoclip", crate::tr!("Lancement", "Launching"), name),
                Err(e) => notify(&app, "error", crate::tr!("Lancement impossible", "Couldn't launch"), e),
            }
        }
    });
}

#[cfg(target_os = "windows")]
fn listen(app: &AppHandle, generation: u64) -> Result<(), String> {
    use std::sync::atomic::AtomicBool;
    use std::sync::Arc;
    use tauri::Manager;
    use windows::core::HSTRING;
    use windows::Foundation::{TimeSpan, TypedEventHandler};
    use windows::Globalization::Language;
    use windows::Media::SpeechRecognition::{
        SpeechContinuousRecognitionCompletedEventArgs, SpeechContinuousRecognitionResultGeneratedEventArgs,
        SpeechContinuousRecognitionSession, SpeechRecognitionConfidence, SpeechRecognitionGrammarFileConstraint,
        SpeechRecognitionResultStatus, SpeechRecognizer,
    };
    use windows::Storage::StorageFile;

    let err = |e: windows::core::Error| e.message().to_string();
    unsafe {
        let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED);
    }

    // The UI language when Windows has its speech pack, else Windows' own.
    let wanted = if crate::i18n::is_french() { "fr" } else { "en" };
    let supported = SpeechRecognizer::SupportedGrammarLanguages().map_err(err)?;
    let mut lang = None;
    for l in &supported {
        if l.LanguageTag().map(|t| t.to_string().to_ascii_lowercase().starts_with(wanted)).unwrap_or(false) {
            lang = Some(l);
            break;
        }
    }
    let lang: Language = match lang {
        Some(l) => l,
        None => SpeechRecognizer::SystemSpeechLanguage().map_err(|_| {
            crate::tr!(
                "aucune reconnaissance vocale Windows installée (Paramètres > Heure et langue > Voix)",
                "no Windows speech recognition installed (Settings > Time & language > Speech)"
            )
        })?,
    };
    let tag = lang.LanguageTag().map_err(err)?.to_string();
    let fr = tag.to_ascii_lowercase().starts_with("fr");

    let games: Vec<(String, String)> = crate::commands::get_games_cached(app).into_iter().map(|g| (g.id, g.name)).take(400).collect();
    let table = phrases(fr, &games);
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("voice");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join("grammar.xml");
    std::fs::write(&path, grammar_xml(&tag, &table)).map_err(|e| e.to_string())?;
    let lookup: Arc<HashMap<String, VoiceCommand>> = Arc::new(table.into_iter().collect());

    let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path.to_string_lossy().as_ref()))
        .map_err(err)?
        .get()
        .map_err(err)?;
    let recognizer = SpeechRecognizer::Create(&lang).map_err(err)?;
    recognizer
        .Constraints()
        .map_err(err)?
        .Append(&SpeechRecognitionGrammarFileConstraint::Create(&file).map_err(err)?)
        .map_err(err)?;
    let compiled = recognizer.CompileConstraintsAsync().map_err(err)?.get().map_err(err)?;
    if compiled.Status().map_err(err)? != SpeechRecognitionResultStatus::Success {
        return Err(crate::tr!("grammaire refusée ({:?})", "grammar rejected ({:?})", compiled.Status()));
    }

    let session: SpeechContinuousRecognitionSession = recognizer.ContinuousRecognitionSession().map_err(err)?;
    // Keep listening through long silences (a whole match).
    let _ = session.SetAutoStopSilenceTimeout(TimeSpan { Duration: 10 * 3600 * 10_000_000 });
    let handler_app = app.clone();
    let handler_lookup = lookup.clone();
    session
        .ResultGenerated(&TypedEventHandler::<SpeechContinuousRecognitionSession, SpeechContinuousRecognitionResultGeneratedEventArgs>::new(
            move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let result = args.Result()?;
                let confident = matches!(result.Confidence()?, SpeechRecognitionConfidence::High | SpeechRecognitionConfidence::Medium);
                let text = result.Text()?.to_string().to_lowercase();
                if confident {
                    if let Some(cmd) = handler_lookup.get(text.trim()) {
                        run(&handler_app, cmd.clone());
                    }
                }
                Ok(())
            },
        ))
        .map_err(err)?;
    let stopped = Arc::new(AtomicBool::new(false));
    let stopped_flag = stopped.clone();
    session
        .Completed(&TypedEventHandler::<SpeechContinuousRecognitionSession, SpeechContinuousRecognitionCompletedEventArgs>::new(
            move |_, _| {
                stopped_flag.store(true, Ordering::SeqCst);
                Ok(())
            },
        ))
        .map_err(err)?;
    session.StartAsync().map_err(err)?.get().map_err(err)?;
    let _ = app.emit("voice-status", "listening");

    loop {
        std::thread::sleep(std::time::Duration::from_millis(300));
        if GENERATION.load(Ordering::SeqCst) != generation {
            let _ = session.StopAsync().and_then(|a| a.get());
            return Ok(());
        }
        // Stopped on its own (audio device change, long silence): listen again.
        if stopped.swap(false, Ordering::SeqCst) {
            std::thread::sleep(std::time::Duration::from_secs(1));
            let _ = session.StartAsync().and_then(|a| a.get());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn phrases_cover_commands_and_games() {
        let games = vec![
            ("2357570".to_string(), "Overwatch® 2".to_string()),
            ("1938090".to_string(), "Call of Duty®: Black Ops 6".to_string()),
            ("riot_valorant".to_string(), "VALORANT".to_string()),
        ];
        let fr = phrases(true, &games);
        let find = |p: &str| fr.iter().find(|(x, _)| x == p).map(|(_, c)| c.clone());
        assert_eq!(find("kuro clip"), Some(VoiceCommand::Clip));
        assert_eq!(find("kuro lance overwatch 2"), Some(VoiceCommand::Launch("2357570".into())));
        assert_eq!(find("kuro lance overwatch"), Some(VoiceCommand::Launch("2357570".into())));
        assert_eq!(find("kuro lance call of duty"), Some(VoiceCommand::Launch("1938090".into())));
        assert_eq!(find("kuro joue à valorant"), Some(VoiceCommand::Launch("riot_valorant".into())));
        let en = phrases(false, &games);
        assert!(en.iter().any(|(p, c)| p == "kuro clip that" && *c == VoiceCommand::Clip));
        assert!(en.iter().any(|(p, _)| p == "kuro launch valorant"));
        let xml = grammar_xml("fr-FR", &fr);
        assert!(xml.contains("<item>kuro capture d&apos;écran</item>"));
        assert_eq!(spoken_name("Tom Clancy's Rainbow Six® Siege", false), "tom clancy's rainbow six siege");
    }
}

#[cfg(all(test, target_os = "windows"))]
mod live {
    /// Compiles Kuro's grammar with this PC's Windows speech recognizer
    /// (no microphone needed): `cargo test -- --ignored voice_grammar_compiles --nocapture`
    #[test]
    #[ignore]
    fn voice_grammar_compiles() {
        use windows::core::HSTRING;
        use windows::Media::SpeechRecognition::{SpeechRecognitionGrammarFileConstraint, SpeechRecognizer};
        use windows::Storage::StorageFile;
        let lang = SpeechRecognizer::SystemSpeechLanguage().unwrap();
        let tag = lang.LanguageTag().unwrap().to_string();
        let games = vec![("1".to_string(), "Overwatch® 2".to_string()), ("2".to_string(), "VALORANT".to_string())];
        let table = super::phrases(tag.starts_with("fr"), &games);
        let path = std::env::temp_dir().join("kuro_voice_test.xml");
        std::fs::write(&path, super::grammar_xml(&tag, &table)).unwrap();
        let file = StorageFile::GetFileFromPathAsync(&HSTRING::from(path.to_string_lossy().as_ref())).unwrap().get().unwrap();
        let rec = SpeechRecognizer::Create(&lang).unwrap();
        rec.Constraints().unwrap().Append(&SpeechRecognitionGrammarFileConstraint::Create(&file).unwrap()).unwrap();
        let status = rec.CompileConstraintsAsync().unwrap().get().unwrap().Status().unwrap();
        println!("VOICE {tag}: {} phrases, compile status {status:?}", table.len());
    }
}

fn load_sound(app: &tauri::AppHandle) -> bool {
    crate::storage::load_settings(app).capture.sound_feedback
}

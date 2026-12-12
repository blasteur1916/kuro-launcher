//! Language of the messages the backend writes itself (errors, notifications,
//! Discord presence, game tags). The window sends the language it shows
//! (`set_ui_language`); French gets French, every other language English.

use std::sync::atomic::{AtomicBool, Ordering};

static FRENCH: AtomicBool = AtomicBool::new(false);

fn is_french_code(lang: &str) -> bool {
    lang.trim().eq_ignore_ascii_case("fr")
}

pub fn set_language(lang: &str) {
    FRENCH.store(is_french_code(lang), Ordering::Relaxed);
}

pub fn is_french() -> bool {
    FRENCH.load(Ordering::Relaxed)
}

/// `tr!("Texte {x}", "Text {x}", args…)`: `format!` in the current language.
#[macro_export]
macro_rules! tr {
    ($fr:literal, $en:literal $(, $arg:expr)* $(,)?) => {
        if $crate::i18n::is_french() {
            format!($fr $(, $arg)*)
        } else {
            format!($en $(, $arg)*)
        }
    };
}

#[tauri::command]
pub fn set_ui_language(lang: String) {
    set_language(&lang);
}

#[cfg(test)]
mod tests {
    // Tests never switch the global language: others run in parallel and
    // expect the default (English) messages.
    #[test]
    fn french_only_for_fr() {
        assert!(super::is_french_code("fr"));
        assert!(super::is_french_code(" FR "));
        for other in ["en", "es", "de", "pl", ""] {
            assert!(!super::is_french_code(other));
        }
    }

    #[test]
    fn formats_captured_and_positional_args() {
        let n = 3;
        assert_eq!(tr!("{n} clips sauvegardés", "{n} clips saved"), "3 clips saved");
        assert_eq!(tr!("Jeu {}", "Game {}", 7), "Game 7");
    }
}

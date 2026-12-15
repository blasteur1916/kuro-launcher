import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useI18n } from "../lib/i18n";
import { useDevTheme } from "./DevThemeContext";
import { useThemeEntries } from "./registry";

const TAPS = 7;
const WINDOW_MS = 2000;
const GLITCH_MS = 650;

/** `tap()` on every logo click; `TAPS` clicks within `WINDOW_MS` run `onSequence`. */
export function useLogoTaps(onSequence: () => void) {
  const times = useRef<number[]>([]);
  const [glitch, setGlitch] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const tap = () => {
    const now = performance.now();
    times.current = [...times.current.filter((t) => now - t < WINDOW_MS), now];
    if (times.current.length < TAPS) return;
    times.current = [];
    setGlitch(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setGlitch(false), GLITCH_MS);
    onSequence();
  };
  return { tap, glitch };
}

/** Theme list with per-theme switches and a way back to the default look. */
export function ThemeList() {
  const { pick } = useI18n();
  const ctl = useDevTheme();
  // Plugin overhauls are always listed; built-in dev themes stay behind the logo sequence.
  const themes = useThemeEntries().filter((t) => t.pluginId || ctl.unlocked);
  const row = (active: boolean) =>
    `w-full text-left rounded-xl px-4 py-3 transition-colors ${
      active ? "bg-accent text-zinc-950" : "bg-white/[0.05] text-white hover:bg-white/[0.09]"
    }`;
  return (
    <div className="flex flex-col gap-2">
      <button type="button" onClick={ctl.reset} className={row(!ctl.themeId)}>
        <span className="text-sm font-semibold">{pick("Par défaut", "Default", "Predeterminado", "Standard", "Domyślny")}</span>
        <span className={`block text-xs ${!ctl.themeId ? "text-zinc-950/60" : "text-white/45"}`}>Kuro · Ctrl+Shift+D</span>
      </button>
      {themes.map((t) => {
        const active = ctl.themeId === t.id;
        const opts = ctl.optionsFor(t.id);
        return (
          <div key={t.id} className="flex flex-col gap-1.5">
            <button type="button" onClick={() => ctl.setTheme(t.id)} className={row(active)}>
              <span className="text-sm font-semibold">{t.name}</span>
              <span className={`block text-xs ${active ? "text-zinc-950/60" : "text-white/45"}`}>
                {t.description} · {t.author}
              </span>
            </button>
            {active &&
              (t.options ?? []).map((o) => (
                <label key={o.id} className="flex items-center justify-between gap-4 px-4 py-1.5 text-xs text-white/70 cursor-pointer">
                  {o.label}
                  <input
                    type="checkbox"
                    checked={opts[o.id]}
                    onChange={(e) => ctl.setOption(t.id, o.id, e.target.checked)}
                    className="accent-white w-4 h-4"
                  />
                </label>
              ))}
          </div>
        );
      })}
    </div>
  );
}

export function ThemePicker() {
  const { pick } = useI18n();
  const ctl = useDevTheme();
  const close = () => ctl.setPickerOpen(false);
  useEffect(() => {
    if (!ctl.pickerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return createPortal(
    <AnimatePresence>
      {ctl.pickerOpen && (
        <motion.div
          key="theme-picker"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={close}
          className="fixed inset-0 z-[90] bg-black/70 flex items-center justify-center p-6"
        >
          <div
            role="dialog"
            aria-label={pick("Thèmes", "Themes", "Temas", "Themes", "Motywy")}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[80vh] overflow-y-auto no-scrollbar rounded-2xl bg-zinc-900 p-5 shadow-[0_24px_64px_rgba(0,0,0,0.8)]"
          >
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-base font-semibold text-white">{pick("Thèmes dev", "Dev themes", "Temas dev", "Dev-Themes", "Motywy dev")}</h2>
              <button type="button" onClick={close} className="text-sm text-white/50 hover:text-white">
                {pick("Fermer", "Close", "Cerrar", "Schließen", "Zamknij")}
              </button>
            </div>
            <ThemeList />
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}

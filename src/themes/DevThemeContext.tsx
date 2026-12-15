import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePluginRegistry } from "../plugins/host";
import { findTheme, loadDevTheme, themeOptions, type ThemeEntry } from "./registry";
import type { DevTheme, ThemeSound } from "./types";

export interface DevThemeState {
  theme: string;
  unlocked: boolean;
  options: Record<string, boolean>;
}

export interface DevThemeController {
  /** Active theme id; "" = default look. */
  themeId: string;
  entry: ThemeEntry | undefined;
  /** Loaded theme code; null while loading or on the default look. */
  theme: DevTheme | null;
  unlocked: boolean;
  /** Current theme's options with defaults applied. */
  options: Record<string, boolean>;
  setTheme: (id: string) => void;
  setOption: (themeId: string, option: string, value: boolean) => void;
  optionsFor: (themeId: string) => Record<string, boolean>;
  unlock: () => void;
  reset: () => void;
  playSound: (sound: ThemeSound) => void;
  pickerOpen: boolean;
  setPickerOpen: (open: boolean) => void;
}

const Ctx = createContext<DevThemeController | null>(null);

export const DevThemeProvider = Ctx.Provider;

export function useDevTheme(): DevThemeController {
  const ctl = useContext(Ctx);
  if (!ctl) throw new Error("useDevTheme outside DevThemeProvider");
  return ctl;
}

/**
 * Owns the active theme: loads its code, applies its class / CSS vars / option
 * classes to <html>, runs its setup, and binds Ctrl+Shift+D to the default look.
 * `save` persists through the app settings.
 */
export function useDevThemeController(state: DevThemeState, save: (next: DevThemeState) => void): DevThemeController {
  // Plugin overhauls register after startup; re-check the saved theme when they do.
  usePluginRegistry();
  const entry = findTheme(state.theme);
  const known = entry ? state.theme : "";
  const [theme, setLoaded] = useState<DevTheme | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    if (!known) {
      setLoaded(null);
      return;
    }
    let alive = true;
    void loadDevTheme(known)
      .then((t) => alive && setLoaded(t))
      .catch(() => alive && setLoaded(null));
    return () => {
      alive = false;
    };
  }, [known, entry]);

  const options = useMemo(() => themeOptions(known, state.options), [known, state.options, entry]);

  useEffect(() => {
    if (!theme || !known) return;
    const root = document.documentElement;
    const classes = [theme.className, ...Object.entries(options).filter(([, on]) => on).map(([o]) => `${known}-${o}`)]
      .filter((c): c is string => Boolean(c));
    root.classList.add(...classes);
    for (const [k, v] of Object.entries(theme.vars ?? {})) root.style.setProperty(k, v);
    const cleanup = theme.setup?.();
    return () => {
      root.classList.remove(...classes);
      for (const k of Object.keys(theme.vars ?? {})) root.style.removeProperty(k);
      if (typeof cleanup === "function") cleanup();
    };
  }, [theme, known, options]);

  const update = useCallback((patch: Partial<DevThemeState>) => save({ ...stateRef.current, ...patch }), [save]);
  const reset = useCallback(() => update({ theme: "" }), [update]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        if (stateRef.current.theme) reset();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [reset]);

  return {
    themeId: known,
    entry: known ? entry : undefined,
    theme: known ? theme : null,
    unlocked: state.unlocked,
    options,
    setTheme: (id) => update({ theme: id, unlocked: true }),
    setOption: (themeId, option, value) =>
      update({ options: { ...stateRef.current.options, [`${themeId}.${option}`]: value } }),
    optionsFor: (id) => themeOptions(id, state.options),
    unlock: () => {
      if (!stateRef.current.unlocked) update({ unlocked: true });
    },
    reset,
    playSound: (sound) => {
      if (options.sound === false) return;
      theme?.sounds?.[sound]?.();
    },
    pickerOpen,
    setPickerOpen,
  };
}

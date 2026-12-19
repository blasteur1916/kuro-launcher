import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import { useSyncExternalStore, type ComponentType } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { api } from "../lib/tauri";
import type { Game, ViewMode } from "../types";
import type { ThemeEntry } from "../themes/registry";
import type { DevTheme } from "../themes/types";
import { guard } from "./PluginBoundary";
import { BUILTIN_PLUGINS } from "./builtin";
import {
  PLUGIN_API_VERSION,
  type ActivateFn,
  type Dispose,
  type GameRef,
  type KuroPluginContext,
  type LauncherState,
  type OverhaulDefinition,
  type PluginEvents,
  type TabDefinition,
  type TopBarItemDefinition,
} from "./types";

/**
 * Runtime side of community plugins: imports enabled plugins, hands each one a
 * `KuroPluginContext`, and keeps what they register (tabs, settings, overhauls)
 * in a small store the UI subscribes to. Everything a plugin registers is
 * removed again when it is turned off or reloaded.
 */

export interface PluginTab {
  view: ViewMode;
  pluginId: string;
  label: string;
  order: number;
  component: TabDefinition["component"];
}

export interface PluginTopBarItem {
  key: string;
  pluginId: string;
  order: number;
  component: TopBarItemDefinition["component"];
}

export interface PluginSettings {
  pluginId: string;
  component: ComponentType;
}

export interface PluginOverhaul extends ThemeEntry {
  pluginId: string;
  theme: DevTheme;
}

interface Snapshot {
  tabs: PluginTab[];
  settings: PluginSettings[];
  topBar: PluginTopBarItem[];
  overhauls: PluginOverhaul[];
  /** Plugin id → load error. */
  errors: Record<string, string>;
  loaded: string[];
  /** Built-in plugins the user turned off. */
  builtinOff: string[];
}

const BUILTIN_OFF_KEY = "kuro.builtinPlugins.off";

function readBuiltinOff(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(BUILTIN_OFF_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

let snap: Snapshot = { tabs: [], settings: [], topBar: [], overhauls: [], errors: {}, loaded: [], builtinOff: readBuiltinOff() };
const listeners = new Set<() => void>();

function update(patch: (s: Snapshot) => Partial<Snapshot>) {
  snap = { ...snap, ...patch(snap) };
  listeners.forEach((l) => l());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function usePluginRegistry(): Snapshot {
  const get = () => snap;
  return useSyncExternalStore(subscribe, get, get);
}

export const getPluginRegistry = () => snap;

export function findOverhaul(id: string): PluginOverhaul | undefined {
  return snap.overhauls.find((o) => o.id === id);
}

// ---- launcher bridge: App pushes its state and actions here ----

const EMPTY_STATE: LauncherState = {
  games: [],
  runningGameIds: new Set(),
  selectedGame: null,
  activeView: "hero",
  language: "en",
  customCovers: {},
  customHeroes: {},
  customLogos: {},
};

let launcherState = EMPTY_STATE;
/** What App hands over; the plugin-facing versions also accept game ids. */
export interface HostActions {
  play: (game: Game) => void;
  stop: (game: Game) => void;
  select: (game: Game) => void;
  openDetails: (game: Game) => void;
  navigate: (view: ViewMode) => void;
  toast: (message: string) => void;
  setCover: (game: Game, url: string) => Promise<void>;
  setHero: (game: Game, url: string) => Promise<void>;
  setLogo: (game: Game, url: string) => Promise<void>;
}

let launcherActions: HostActions | null = null;
const stateListeners = new Set<() => void>();
const eventHandlers = new Map<keyof PluginEvents, Set<(p: never) => void>>();

function emit<K extends keyof PluginEvents>(event: K, payload: PluginEvents[K]) {
  eventHandlers.get(event)?.forEach((h) => {
    try {
      (h as (p: PluginEvents[K]) => void)(payload);
    } catch (err) {
      console.error(`[plugin] ${event} handler failed`, err);
    }
  });
}

/** Called by App after every render; derives plugin events from what changed. */
export function syncLauncher(next: LauncherState, actions: HostActions) {
  launcherActions = actions;
  const prev = launcherState;
  if (
    prev.games === next.games &&
    prev.runningGameIds === next.runningGameIds &&
    prev.selectedGame === next.selectedGame &&
    prev.activeView === next.activeView &&
    prev.language === next.language &&
    prev.customCovers === next.customCovers &&
    prev.customHeroes === next.customHeroes &&
    prev.customLogos === next.customLogos
  ) {
    return;
  }
  launcherState = next;
  stateListeners.forEach((l) => l());
  if (prev === EMPTY_STATE) return;

  if (prev.activeView !== next.activeView) emit("view:changed", { view: next.activeView, previous: prev.activeView });
  if (prev.games !== next.games) emit("library:changed", { games: next.games });
  if (prev.selectedGame?.id !== next.selectedGame?.id) emit("game:selected", { game: next.selectedGame });
  if (prev.runningGameIds !== next.runningGameIds) {
    const byId = (id: string) => next.games.find((g) => g.id === id) ?? prev.games.find((g) => g.id === id);
    for (const id of next.runningGameIds) {
      const game = !prev.runningGameIds.has(id) && byId(id);
      if (game) emit("game:started", { game });
    }
    for (const id of prev.runningGameIds) {
      const game = !next.runningGameIds.has(id) && byId(id);
      if (game) emit("game:exited", { game });
    }
  }
}

function useLauncherState(): LauncherState {
  return useSyncExternalStore(
    (l) => {
      stateListeners.add(l);
      return () => stateListeners.delete(l);
    },
    () => launcherState,
    () => launcherState
  );
}

function resolveGame(ref: GameRef): Game | undefined {
  return typeof ref === "string" ? launcherState.games.find((g) => g.id === ref) : ref;
}

// ---- loading ----

const ID_RE = /^[a-z0-9][a-z0-9_-]*$/;

// Bundled plugins alias `react` and `react/jsx-runtime` to these so they share Kuro's React
// (see docs/plugins/README.md, "Using JSX").
(globalThis as { KuroPlugins?: unknown }).KuroPlugins = { apiVersion: PLUGIN_API_VERSION, React, jsxRuntime };

interface Loaded {
  disposers: Dispose[];
}

// Events from plugins' native processes: plugin id → event → handlers.
const nativeHandlers = new Map<string, Map<string, Set<(data: unknown) => void>>>();
void listen<{ plugin: string; event: string; data: unknown }>("native-plugin-event", ({ payload }) => {
  nativeHandlers.get(payload.plugin)?.get(payload.event)?.forEach((h) => {
    try {
      h(payload.data);
    } catch (err) {
      console.error(`[plugin:${payload.plugin}] native "${payload.event}" handler failed`, err);
    }
  });
}).catch(() => {});

const loaded = new Map<string, Loaded>();
let queue: Promise<unknown> = Promise.resolve();

function storageFor(id: string) {
  const k = (key: string) => `kuro.plugin.${id}.${key}`;
  return {
    get<T>(key: string, fallback: T): T {
      try {
        const raw = localStorage.getItem(k(key));
        return raw === null ? fallback : (JSON.parse(raw) as T);
      } catch {
        return fallback;
      }
    },
    set(key: string, value: unknown) {
      try {
        localStorage.setItem(k(key), JSON.stringify(value));
      } catch {
        // Storage full or unavailable
      }
    },
    remove(key: string) {
      try {
        localStorage.removeItem(k(key));
      } catch {
        // Ignore
      }
    },
  };
}

function addStyle(id: string, css: string): Dispose {
  const el = document.createElement("style");
  el.dataset.kuroPlugin = id;
  el.textContent = css;
  document.head.appendChild(el);
  return () => el.remove();
}

function makeContext(info: { id: string; name: string; version: string; dir: string }, entry: Loaded): KuroPluginContext {
  const { id } = info;
  const track = (d: Dispose): Dispose => {
    let done = false;
    const once = () => {
      if (done) return;
      done = true;
      entry.disposers = entry.disposers.filter((x) => x !== once);
      d();
    };
    entry.disposers.push(once);
    return once;
  };
  const checkId = (kind: string, sub: string) => {
    if (!ID_RE.test(sub) || sub.includes("--")) {
      throw new Error(`${kind} id "${sub}" may only use a-z, 0-9, - and _ (no "--")`);
    }
  };
  const call = (fn: "play" | "stop" | "select" | "openDetails", ref: GameRef) => {
    const game = resolveGame(ref);
    if (game) launcherActions?.[fn](game);
  };

  return {
    apiVersion: PLUGIN_API_VERSION,
    plugin: info,
    React,
    h: React.createElement,

    registerTab(tab: TabDefinition) {
      checkId("Tab", tab.id);
      const view: ViewMode = `plugin:${id}/${tab.id}`;
      const item: PluginTab = {
        view,
        pluginId: id,
        label: tab.label,
        order: tab.order ?? 100,
        component: guard(id, tab.component, null),
      };
      update((s) => ({ tabs: [...s.tabs.filter((t) => t.view !== view), item].sort((a, b) => a.order - b.order) }));
      return track(() => {
        update((s) => ({ tabs: s.tabs.filter((t) => t !== item) }));
        if (launcherState.activeView === view) launcherActions?.navigate("hero");
      });
    },

    registerSettings(component) {
      const item: PluginSettings = { pluginId: id, component: guard(id, component, null) };
      update((s) => ({ settings: [...s.settings, item] }));
      return track(() => update((s) => ({ settings: s.settings.filter((x) => x !== item) })));
    },

    registerTopBarItem(t: TopBarItemDefinition) {
      checkId("Top bar item", t.id);
      const key = `${id}/${t.id}`;
      const item: PluginTopBarItem = { key, pluginId: id, order: t.order ?? 100, component: guard(id, t.component, null) };
      update((s) => ({ topBar: [...s.topBar.filter((x) => x.key !== key), item].sort((a, b) => a.order - b.order) }));
      return track(() => update((s) => ({ topBar: s.topBar.filter((x) => x !== item) })));
    },

    native: {
      call: <T,>(method: string, params?: unknown) => api.nativePluginCall<T>(id, method, params),
      on(event, handler) {
        const byEvent = nativeHandlers.get(id) ?? new Map<string, Set<(data: unknown) => void>>();
        nativeHandlers.set(id, byEvent);
        const set = byEvent.get(event) ?? new Set();
        byEvent.set(event, set);
        set.add(handler);
        return track(() => set.delete(handler));
      },
    },

    registerOverhaul(o: OverhaulDefinition) {
      checkId("Overhaul", o.id);
      const comps = o.theme.components ?? {};
      // A crashing overhaul component falls back to the default UI instead of a blank window.
      const theme: DevTheme = {
        ...o.theme,
        components: Object.fromEntries(
          Object.entries(comps).map(([k, c]) => [k, c && guard(id, c as ComponentType, null)])
        ) as DevTheme["components"],
      };
      const item: PluginOverhaul = {
        id: `${id}--${o.id}`,
        pluginId: id,
        name: o.name,
        author: info.name,
        description: o.description ?? "",
        options: o.options,
        theme,
      };
      update((s) => ({ overhauls: [...s.overhauls.filter((x) => x.id !== item.id), item] }));
      return track(() => update((s) => ({ overhauls: s.overhauls.filter((x) => x !== item) })));
    },

    on(event, handler) {
      const set = eventHandlers.get(event) ?? new Set();
      eventHandlers.set(event, set);
      set.add(handler as (p: never) => void);
      return track(() => set.delete(handler as (p: never) => void));
    },

    launcher: {
      getState: () => launcherState,
      useState: useLauncherState,
      play: (g) => call("play", g),
      stop: (g) => call("stop", g),
      select: (g) => call("select", g),
      openDetails: (g) => call("openDetails", g),
      navigate: (view) => launcherActions?.navigate(view),
      toast: (message) => launcherActions?.toast(String(message)),
      setCover: async (g, url) => {
        const game = resolveGame(g);
        if (game && launcherActions) await launcherActions.setCover(game, String(url));
      },
      setHero: async (g, url) => {
        const game = resolveGame(g);
        if (game && launcherActions) await launcherActions.setHero(game, String(url));
      },
      setLogo: async (g, url) => {
        const game = resolveGame(g);
        if (game && launcherActions) await launcherActions.setLogo(game, String(url));
      },
    },

    storage: storageFor(id),
    addStyle: (css) => track(addStyle(id, css)),
    assetUrl: (rel) => {
      const clean = rel.replace(/\\/g, "/").replace(/^\.?\//, "");
      if (clean.split("/").includes("..")) throw new Error("assetUrl: path must stay inside the plugin folder");
      return convertFileSrc(`${info.dir}/${clean}`);
    },
    onDispose: (fn) => void track(fn),
    log: (...args) => console.log(`[plugin:${id}]`, ...args),
  };
}

/** Built-in plugins ship with Kuro and are on until the user turns them off. */
export function setBuiltinEnabled(id: string, enabled: boolean): Promise<unknown> {
  const off = snap.builtinOff.filter((x) => x !== id).concat(enabled ? [] : [id]);
  try {
    localStorage.setItem(BUILTIN_OFF_KEY, JSON.stringify(off));
  } catch {
    // Storage unavailable: the choice lasts until restart
  }
  update(() => ({ builtinOff: off }));
  return syncPlugins();
}

async function load(id: string, info: { name: string; version: string; dir: string }, builtin?: ActivateFn) {
  const entry: Loaded = { disposers: [] };
  loaded.set(id, entry);
  const fail = (err: unknown) => {
    console.error(`[plugin:${id}] failed to load`, err);
    update((s) => ({ errors: { ...s.errors, [id]: err instanceof Error ? err.message : String(err) } }));
  };
  try {
    let activate = builtin;
    if (!activate) {
      const src = await api.readUserPlugin(id);
      if (src.style) entry.disposers.push(addStyle(id, src.style));
      const blob = new Blob([`${src.code}\n//# sourceURL=kuro-plugin://${id}/main.js`], { type: "text/javascript" });
      const url = URL.createObjectURL(blob);
      let mod: { default?: ActivateFn; activate?: ActivateFn };
      try {
        mod = await import(/* @vite-ignore */ url);
      } finally {
        URL.revokeObjectURL(url);
      }
      activate = mod.activate ?? mod.default;
      if (typeof activate !== "function") throw new Error("the entry file must export an `activate` function (or a default one)");
    }
    const cleanup = await activate(makeContext({ id, ...info }, entry));
    if (typeof cleanup === "function") entry.disposers.push(cleanup);
    update((s) => ({ loaded: [...s.loaded.filter((x) => x !== id), id] }));
  } catch (err) {
    unload(id);
    loaded.set(id, entry);
    fail(err);
  }
}

function unload(id: string) {
  const entry = loaded.get(id);
  loaded.delete(id);
  for (const d of [...(entry?.disposers ?? [])].reverse()) {
    try {
      d();
    } catch (err) {
      console.error(`[plugin:${id}] cleanup failed`, err);
    }
  }
  if (entry) entry.disposers = [];
  // Ends the plugin's native process too (it restarts on the next call).
  nativeHandlers.delete(id);
  if (entry && !BUILTIN_PLUGINS.some((b) => b.id === id)) void api.nativePluginStop(id).catch(() => {});
  update((s) => {
    const errors = { ...s.errors };
    delete errors[id];
    return { errors, loaded: s.loaded.filter((x) => x !== id) };
  });
}

/**
 * Loads plugins that are on and unloads the rest. With `reload`, plugins that
 * are already running are restarted too (picks up edited files).
 */
export function syncPlugins(reload = false): Promise<unknown> {
  queue = queue.then(async () => {
    const list = await api.listUserPlugins().catch(() => []);
    // A user plugin can't take a built-in's id.
    const isBuiltin = (id: string) => BUILTIN_PLUGINS.some((b) => b.id === id);
    const wanted = new Map<string, { name: string; version: string; dir: string; activate?: ActivateFn }>(
      list.filter((p) => p.enabled && !p.error && !isBuiltin(p.id)).map((p) => [p.id, p])
    );
    for (const b of BUILTIN_PLUGINS) {
      if (!snap.builtinOff.includes(b.id)) wanted.set(b.id, { name: b.name, version: b.version, dir: "", activate: b.activate });
    }
    for (const id of [...loaded.keys()]) {
      if (!wanted.has(id) || (reload && !isBuiltin(id))) unload(id);
    }
    for (const [id, p] of wanted) {
      if (!loaded.has(id)) await load(id, { name: p.name, version: p.version, dir: p.dir }, p.activate);
    }
  });
  return queue;
}

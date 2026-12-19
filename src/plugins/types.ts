import type { ComponentType } from "react";
import type * as ReactNS from "react";
import type { Game, ViewMode } from "../types";
import type { DevTheme, ThemeOption } from "../themes/types";

// Public plugin API (v1). Keep docs/plugins/kuro-plugin.d.ts in sync with this file.

export const PLUGIN_API_VERSION = 1;

export type Dispose = () => void;

/** What the launcher looks like right now; plugins read it with `kuro.launcher.useState()`. */
export interface LauncherState {
  games: Game[];
  runningGameIds: ReadonlySet<string>;
  selectedGame: Game | null;
  activeView: ViewMode;
  language: string;
  /** Game id → cover the user picked (https URL or local path). */
  customCovers: Readonly<Record<string, string>>;
  /** Game id → background art the user picked. */
  customHeroes: Readonly<Record<string, string>>;
  /** Game id → logo the user picked. */
  customLogos: Readonly<Record<string, string>>;
}

export type GameRef = Game | string;

export interface LauncherActions {
  play: (game: GameRef) => void;
  stop: (game: GameRef) => void;
  select: (game: GameRef) => void;
  openDetails: (game: GameRef) => void;
  navigate: (view: ViewMode) => void;
  toast: (message: string) => void;
  /** Sets the game's library cover (https URL or local image path); "" restores the original. */
  setCover: (game: GameRef, url: string) => Promise<void>;
  /** Same for the wide background art shown on the Start page and details. */
  setHero: (game: GameRef, url: string) => Promise<void>;
  /** Same for the logo drawn over the background. */
  setLogo: (game: GameRef, url: string) => Promise<void>;
}

export interface PluginEvents {
  /** The visible page changed. */
  "view:changed": { view: ViewMode; previous: ViewMode };
  /** The library list was reloaded. */
  "library:changed": { games: Game[] };
  /** A game process appeared. */
  "game:started": { game: Game };
  /** A game process went away. */
  "game:exited": { game: Game };
  /** The selected game on the Start page changed. */
  "game:selected": { game: Game | null };
}

export interface PluginTabProps {
  /** Navigates back to the Start page. */
  close: () => void;
}

export interface TabDefinition {
  /** Unique inside the plugin: a-z, 0-9, - and _. */
  id: string;
  label: string;
  component: ComponentType<PluginTabProps>;
  /** Sorts plugin tabs among themselves (they sit between Clips and Settings); lower first, default 100. */
  order?: number;
}

export interface TopBarItemDefinition {
  /** Unique inside the plugin: a-z, 0-9, - and _. */
  id: string;
  /** Rendered in the top bar, left of search and the profile avatar, on every page. */
  component: ComponentType;
  /** Sorts plugin items among themselves (lower = further left), default 100. */
  order?: number;
}

/** The plugin's Rust crate, run as a child process (see docs/plugins, "Native code"). */
export interface PluginNative {
  /** Sends `{ id, method, params }` to the process (started on first use) and resolves with its `result`. */
  call: <T = unknown>(method: string, params?: unknown) => Promise<T>;
  /** Messages the process writes as `{ "event": name, "data": … }`. */
  on: (event: string, handler: (data: unknown) => void) => Dispose;
}

export interface OverhaulDefinition {
  /** Unique inside the plugin. The theme id becomes `<plugin id>--<id>`. */
  id: string;
  name: string;
  description?: string;
  options?: ThemeOption[];
  theme: DevTheme;
}

export interface PluginStorage {
  get<T>(key: string, fallback: T): T;
  set(key: string, value: unknown): void;
  remove(key: string): void;
}

export interface PluginInfoForCode {
  id: string;
  name: string;
  version: string;
  /** Absolute path of the plugin folder. */
  dir: string;
}

/** The single argument of a plugin's `activate`. */
export interface KuroPluginContext {
  apiVersion: number;
  plugin: PluginInfoForCode;
  React: typeof ReactNS;
  /** `React.createElement`, for plugins written without JSX. */
  h: typeof ReactNS.createElement;
  registerTab: (tab: TabDefinition) => Dispose;
  registerSettings: (component: ComponentType) => Dispose;
  registerOverhaul: (overhaul: OverhaulDefinition) => Dispose;
  registerTopBarItem: (item: TopBarItemDefinition) => Dispose;
  native: PluginNative;
  on: <K extends keyof PluginEvents>(event: K, handler: (payload: PluginEvents[K]) => void) => Dispose;
  launcher: LauncherActions & {
    getState: () => LauncherState;
    useState: () => LauncherState;
  };
  storage: PluginStorage;
  addStyle: (css: string) => Dispose;
  /** URL the webview can load for a file inside the plugin folder (images, sounds, fonts). */
  assetUrl: (relativePath: string) => string;
  onDispose: (fn: Dispose) => void;
  log: (...args: unknown[]) => void;
}

export type ActivateFn = (kuro: KuroPluginContext) => void | Dispose | Promise<void | Dispose>;

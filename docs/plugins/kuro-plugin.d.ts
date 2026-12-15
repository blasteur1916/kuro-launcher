// Type definitions for the Kuro plugin API, version 1.
// Copy this file into your plugin project (or reference it from tsconfig.json)
// and `import type { KuroPluginContext } from "kuro-plugin"`.
// Source of truth: src/plugins/types.ts and src/themes/types.ts in the Kuro repo.

declare module "kuro-plugin" {
  import type * as React from "react";
  import type { ComponentType } from "react";

  /** "steam", "epic", "riot", "gog", "prism", "custom"... */
  export type GameSource = string;

  export interface Game {
    id: string;
    appid: string | null;
    name: string;
    source: GameSource;
    size_on_disk: number;
    /** Unix seconds; 0 = never. */
    last_played: number;
    playtime_minutes: number;
    playtime_2weeks_minutes: number;
    exe_path: string | null;
    install_dir: string | null;
    hero_url: string;
    logo_url: string;
    cover_url: string;
    icon_url: string;
    is_favorite: boolean;
    tag: string;
  }

  /** Built-in pages, plus `plugin:<plugin id>/<tab id>` for plugin tabs. */
  export type ViewMode = "hero" | "library" | "captures" | "settings" | `plugin:${string}`;

  export type Dispose = () => void;
  export type GameRef = Game | string;

  export interface LauncherState {
    games: Game[];
    runningGameIds: ReadonlySet<string>;
    selectedGame: Game | null;
    activeView: ViewMode;
    /** "fr" | "en" | "es" | "de" | "pl" */
    language: string;
    /** Game id → cover the user picked (https URL or local path). */
    customCovers: Readonly<Record<string, string>>;
    /** Game id → background art the user picked. */
    customHeroes: Readonly<Record<string, string>>;
  }

  export interface PluginEvents {
    "view:changed": { view: ViewMode; previous: ViewMode };
    "library:changed": { games: Game[] };
    "game:started": { game: Game };
    "game:exited": { game: Game };
    "game:selected": { game: Game | null };
  }

  export interface PluginTabProps {
    close: () => void;
  }

  export interface TabDefinition {
    id: string;
    label: string;
    component: ComponentType<PluginTabProps>;
    order?: number;
  }

  // ---- overhauls (same shape as Kuro's built-in dev themes) ----

  export interface ThemeOption {
    id: string;
    label: string;
    default: boolean;
  }

  export type ThemeSound = "click" | "launch" | "error";

  export interface ThemeNavProps {
    activeView: ViewMode;
    onSelectView: (view: ViewMode) => void;
    onLogoTap: () => void;
    logoGlitch: boolean;
    pluginTabs: { view: ViewMode; label: string }[];
  }

  export interface ThemeHomeProps {
    games: Game[];
    recentGames: Game[];
    selectedGame: Game | null;
    runningGameIds: Set<string>;
    launching: boolean;
    onSelect: (game: Game) => void;
    onPlay: (game: Game) => void;
    onStop: (game: Game) => void;
    onToggleFavorite: (game: Game) => void;
    onOpenDetails: (game: Game) => void;
    onOpenLibrary: () => void;
  }

  export interface ThemeLibraryProps {
    games: Game[];
    uninstalledGames: Game[];
    runningGameIds: Set<string>;
    onSelect: (game: Game) => void;
    onPlay: (game: Game) => void;
    onStop: (game: Game) => void;
    onToggleFavorite: (game: Game) => void;
    onOpenDetails: (game: Game) => void;
    onClose: () => void;
  }

  export interface ThemeLaunch {
    game: Game;
    status: "running" | "ok" | "error";
    message?: string;
    nonce: number;
  }

  export interface ThemeOverlayProps {
    games: Game[];
    activeView: ViewMode;
    navigate: (view: ViewMode) => void;
    play: (game: Game) => void;
    select: (game: Game) => void;
  }

  export interface DevTheme {
    className?: string;
    vars?: Record<string, string>;
    setup?: () => void | (() => void);
    /** Only played by Kuro's built-in themes' own components; plugins call their own sounds. */
    sounds?: Partial<Record<ThemeSound, () => void>>;
    components?: {
      NavBar?: ComponentType<ThemeNavProps>;
      Home?: ComponentType<ThemeHomeProps>;
      Library?: ComponentType<ThemeLibraryProps>;
      LaunchOverlay?: ComponentType<{ launch: ThemeLaunch | null }>;
      Overlay?: ComponentType<ThemeOverlayProps>;
    };
  }

  export interface TopBarItemDefinition {
    /** Unique inside the plugin: a-z, 0-9, - and _. */
    id: string;
    /** Rendered in the top bar, left of search and the profile avatar, on every page. */
    component: ComponentType;
    /** Sorts plugin items among themselves (lower = further left). Default 100. */
    order?: number;
  }

  /** The plugin's Rust crate, run as a child process. */
  export interface PluginNative {
    /** Sends `{ id, method, params }`; resolves with the process's `result`, rejects with its `error`. */
    call<T = unknown>(method: string, params?: unknown): Promise<T>;
    /** Lines the process writes as `{ "event": name, "data": … }`. */
    on(event: string, handler: (data: unknown) => void): Dispose;
  }

  export interface OverhaulDefinition {
    id: string;
    name: string;
    description?: string;
    options?: ThemeOption[];
    theme: DevTheme;
  }

  // ---- context ----

  export interface PluginStorage {
    get<T>(key: string, fallback: T): T;
    set(key: string, value: unknown): void;
    remove(key: string): void;
  }

  export interface KuroPluginContext {
    apiVersion: number;
    plugin: { id: string; name: string; version: string; dir: string };
    React: typeof React;
    h: typeof React.createElement;
    registerTab(tab: TabDefinition): Dispose;
    registerSettings(component: ComponentType): Dispose;
    registerOverhaul(overhaul: OverhaulDefinition): Dispose;
    registerTopBarItem(item: TopBarItemDefinition): Dispose;
    /** Talks to the plugin's Rust crate (manifest `"native"`). */
    native: PluginNative;
    on<K extends keyof PluginEvents>(event: K, handler: (payload: PluginEvents[K]) => void): Dispose;
    launcher: {
      getState(): LauncherState;
      /** React hook: re-renders when the launcher state changes. */
      useState(): LauncherState;
      play(game: GameRef): void;
      stop(game: GameRef): void;
      select(game: GameRef): void;
      openDetails(game: GameRef): void;
      navigate(view: ViewMode): void;
      toast(message: string): void;
      /** Sets the library cover (https URL or local image path); "" restores the original. */
      setCover(game: GameRef, url: string): Promise<void>;
      /** Same for the wide background art. */
      setHero(game: GameRef, url: string): Promise<void>;
    };
    storage: PluginStorage;
    addStyle(css: string): Dispose;
    assetUrl(relativePath: string): string;
    onDispose(fn: Dispose): void;
    log(...args: unknown[]): void;
  }

  export type ActivateFn = (kuro: KuroPluginContext) => void | Dispose | Promise<void | Dispose>;
}

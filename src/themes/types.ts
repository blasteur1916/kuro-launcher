import type { ComponentType } from "react";
import type { Game, ViewMode } from "../types";

/** Light, eagerly loaded description of a theme (`dev/<id>/meta.ts`). */
export interface ThemeMeta {
  name: string;
  author: string;
  description: string;
  /** On/off switches shown next to the theme; stored as "<id>.<option>". */
  options?: ThemeOption[];
}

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
  /** True for a moment after the logo sequence completes. */
  logoGlitch: boolean;
  /** Pages added by community plugins, in display order. */
  pluginTabs: { view: ViewMode; label: string }[];
  /** Downloads in progress (badge). */
  activeDownloads?: number;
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
  /** Changes on every launch, so a relaunch of the same game replays the animation. */
  nonce: number;
}

/** What an always-mounted theme overlay (command bar, effects) can drive. */
export interface ThemeOverlayProps {
  games: Game[];
  activeView: ViewMode;
  navigate: (view: ViewMode) => void;
  play: (game: Game) => void;
  select: (game: Game) => void;
}

/** A theme's code (`dev/<id>/index.tsx`, loaded lazily). Everything is optional. */
export interface DevTheme {
  /** Class put on <html> while active; scope ALL theme CSS under it. */
  className?: string;
  /** CSS custom properties set on <html> while active. */
  vars?: Record<string, string>;
  /** Side effects when activated; return a cleanup. */
  setup?: () => void | (() => void);
  sounds?: Partial<Record<ThemeSound, () => void>>;
  components?: {
    NavBar?: ComponentType<ThemeNavProps>;
    Home?: ComponentType<ThemeHomeProps>;
    Library?: ComponentType<ThemeLibraryProps>;
    LaunchOverlay?: ComponentType<{ launch: ThemeLaunch | null }>;
    Overlay?: ComponentType<ThemeOverlayProps>;
  };
}

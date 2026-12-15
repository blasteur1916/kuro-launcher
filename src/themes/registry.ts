import { findOverhaul, usePluginRegistry } from "../plugins/host";
import type { DevTheme, ThemeMeta } from "./types";

// Every folder in ./dev with a meta.ts + index.tsx is a theme; its folder name is its id.
const metas = import.meta.glob<{ default: ThemeMeta }>("./dev/*/meta.ts", { eager: true });
const loaders = import.meta.glob<{ default: DevTheme }>("./dev/*/index.tsx");

const folderId = (path: string) => path.split("/")[2];

export interface ThemeEntry extends ThemeMeta {
  id: string;
  /** Set for overhauls registered by a community plugin. */
  pluginId?: string;
}

export const DEV_THEMES: ThemeEntry[] = Object.entries(metas)
  .filter(([path]) => `./dev/${folderId(path)}/index.tsx` in loaders)
  .map(([path, mod]) => ({ ...mod.default, id: folderId(path) }))
  .sort((a, b) => a.name.localeCompare(b.name));

export function findTheme(id: string): ThemeEntry | undefined {
  return DEV_THEMES.find((t) => t.id === id) ?? findOverhaul(id);
}

/** Built-in dev themes followed by plugin overhauls; re-renders when plugins change. */
export function useThemeEntries(): ThemeEntry[] {
  return [...DEV_THEMES, ...usePluginRegistry().overhauls];
}

export async function loadDevTheme(id: string): Promise<DevTheme | null> {
  const overhaul = findOverhaul(id);
  if (overhaul) return overhaul.theme;
  const load = loaders[`./dev/${id}/index.tsx`];
  if (!load) return null;
  return (await load()).default;
}

/** A theme's option values, falling back to the defaults from its meta. */
export function themeOptions(id: string, stored: Record<string, boolean>): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const o of findTheme(id)?.options ?? []) {
    out[o.id] = stored[`${id}.${o.id}`] ?? o.default;
  }
  return out;
}

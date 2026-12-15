import type { ActivateFn } from "../types";
import { activate as covers } from "./covers";

/** A plugin that ships inside Kuro: on by default, toggled in Settings → Plugins. */
export interface BuiltinPlugin {
  id: string;
  name: string;
  version: string;
  description: string;
  activate: ActivateFn;
}

export const BUILTIN_PLUGINS: BuiltinPlugin[] = [
  {
    id: "kuro_covers",
    name: "Custom Covers",
    version: "1.0.0",
    description:
      "Search SteamGridDB for covers and backgrounds, paste an image URL or pick a file, and manage every custom image in one place.",
    activate: covers,
  },
];

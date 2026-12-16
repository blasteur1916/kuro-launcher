import { resolveImageSrc } from "../../../lib/tauri";
import type { Game, ViewMode } from "../../../types";

export const PROMPT = "scplegion@kuro";

export const VIEW_PATHS: Record<ViewMode, string> = {
  hero: "~",
  library: "~/library",
  catalog: "~/store",
  downloads: "~/downloads",
  captures: "~/clips",
  settings: "~/settings",
};

/** Prompt path for any page, plugin tabs included. */
export const viewPath = (view: ViewMode): string =>
  view.startsWith("plugin:") ? `~/${view.slice(view.indexOf("/") + 1)}` : VIEW_PATHS[view];

export const VIEW_NAMES: Record<ViewMode, string> = {
  hero: "start",
  library: "library",
  catalog: "store",
  downloads: "downloads",
  captures: "clips",
  settings: "settings",
};

export const VIEW_ORDER: ViewMode[] = ["hero", "library", "captures", "settings"];

const pad = (n: number) => String(n).padStart(2, "0");

export function fmtPlaytime(minutes: number): string {
  if (!minutes) return "--";
  const h = Math.floor(minutes / 60);
  return h > 0 ? `${h}h${pad(minutes % 60)}m` : `${minutes}m`;
}

export function fmtDate(unixSecs: number): string {
  if (!unixSecs) return "never";
  const d = new Date(unixSecs * 1000);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fmtSize(bytes: number): string {
  if (!bytes) return "--";
  const units = ["B", "K", "M", "G", "T"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 || i === 0 ? v.toFixed(0) : v.toFixed(1)}${units[i]}`;
}

export const isInstalled = (g: Game) => !(g.source === "steam" && !g.install_dir);

/** ls-style mode column: installed games are "executable". */
export const modeString = (g: Game, running: boolean) =>
  `${running ? "r" : "-"}${isInstalled(g) ? "rwx" : "---"}${g.is_favorite ? "*" : "-"}`;

export function coverSrc(g: Game): string {
  if (g.cover_url) return resolveImageSrc(g.cover_url);
  if (g.source === "steam" && g.appid) {
    return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${g.appid}/library_600x900.jpg`;
  }
  return resolveImageSrc(g.hero_url || g.icon_url || "");
}

/** Best match for a typed name: exact, then prefix, then substring (case-insensitive). */
export function findGame(games: Game[], query: string): Game | undefined {
  const q = query.trim().toLowerCase().replace(/^["']|["']$/g, "");
  if (!q) return undefined;
  return (
    games.find((g) => g.name.toLowerCase() === q) ??
    games.find((g) => g.name.toLowerCase().startsWith(q)) ??
    games.find((g) => g.name.toLowerCase().includes(q))
  );
}

let audio: AudioContext | null = null;

/** Short square-wave blip; no asset files needed. */
export function blip(freq: number, ms: number, gain = 0.03) {
  try {
    audio ??= new AudioContext();
    const osc = audio.createOscillator();
    const amp = audio.createGain();
    osc.type = "square";
    osc.frequency.value = freq;
    amp.gain.value = gain;
    osc.connect(amp).connect(audio.destination);
    const t = audio.currentTime;
    amp.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    osc.start(t);
    osc.stop(t + ms / 1000);
  } catch {
    // No audio device: stay silent.
  }
}

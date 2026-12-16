import type { AppSettings, Game } from "../types";

/** Steam apps that are tools, not games: kept off the home screen by default. */
const TOOL_APPIDS = new Set([
  "431960", // Wallpaper Engine
  "1366800", // Crosshair X
  "993090", // Lossless Scaling
  "250820", // SteamVR
  "1905180", // OBS Studio
  "629520", // Soundpad
  "228980", // Steamworks Common Redistributables
  "1070560", // Steam Linux Runtime
  "1391110", // Steam Linux Runtime - Soldier
  "1628350", // Steam Linux Runtime - Sniper
  "1493710", // Proton Experimental
  "480", // Spacewar
]);

const TOOL_NAME = /\b(proton \d|proton experimental|steam linux runtime|redistributable|steamvr|wallpaper engine|crosshair ?x|lossless scaling)\b/i;

export function isToolByDefault(game: Game): boolean {
  return (game.source === "steam" && TOOL_APPIDS.has(game.appid ?? "")) || TOOL_NAME.test(game.name);
}

/** Whether a game stays off the home screen (the library always lists it). */
export function isHiddenFromHome(game: Game, settings: Pick<AppSettings, "home_hidden" | "home_shown">): boolean {
  if (settings.home_hidden?.includes(game.id)) return true;
  if (settings.home_shown?.includes(game.id)) return false;
  return isToolByDefault(game);
}

export type HomeSort = "recent" | "favorites" | "playtime";

export function sortForHome(games: Game[], sort: HomeSort): Game[] {
  const list = [...games];
  if (sort === "playtime") {
    return list.sort((a, b) => b.playtime_minutes - a.playtime_minutes || b.last_played - a.last_played);
  }
  const recent = (a: Game, b: Game) => b.last_played - a.last_played;
  if (sort === "favorites") {
    return list.sort((a, b) => Number(b.is_favorite) - Number(a.is_favorite) || recent(a, b));
  }
  return list.filter((g) => g.last_played > 0).sort(recent);
}

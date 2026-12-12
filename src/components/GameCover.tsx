import { useEffect, useMemo, useState } from "react";
import type { Game } from "../types";
import { resolveImageSrc } from "../lib/tauri";
import { fallbackArt } from "../lib/fallbackArt";

const STEAM_CDN = "https://cdn.cloudflare.steamstatic.com/steam/apps";

function coverCandidates(game: Game): string[] {
  const raw: string[] = [];
  if (game.cover_url) raw.push(resolveImageSrc(game.cover_url));
  if (game.source === "steam" && game.appid) raw.push(`${STEAM_CDN}/${game.appid}/library_600x900.jpg`);
  if (game.icon_url) raw.push(resolveImageSrc(game.icon_url));
  if (game.hero_url) raw.push(resolveImageSrc(game.hero_url));
  raw.push(fallbackArt(game));
  return Array.from(new Set(raw.filter(Boolean)));
}

export function GameCover({ game }: { game: Game }) {
  const candidates = useMemo(() => coverCandidates(game), [game]);
  const [idx, setIdx] = useState(0);
  // A new image (e.g. a custom cover) starts again from the first candidate.
  useEffect(() => setIdx(0), [candidates]);
  return (
    <img
      src={candidates[Math.min(idx, candidates.length - 1)]}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setIdx((i) => (i < candidates.length - 1 ? i + 1 : i))}
      className="absolute inset-0 w-full h-full object-cover"
    />
  );
}

/** Wide background art for a game (hero, then Steam's, then the cover). */
export function gameHeroSrc(game: Game): string {
  if (game.hero_url) return resolveImageSrc(game.hero_url);
  if (game.source === "steam" && game.appid) return `${STEAM_CDN}/${game.appid}/library_hero.jpg`;
  return resolveImageSrc(game.cover_url) || fallbackArt(game);
}

/** Transparent logo, when the game has one. */
export function gameLogoSrc(game: Game): string | null {
  if (game.logo_url) return resolveImageSrc(game.logo_url);
  if (game.source === "steam" && game.appid) return `${STEAM_CDN}/${game.appid}/logo.png`;
  return null;
}

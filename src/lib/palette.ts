import type { AccentPalette } from "../types";

/** Built-in palettes, plus any "#rrggbb" color picked by the user. */
export const PRESET_PALETTES = ["mono", "ocean", "sage", "amber"] as const;

const SERIES: Record<string, [string, string, string, string, string]> = {
  mono: ["#ffffff", "#d4d4d8", "#a1a1aa", "#71717a", "#52525b"],
  ocean: ["#56a3d9", "#9cd3f8", "#38bdf8", "#818cf8", "#22d3ee"],
  sage: ["#8fd1ad", "#c9e8d3", "#56a07b", "#ece2a8", "#a9dcc6"],
  amber: ["#f6c96c", "#fde68a", "#d69429", "#fb923c", "#f59e0b"],
};

const STEPS: Record<string, [string, string, string, string]> = {
  mono: ["rgba(255,255,255,0.16)", "rgba(255,255,255,0.34)", "rgba(255,255,255,0.62)", "rgba(255,255,255,0.92)"],
  ocean: ["#1d4e73", "#2b73a8", "#56a3d9", "#9cd3f8"],
  sage: ["#1f4b38", "#2f6b4f", "#56a07b", "#96dbb6"],
  amber: ["#664410", "#9c6818", "#d69429", "#f6c96c"],
};

export function isCustomColor(p: string): boolean {
  return /^#[0-9a-f]{6}$/i.test(p);
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Mixes `hex` toward white (t > 0) or black (t < 0). */
function shade(hex: string, t: number): string {
  const target = t > 0 ? 255 : 0;
  const k = Math.abs(t);
  const [r, g, b] = rgb(hex).map((c) => Math.round(c + (target - c) * k));
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** Five chart colors (bars, lines, donut). */
export function paletteSeries(p: AccentPalette): [string, string, string, string, string] {
  if (isCustomColor(p)) return [p, shade(p, 0.45), shade(p, -0.25), shade(p, 0.7), shade(p, -0.5)];
  return SERIES[p] ?? SERIES.mono;
}

/** Four heatmap levels, from faint to full. */
export function paletteSteps(p: AccentPalette): [string, string, string, string] {
  if (isCustomColor(p)) return [shade(p, -0.7), shade(p, -0.45), shade(p, -0.15), shade(p, 0.35)];
  return STEPS[p] ?? STEPS.mono;
}

/** Heatmap with its empty level first. */
export function paletteHeat(p: AccentPalette): [string, string, string, string, string] {
  return ["rgba(255,255,255,0.06)", ...paletteSteps(p)];
}

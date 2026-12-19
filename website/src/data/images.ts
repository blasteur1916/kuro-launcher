/** srcset for a 1360px screenshot that also ships -640 and -960 WebP variants. */
export function screenshotSrcSet(src: string): string {
  const base = src.replace(/\.webp$/, "");
  return `${base}-640.webp 640w, ${base}-960.webp 960w, ${src} 1360w`;
}

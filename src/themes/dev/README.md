# Dev themes

A dev theme is one folder here. Nothing else in the codebase needs to change:
the registry (`../registry.ts`) picks up every folder that has a `meta.ts` and
an `index.tsx`, and the folder name is the theme id.

```
src/themes/dev/<id>/
  meta.ts      name, author, description, options (loaded at startup, keep it tiny)
  index.tsx    the theme itself (lazy-loaded only when the theme is active)
  theme.css    optional, imported from index.tsx
  ...          components, fonts, sounds: anything you import from index.tsx
```

## meta.ts

```ts
import type { ThemeMeta } from "../../types";

export default {
  name: "My theme",
  author: "you",
  description: "one line",
  options: [{ id: "scanlines", label: "scanlines", default: true }],
} satisfies ThemeMeta;
```

Options are on/off switches stored in the app settings as `<id>.<option>`.
While a theme is active, every enabled option adds the class `<id>-<option>`
to `<html>`, so CSS can react to it without any code.

## index.tsx

Default-export a `DevTheme` (see `../types.ts`). Every field is optional:

| Field | What it does |
|---|---|
| `className` | Added to `<html>` while active. **Scope all your CSS under it**: a lazy chunk's CSS stays in the page after switching back. |
| `vars` | CSS custom properties set on `<html>` while active. |
| `setup()` | Side effects on activation; return a cleanup function. |
| `sounds` | `click` / `launch` / `error` handlers (an option with id `sound` turns them off). |
| `components.NavBar` | Replaces the top navigation. Call `onLogoTap` when the logo is clicked. |
| `components.Home` | Replaces the Start page. |
| `components.Library` | Replaces the library. |
| `components.LaunchOverlay` | Shown on top of everything; gets the current launch (`running` → `ok`/`error`). |
| `components.Overlay` | Always mounted (command bars, screen effects). Can navigate, select and play. |

Components only receive data and callbacks; they call the same actions as the
default UI, so launching, stopping, favourites etc. keep working. Anything you
don't replace (clips, settings, details) keeps its default component, restyled
by your CSS.

Keep the theme self-contained: import fonts and assets from your folder or an
npm package so they land in the theme's lazy chunk and cost nothing at startup.

## Trying it

Set `"dev_theme": "<id>"` in the app's settings file (`launcher_data.json` in
the app config folder) and restart, or pick it from the theme list.
**Ctrl+Shift+D** always switches back to the default look.

## Shipping a theme without rebuilding Kuro

The same `DevTheme` object can come from a community plugin through
`kuro.registerOverhaul()`; see [docs/plugins](../../../docs/plugins/README.md).

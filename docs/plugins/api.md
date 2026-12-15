# Plugin API reference (v1)

Everything a plugin gets is on the context passed to `activate(kuro)`. Types:
[kuro-plugin.d.ts](kuro-plugin.d.ts). Guide: [README.md](README.md).

Every `register*`, `on` and `addStyle` call returns a `Dispose` function that
undoes it. You rarely need it: all of them are undone automatically when the
plugin is turned off or reloaded.

## Module

```ts
export function activate(kuro: KuroPluginContext): void | Dispose | Promise<void | Dispose>;
// or: export default function (kuro) { … }
```

## Context

| Member | Type | Description |
|---|---|---|
| `apiVersion` | `number` | API version of the running Kuro (`1`). |
| `plugin` | `{ id, name, version, dir }` | Your manifest values; `dir` is the absolute folder path. |
| `React` | `typeof React` | Kuro's React 18. Use its hooks; never bundle your own React. |
| `h` | `React.createElement` | Shortcut for JSX-less code. |
| `registerTab(tab)` | `Dispose` | Adds a page to the navigation. [↓](#registertab) |
| `registerSettings(Component)` | `Dispose` | Adds a settings card under the plugin in Settings → Plugins. Gets no props. |
| `registerOverhaul(overhaul)` | `Dispose` | Adds a selectable look. [↓](#registeroverhaul) |
| `registerTopBarItem(item)` | `Dispose` | Adds a widget to the top bar on every page. [↓](#registertopbaritem) |
| `native` | object | Calls into the plugin's Rust crate. [↓](#native) |
| `on(event, handler)` | `Dispose` | Subscribes to a launcher event. [↓](#events) |
| `launcher` | object | Reads and drives the launcher. [↓](#launcher) |
| `storage` | object | Per-plugin persistent key/value store. [↓](#storage) |
| `addStyle(css)` | `Dispose` | Injects a `<style data-kuro-plugin="<id>">`. |
| `assetUrl(path)` | `string` | URL for a file inside the plugin folder (`"assets/bg.png"`). Throws on `..`. |
| `onDispose(fn)` | `void` | Runs `fn` when the plugin is unloaded. |
| `log(...args)` | `void` | `console.log` prefixed with `[plugin:<id>]`. |

Also set before your module is imported: `globalThis.KuroPlugins = { apiVersion, React, jsxRuntime }`,
for bundlers (see the JSX template).

## registerTab

```ts
registerTab({
  id: string;                                  // a-z 0-9 - _, unique in the plugin
  label: string;                               // nav label
  component: ComponentType<{ close(): void }>; // the page
  order?: number;                              // plugin tabs sort by it, default 100
}): Dispose
```

- Page id: `plugin:<plugin id>/<tab id>`.
- Plugin tabs sit between Clips and Settings in the navigation (and in an
  overhaul's `NavBar` through `pluginTabs`).
- Registering the same id again replaces the tab.
- If the open tab goes away (dispose, plugin turned off) the user lands on Start.
- The page is a full-screen section under the top bar with horizontal padding
  and its own scroll; render a title and content, no outer frame needed.

## registerTopBarItem

```ts
registerTopBarItem({
  id: string;                 // a-z 0-9 - _, unique in the plugin
  component: ComponentType;   // no props
  order?: number;             // plugin items sort by it, default 100
}): Dispose
```

Rendered in the floating top-right bar, left of search and the profile avatar,
on every page. Match its look: 44 px tall, black, fully rounded.

## native

Present on every plugin; works when the manifest has a `"native"` crate
(README, section 8).

| Member | Description |
|---|---|
| `call(method, params?)` | Sends `{ id, method, params }` to the process (started on first call) and resolves with its `result`; rejects with its `error`, if it isn't built, or after 30 s. |
| `on(event, handler)` | Handles `{ "event": name, "data": … }` lines the process writes. |

## registerOverhaul

```ts
registerOverhaul({
  id: string;                 // theme id becomes "<plugin id>--<id>"
  name: string;
  description?: string;
  options?: { id: string; label: string; default: boolean }[];
  theme: DevTheme;
}): Dispose
```

### `DevTheme`

| Field | Description |
|---|---|
| `className?: string` | Class on `<html>` while active. Scope all your CSS under it. |
| `vars?: Record<string, string>` | CSS custom properties on `<html>` while active. |
| `setup?(): void \| (() => void)` | Runs when the look is activated; return a cleanup. |
| `components?` | Replacement components, below. All optional. |

While active, each option that is on adds the class `<theme id>-<option id>`
to `<html>`. Option values are saved in Kuro's settings.

The saved look is restored at startup once the plugin has loaded (the default
look shows for that first moment). If the plugin is turned off or the overhaul
disposed, Kuro falls back to the default look. **Ctrl+Shift+D** always resets.

### Overhaul components

Each component is wrapped in an error boundary.

**`NavBar`** — `ThemeNavProps`

| Prop | Type | |
|---|---|---|
| `activeView` | `ViewMode` | Current page. |
| `onSelectView` | `(view) => void` | Navigate. |
| `onLogoTap` | `() => void` | Call when your logo is clicked (keeps Kuro's hidden logo gesture working). |
| `logoGlitch` | `boolean` | True for a moment after that gesture; animate if you like. |
| `pluginTabs` | `{ view, label }[]` | Plugin tabs to show between Clips and Settings. |

**`Home`** — replaces the Start page. `ThemeHomeProps`

| Prop | Type |
|---|---|
| `games`, `recentGames` | `Game[]` |
| `selectedGame` | `Game \| null` |
| `runningGameIds` | `Set<string>` |
| `launching` | `boolean` |
| `onSelect`, `onPlay`, `onStop`, `onToggleFavorite`, `onOpenDetails` | `(game) => void` |
| `onOpenLibrary` | `() => void` |

When `Home` is replaced, Kuro also drops its animated hero backdrop; draw your own.

**`Library`** — replaces the library page. `ThemeLibraryProps`

| Prop | Type |
|---|---|
| `games` | `Game[]` (installed) |
| `uninstalledGames` | `Game[]` (owned on Steam, not installed) |
| `runningGameIds` | `Set<string>` |
| `onSelect`, `onPlay`, `onStop`, `onToggleFavorite`, `onOpenDetails` | `(game) => void` |
| `onClose` | `() => void` |

**`LaunchOverlay`** — `{ launch: ThemeLaunch | null }`, mounted on top of
everything. `launch` is `{ game, status: "running" | "ok" | "error", message?, nonce }`;
`nonce` changes on every launch so you can replay an animation.

**`Overlay`** — always mounted while the look is active. `ThemeOverlayProps`:
`{ games, activeView, navigate(view), play(game), select(game) }`.

## Events

| Event | Payload | When |
|---|---|---|
| `game:started` | `{ game }` | A game's process appeared (from any launch source). |
| `game:exited` | `{ game }` | A game's process went away. |
| `game:selected` | `{ game \| null }` | The selected game on Start changed. |
| `view:changed` | `{ view, previous }` | The visible page changed. |
| `library:changed` | `{ games }` | The game list was reloaded. |

Running games are polled, so `game:started` / `game:exited` can lag a few
seconds behind the real process. A handler that throws is logged and skipped.

## launcher

| Member | Description |
|---|---|
| `getState()` | Current `LauncherState`. |
| `useState()` | React hook returning `LauncherState`; re-renders on change. |
| `play(game)` | Launches. `game` is a `Game` or a game id. Unknown ids are ignored. |
| `stop(game)` | Stops a running game. |
| `select(game)` | Selects it and switches to Start. |
| `openDetails(game)` | Opens the game details window. |
| `navigate(view)` | `"hero"`, `"library"`, `"captures"`, `"settings"` or `"plugin:<id>/<tab>"`. |
| `toast(message)` | Shows a notification. |
| `setCover(game, url)` | Sets the library cover: an `https://` URL or a local image path. `""` restores the original. Returns a promise. |
| `setHero(game, url)` | Same for the wide background art (Start page, details). |

### LauncherState

| Field | Type |
|---|---|
| `games` | `Game[]`, sorted as on Start |
| `runningGameIds` | `ReadonlySet<string>` |
| `selectedGame` | `Game \| null` |
| `activeView` | `ViewMode` |
| `language` | `"fr" \| "en" \| "es" \| "de" \| "pl"` |
| `customCovers` | `Record<string, string>`: game id → cover the user picked |
| `customHeroes` | `Record<string, string>`: game id → background the user picked |

### Game

| Field | Type | |
|---|---|---|
| `id` | `string` | Stable Kuro id. |
| `appid` | `string \| null` | Store id (Steam app id…). |
| `name` | `string` | |
| `source` | `string` | `"steam"`, `"epic"`, `"riot"`, `"gog"`, `"prism"`, `"custom"`… |
| `tag` | `string` | Short label, e.g. `"Prism · 1.20.1 · Fabric"`. |
| `playtime_minutes`, `playtime_2weeks_minutes` | `number` | |
| `last_played` | `number` | Unix seconds, `0` if never. |
| `size_on_disk` | `number` | Bytes. |
| `exe_path`, `install_dir` | `string \| null` | |
| `hero_url`, `logo_url`, `cover_url`, `icon_url` | `string` | Artwork; may be empty. Usable directly in `<img src>`. |
| `is_favorite` | `boolean` | |

## storage

| Member | Description |
|---|---|
| `get(key, fallback)` | Stored JSON value, or `fallback` if missing or unreadable. |
| `set(key, value)` | Stores `JSON.stringify(value)`. |
| `remove(key)` | Deletes the key. |

Keys are namespaced (`kuro.plugin.<id>.<key>`) in the webview's
`localStorage`. Not encrypted; not for secrets.

## Load order and lifecycle

1. At startup (and on **Reload** / toggling in Settings) Kuro lists the plugins
   folder and loads every enabled plugin whose manifest is valid, one at a time,
   in alphabetical order of name.
2. The plugin's `style` is injected, then its `main` module is imported and
   `activate` is awaited.
3. If `activate` throws, everything it had registered is undone and the error
   is shown in Settings.
4. On unload, disposers run in reverse registration order, the stylesheet is
   removed, and any open tab of the plugin is closed.

# Writing Kuro plugins

Community plugins are JavaScript modules that run inside Kuro's window. A
plugin can:

- **add pages** (tabs in the top navigation, next to Clips),
- **add settings** (shown under the plugin in Settings → Plugins),
- **react to the launcher** (game started / exited, page changed, library reloaded),
- **drive the launcher** (play, stop, select a game, open its details, navigate, toast),
- **overhaul the whole look**: restyle everything and replace the navigation,
  Start page, library, launch animation, or add an always-on overlay.

This page is the guide. The full reference is in [api.md](api.md), the
TypeScript types in [kuro-plugin.d.ts](kuro-plugin.d.ts), and four working
plugins in [examples/](examples).

| Example | Shows |
|---|---|
| [`starter`](examples/starter) | Everything in one commented file: tab, settings, events, stylesheet, an overhaul. Copy it to start. |
| [`hello-tab`](examples/hello-tab) | A tab, a settings field, storage, an event. Plain JS, no build step. |
| [`neon-overhaul`](examples/neon-overhaul) | An overhaul: stylesheet, CSS variables, an option, a replacement navigation bar. |
| [`jsx-template`](examples/jsx-template) | TypeScript + JSX project bundled with esbuild. Start here for anything bigger. |

---

## 1. Where plugins live

Each plugin is one folder inside Kuro's plugins folder:

| OS | Plugins folder |
|---|---|
| Windows | `%APPDATA%\com.personal.steamlauncher\plugins\` |
| macOS | `~/Library/Application Support/com.personal.steamlauncher/plugins/` |
| Linux | `~/.config/com.personal.steamlauncher/plugins/` |

The quickest way there: **Settings → Plugins → Community plugins → Folder**.

```
plugins/
  hello-tab/
    plugin.json     manifest (required)
    index.js        entry module (the "main" file)
    style.css       optional stylesheet ("style")
    assets/…        anything else you load with kuro.assetUrl()
```

Copy a folder in, press **Reload** in Settings → Plugins, then turn the plugin
on. Plugins are **off by default**; Kuro never loads code from anywhere else.

## 2. The manifest: `plugin.json`

```json
{
  "id": "hello-tab",
  "name": "Hello Tab",
  "version": "1.0.0",
  "author": "you",
  "description": "One line shown in Settings.",
  "kind": "extension",
  "main": "index.js",
  "style": "style.css",
  "api": 1,
  "homepage": "https://github.com/you/hello-tab"
}
```

| Field | Required | Notes |
|---|---|---|
| `id` | yes | **Must equal the folder name.** Lowercase `a-z`, `0-9`, `-`, `_`; starts with a letter or digit; max 64 chars. |
| `name` | yes | Display name. |
| `version` | no | Shown next to the name. |
| `author`, `description`, `homepage` | no | Shown in Settings. |
| `kind` | no | `"extension"` (default) or `"overhaul"`. Only a label in the UI; both kinds get the same API. |
| `main` | no | Entry module, relative to the folder. Default `index.js`. |
| `style` | no | Stylesheet injected while the plugin is on. |
| `api` | no | Plugin API version you were written against. Default: the current one (`1`). A plugin asking for a newer API than the running Kuro is listed with an error and not loaded. |

`main` and `style` must stay inside the plugin folder (no `..`, no absolute
paths) and be at most 4 MB each. Problems with the manifest show up in red
under the plugin in Settings.

## 3. The entry module

The entry file is an **ES module** that exports an `activate` function (named
or default). Kuro calls it once with the plugin context, usually called `kuro`:

```js
export function activate(kuro) {
  kuro.registerTab({ id: "hello", label: "Hello", component: Hello });

  // Optional: return a cleanup, run when the plugin is turned off or reloaded.
  return () => kuro.log("bye");
}
```

`activate` may be `async`. Everything you register through `kuro` (tabs,
settings, overhauls, event handlers, styles) is removed automatically when the
plugin is turned off or reloaded; return a cleanup or use `kuro.onDispose()`
only for things you set up yourself (timers, `fetch` loops, DOM listeners).

**One file.** The module is loaded from memory, so relative `import`s
(`./utils.js`) don't resolve. Ship a single file, or bundle (section 7).

## 4. Components and React

Kuro's UI is React 18. Plugins render with **Kuro's own React instance**, given
to you as `kuro.React`, with `kuro.h` as a shortcut for `React.createElement`:

```js
export function activate(kuro) {
  const { h, React } = kuro;

  function Counter() {
    const [n, setN] = React.useState(0);
    return h("button", { onClick: () => setN(n + 1) }, `Clicked ${n}×`);
  }
}
```

Never bundle your own copy of React: hooks break with two Reacts on one page.
The JSX setup in section 7 handles that for you.

**Styling.** Kuro ships Tailwind, so Tailwind classes that Kuro itself uses work
in plugin markup (`rounded-2xl bg-white/[0.05] p-5 text-sm text-white/50`, …).
Classes Kuro doesn't use aren't in its CSS; put those rules in your `style`
file or `kuro.addStyle()`. Prefix your own class names with your plugin id to
avoid clashes.

**Crashes stay contained.** Each plugin component is wrapped in an error
boundary: if it throws while rendering, a red box names your plugin instead of
the launcher going blank.

## 5. What a plugin can add

### Tabs

```js
kuro.registerTab({
  id: "most-played",        // unique inside your plugin
  label: "Top",             // keep it short: it sits in the nav pill
  order: 100,               // optional; sorts plugin tabs among themselves (lower first, default 100)
  component: MostPlayed,    // receives { close }
});
```

Plugin tabs sit between Clips and Settings. The tab's page id is `plugin:<plugin id>/<tab id>` (here
`plugin:hello-tab/most-played`); use it with `kuro.launcher.navigate()`. The
page is full-screen below the top bar, with the same padding as Clips. Call
`close()` to go back to Start.

### Settings

```js
kuro.registerSettings(function Settings() { /* … */ });
```

Rendered in a card under your plugin in Settings → Plugins while the plugin is
on. Persist values with `kuro.storage` (section 6).

### Overhauls

An overhaul is a whole new look, listed in Settings → Appearance and in the
theme picker. Turning the plugin on doesn't switch to it; the user picks it.
**Ctrl+Shift+D** always returns to the default look, so a broken overhaul can't
lock anyone out.

```js
kuro.registerOverhaul({
  id: "main",
  name: "Neon",
  description: "Neon colours, side navigation",
  options: [{ id: "glow", label: "Glowing titles", default: true }],
  theme: {
    className: "neon",                    // added to <html> while active
    vars: { "--neon": "#ff2bd6" },        // CSS custom properties on <html>
    setup() { /* side effects */ return () => { /* undo */ }; },
    components: {
      NavBar,          // top navigation
      Home,            // Start page
      Library,         // library page
      LaunchOverlay,   // shown while a game launches
      Overlay,         // always mounted: command bars, screen effects
    },
  },
});
```

Everything inside `theme` is optional: a CSS-only overhaul is just a
`className` plus a stylesheet. The theme id is `<plugin id>--<overhaul id>`
(`neon-overhaul--main`). Each enabled option adds the class
`<theme id>-<option id>` to `<html>` (`neon-overhaul--main-glow`), so options
can work with CSS only.

**Scope all overhaul CSS under your `className`.** Your plugin's stylesheet is
loaded whenever the plugin is on, even while the user has another look
selected.

The component props are listed in [api.md](api.md#overhaul-components). They're
the same data and callbacks the default UI uses, so launching, favourites etc.
keep working. A replacement `NavBar` gets `pluginTabs` so other plugins' tabs
still show up: render them.

Pages you don't replace (Clips, Settings, plugin tabs, game details) keep their
default components and are restyled by your CSS.

## 6. Talking to the launcher

```js
const { games, runningGameIds, selectedGame, activeView, language } = kuro.launcher.useState(); // hook
const now = kuro.launcher.getState();                                                          // outside React

kuro.launcher.play(game);          // a Game or a game id
kuro.launcher.stop(game);
kuro.launcher.select(game);        // select on the Start page
kuro.launcher.openDetails(game);
kuro.launcher.navigate("library"); // "hero" | "library" | "captures" | "settings" | "plugin:<id>/<tab>"
kuro.launcher.toast("Saved");

kuro.on("game:started", ({ game }) => {});
kuro.on("game:exited", ({ game }) => {});
kuro.on("game:selected", ({ game }) => {});
kuro.on("view:changed", ({ view, previous }) => {});
kuro.on("library:changed", ({ games }) => {});

kuro.storage.set("limit", 10);           // JSON values, namespaced per plugin
kuro.storage.get("limit", 10);           // with a fallback
kuro.storage.remove("limit");

kuro.addStyle(".hello-x { color: red }");          // returns a remover
const img = kuro.assetUrl("assets/logo.png");      // file inside your folder → URL
kuro.log("hello");                                 // console, prefixed with your id
```

Games come with play time, artwork URLs, favourite flag and more: see the
`Game` type in [api.md](api.md#game).

## 7. Using JSX and TypeScript

Copy [`examples/jsx-template`](examples/jsx-template), then:

```sh
npm install
npm run build      # or: npm run watch
```

It bundles `src/index.tsx` into `dist/index.js` (the manifest's `main`) with
esbuild, aliasing `react` and `react/jsx-runtime` to two tiny shims that hand
back Kuro's React (`globalThis.KuroPlugins.React` / `.jsxRuntime`). Write
normal React:

```tsx
import { useState } from "react";
import type { KuroPluginContext } from "kuro-plugin";

export function activate(kuro: KuroPluginContext) {
  kuro.registerTab({ id: "hello", label: "Hello", component: () => <p>Hi</p> });
}
```

Other npm packages are fine, they're bundled into your file, as long as they
don't bring their own React. Types come from [`kuro-plugin.d.ts`](kuro-plugin.d.ts).

Develop inside the plugins folder (or symlink your project folder there), run
`npm run watch`, and press **Reload** in Settings → Plugins after each build.

## 8. Native (Rust) code

A plugin can ship a Rust crate for anything the webview can't do: system APIs,
D-Bus, files, other processes. The crate is a normal Cargo project with any
dependencies you like; Kuro builds it on each user's machine and runs the binary
next to the launcher.

```
plugins/spotify-bar/
  plugin.json        "native": { "crate": "native" }
  index.js
  native/
    Cargo.toml       [package] name = "spotify-bar-native", [dependencies] mpris = "2.1"…
    src/main.rs
```

| Manifest field | Notes |
|---|---|
| `native.crate` | Crate folder inside the plugin (holds `Cargo.toml`). Default `"native"`. |
| `native.bin` | Binary name. Default: the package `name` from `Cargo.toml`. |

**Building.** Settings → Plugins → your plugin → **Build** runs
`cargo build --release` with the target dir inside the crate
(`native/target/release/<bin>`). Rust must be installed ([rustup.rs](https://rustup.rs)).
The output shows under the button. Add `native/target/` to your `.gitignore`;
ship the source, not the binary.

**Protocol.** Kuro starts the binary on the first `kuro.native.call()` (working
directory: the plugin folder; env `KURO_PLUGIN_ID`, `KURO_PLUGIN_DIR`,
`KURO_PLUGIN_API`) and talks one JSON object per line:

```
Kuro → plugin   {"id": 1, "method": "now_playing", "params": null}
plugin → Kuro   {"id": 1, "result": {...}}      or  {"id": 1, "error": "message"}
plugin → Kuro   {"event": "state", "data": {...}}   any time, for kuro.native.on("state", …)
```

- Read requests from stdin, write replies and events to stdout, flush after each line.
- Log to **stderr**: it goes to Kuro's log, prefixed with your plugin id.
- **Exit when stdin closes**: that's how Kuro stops you when the plugin is
  turned off or reloaded. You're killed when Kuro quits.
- A crash fails the pending calls; the next call starts the process again.

```rust
use serde_json::{json, Value};
use std::io::{BufRead, Write};

fn main() {
    for line in std::io::stdin().lock().lines().map_while(Result::ok) {
        let Ok(req) = serde_json::from_str::<Value>(&line) else { continue };
        let result = match req["method"].as_str() {
            Some("ping") => json!({ "id": req["id"], "result": "pong" }),
            _ => json!({ "id": req["id"], "error": "unknown method" }),
        };
        let mut out = std::io::stdout().lock();
        writeln!(out, "{result}").unwrap();
        out.flush().unwrap();
    }
}
```

```js
const pong = await kuro.native.call("ping");
```

The binary runs with your user's rights, outside any sandbox, like the rest of
the plugin.

## 9. Debugging

- Load errors (bad manifest, missing `activate`, an exception during
  `activate`) appear in red under the plugin in Settings → Plugins.
- Render errors show a red box in place of your component.
- `kuro.log()` and errors go to the web console. In a dev build of Kuro
  (`npm run tauri dev`), right-click → Inspect opens it; your code is listed as
  `kuro-plugin://<id>/main.js`.
- **Reload** re-reads every enabled plugin from disk, no restart needed.

## 10. Security

A plugin is not sandboxed: it runs in Kuro's window with the same rights as
Kuro, including its backend commands. That is why plugins are off by default
and Settings shows a warning. As an author: don't obfuscate your code, list
what network services you talk to in your README, and keep secrets out of
`kuro.storage` (it's plain `localStorage`).

## 11. Compatibility

The API version is `1`. Additions (new events, new context fields) keep the
version; a breaking change bumps it, and plugins with an older `api` keep
working for as long as possible. Rely only on what's documented here and in
[api.md](api.md): Kuro's internal markup and class names can change between
releases, so overhaul CSS that targets them may need touch-ups after updates.

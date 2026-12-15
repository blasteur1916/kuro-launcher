<div align="center">
  <img src="website/public/kuro-logo.png" alt="Kuro logo" width="96" />
  <h1>Kuro</h1>
  <p><strong>Every game you own in one clean launcher, with instant replay, auto-clips and a real-time performance boost.</strong></p>

  <p>
    <a href="https://github.com/blasteur1916/kuro-launcher/releases"><strong>Download</strong></a> ·
    <a href="https://kurolauncher.xyz/"><strong>Website</strong></a> ·
    <a href="https://discord.gg/mnvFkqQ7j"><strong>Discord</strong></a> ·
    <a href="https://ko-fi.com/kurolauncher"><strong>Support on Ko-fi</strong></a>
  </p>

  <img src="website/public/screenshots/kuro-hero.png" alt="Kuro home screen: the selected game in full art with a Play button and a row of recently played games" width="100%" />
</div>

---

## What is Kuro?

Kuro is a free desktop launcher for PC gamers. It finds the games you already have in Steam, Epic, Riot,
Battle.net and a dozen other stores, puts them in one library, and launches them in one click. While you
play, it keeps the last seconds of gameplay ready to clip, saves your best moments on its own, and gives the
game the CPU time your background apps were taking.

It is built with Tauri and Rust: a small native app, not an Electron wrapper.

---

## Screenshots

| Library | Clips |
| :---: | :---: |
| ![Library](website/public/screenshots/kuro-library.png) | ![Clips](website/public/screenshots/kuro-replay.png) |
| **Fullscreen mode** | **Boost** |
| ![Fullscreen mode](website/public/screenshots/kuro-bigscreen.png) | ![Boost](website/public/screenshots/kuro-boost.png) |
| **Friends and accounts** | **Activity and monthly recap** |
| ![Friends](website/public/screenshots/kuro-social.png) | ![Monthly recap](website/public/screenshots/kuro-wrapped.png) |

---

## Features

### One library for every store
- **Detected automatically:** Steam, Epic Games, Riot Games, Battle.net, Ubisoft Connect, EA App, GOG Galaxy,
  Rockstar Games Launcher, Xbox / Microsoft Store, Roblox, RecompLauncher and HoYoverse (Genshin Impact,
  Honkai: Star Rail, Zenless Zone Zero, Honkai Impact 3rd).
- **Games outside the stores:** at startup Kuro scans your drives for games installed on their own (itch.io,
  DRM-free, indies). It recognises them by their engine (Unity, Unreal, Godot, GameMaker, Ren'Py, RPG Maker),
  so apps never end up in your library. Add any `.exe` by hand too; Kuro fills in its art from the Steam store.
- **Collections** like Steam's: drag a game onto a collection to file it, or between collections to move it.
  Favourites, search, sorting by playtime or size, and a list view.
- **Your own cover art:** hover a cover and pick any image to replace it (one click restores the original).
- **Game pages:** description, screenshots, minimum and recommended system requirements, developer,
  release date, installed version and last update, always with a Play button.
- **ProtonDB rating on Linux:** each Steam game shows how well it runs through Proton.
- **Steam account switcher:** switch between the Steam accounts saved on the PC in one click. Steam restarts
  on the other account; Kuro never sees or stores a password.
- **New installs show up by themselves**, without restarting Kuro.

### Optional plugins (Settings → Plugins, all off by default)
| Category | Plugins |
| --- | --- |
| Minecraft | Prism Launcher, CurseForge, Modrinth App, OneClient, NoRisk Client, ATLauncher, GDLauncher, Lunar / Dawn / Feather / Badlion |
| Mods | Thunderstore Mod Manager and r2modman: each mod profile becomes a library entry that starts the game modded |
| Emulators | RetroArch (from its playlists), Dolphin (GameCube / Wii), PCSX2 (PlayStation 2) |

### Community plugins
Write your own in JavaScript: new pages in the navigation, settings, reactions to games starting and
exiting, or an **overhaul** that restyles Kuro and replaces its navigation, Start page and library.
Drop the plugin folder into the plugins folder and turn it on in Settings → Plugins. Guide, API reference
and examples: [docs/plugins](docs/plugins/README.md).

### Instant replay and auto-clips
- **Always recording, nearly free:** the replay buffer is captured and encoded on the GPU (NVENC, AMF or
  Quick Sync, in H.264, HEVC or AV1). Press **F9** to save the last 10 s to 10 min (your choice).
- **Auto-clips** for your own highlights:
  - **CS2 and Dota 2** through the games' official data feeds;
  - **League of Legends** through Riot's live game data;
  - **Valorant and Overwatch** by reading the kill feed (only your kills, never your deaths);
  - **Steam achievements.**
  Kills close together become one clip (Double, Triple, Quadra, ACE), and each clip ends just after the action.
- **End-of-match recap** with the number of clips saved.
- **Editor:** trim, bookmarks (**F10**), a waveform, screenshots (**F8**).
- **Sharing:** a temporary link (no account) or your **Streamable** account for permanent links,
  copy to the clipboard, or send to a Discord webhook.
- **In-game notification** when a clip is saved, without stealing focus from the game.

### Boost
- **What it does:** while a game runs, it gets high CPU priority and the right CPU cores, background apps
  move to Windows' efficiency mode (EcoQoS), the system timer goes to 0.5 ms and the power plan to high
  performance. Everything is restored when the game closes. Nothing is injected into games, so it is safe
  with anti-cheats.
- **What to expect:** on a clean PC, a few percent of average FPS at most; the clearer gain is fewer
  stutters (1% lows). It helps most on laptops and on PCs with many apps open.
- **Measure it yourself:** Settings → Performance → **Test my FPS** runs 30 s without boost and 30 s with it,
  measured by Intel PresentMon, and shows average FPS and 1% lows side by side.
- Presets (Balanced, Competitive, Extreme), per-game profiles and a GPU shader cache cleaner.
- Kuro itself drops to efficiency mode while you play.

### Stats and achievements
- Playtime across every store, a 52-week activity calendar, hourly habits, per-game charts and a **monthly
  recap**.
- **Achievement tracker** that reads what Steam stores on your PC: no public profile and no API key needed.

### Everything else
- **Fullscreen mode** for the couch, usable with a controller. The whole launcher works with Xbox,
  PlayStation, Switch Pro or generic pads.
- **Discord Rich Presence** with the game you are playing.
- **Five languages:** English, Français, Español, Deutsch, Polski.
- **Silent automatic updates.**

---

## Platform support

| | Windows 10 / 11 | Linux | macOS |
| --- | :---: | :---: | :---: |
| Library and launching | All stores above | Steam, Epic and GOG (Heroic / Legendary), Roblox (Sober), local games | Steam, Epic, Roblox, local games |
| Optional plugins | ✓ | Minecraft, emulators | Minecraft, emulators |
| Replay and clips | ✓ | ✓ on X11 / XWayland (`ffmpeg`) | Screenshots only |
| Auto-clips by screen reading | ✓ (Windows OCR) | with `tesseract` | with `tesseract` |
| Boost | ✓ | Performance power profile | — |
| Stats, achievements, Discord | ✓ | ✓ | ✓ |

---

## Install

Download the latest version for your system from the [Releases page](https://github.com/blasteur1916/kuro-launcher/releases).
Kuro then updates itself. Clips need **FFmpeg** on your `PATH`.

---

## Privacy

- Kuro runs on your PC. It has no account and no analytics.
- It never stores your Steam password. The account switcher uses Steam's own "Remember me".
- A Streamable password, if you add one, is encrypted with Windows' DPAPI and readable only by your Windows session.
- The FPS test downloads Intel PresentMon once from GitHub and checks its SHA-256 before using it.

---

## Build from source

### Requirements
- **Node.js** 18+ and the **Rust** toolchain (`rustup`)
- **Windows:** WebView2 and the MSVC build tools.
- **Linux:** `webkit2gtk-4.1`, `gtk3`, `librsvg` and `libayatana-appindicator`.
- **macOS:** Xcode command-line tools.

### Optional Linux tools (features turn off cleanly without them)
- **Recording:** `ffmpeg` for replay and clips (X11 / XWayland), `pactl` for audio.
- **Screenshots and clipboard:** `grim`, `spectacle` or `gnome-screenshot` for screenshots; `wl-copy` or `xclip` for the clipboard.
- **Auto-clips:** `tesseract` (OCR), and `xdotool` or `xprop` to find the game in front.
- **Boost:** `powerprofilesctl`.
- **Games:** Heroic Games Launcher for Epic and GOG, and `umu-run` or `wine` for Windows `.exe` games.

### Desktop app
```bash
npm install
npm run tauri dev      # development
npm run tauri build    # release build
```

### Releases and auto-update
Pushing a `v*` tag runs `.github/workflows/release.yml`. It builds Windows, macOS and Linux, signs the updater
artifacts and publishes `latest.json`, which installed copies check to update themselves.

It needs two repository secrets, both created with `npx tauri signer generate`:
- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`

The matching public key is `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`. Losing the private key
means installed copies can no longer update.

### Website
```bash
cd website
npm install
npm run dev
```

---

## Tech stack

- **App:** [Tauri v2](https://v2.tauri.app/) and **Rust** (Win32 and WinRT APIs, `sysinfo`, `reqwest`, local Discord IPC).
- **Interface:** **React 18**, **TypeScript**, **Tailwind CSS**, **Framer Motion**, **Lucide** icons.
- **Website:** Vite, React and Tailwind CSS on [Cloudflare Pages](https://kurolauncher.xyz/), mirrored on GitHub Pages.

---

## Community

- **Discord:** https://discord.gg/mnvFkqQ7j
- **Website:** https://kurolauncher.xyz/
- **Support the project:** https://ko-fi.com/kurolauncher. Kuro is free; donations pay for the time spent on it.

## License

Kuro is source-available under the [PolyForm Noncommercial License 1.0.0](LICENSE.md): you may use, study,
change and share it for any **noncommercial** purpose. Commercial use (selling it, bundling it in a paid
product, using it inside a business) needs a separate agreement with the author.

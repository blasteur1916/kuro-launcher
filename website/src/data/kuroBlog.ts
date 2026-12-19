export type BlogCategory = "all" | "launchers" | "performance" | "product";

export type ArticleId =
  | "all-games-one-launcher"
  | "valorant-auto-clip"
  | "more-fps-gaming-laptop"
  | "playnite-gog-galaxy-alternative"
  | "record-gameplay-without-fps-loss"
  | "tauri-rust"
  | "boost"
  | "replay"
  | "wrapped"
  | "social"
  | "steam"
  | "riot"
  | "battlenet-epic"
  | "multi-store"
  | "auto-clips"
  | "zero-copy-replay"
  | "rockstar-recomp"
  | "linux-macos"
  | "silent-updates";

export interface BlogArticle {
  id: ArticleId;
  category: Exclude<BlogCategory, "all">;
  categoryLabel: string;
  title: string;
  date: string;
  dateIso: string;
  readTime: string;
  summary: string;
  searchKeywords: string;
  mediaType: "screenshot" | "emblem";
  screenshotSrc?: string;
  platform?: "steam" | "riot" | "battlenet" | "xbox" | "rust";
  markdown: string;
}

export const BLOG_FILTERS: { id: BlogCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "launchers", label: "Launchers" },
  { id: "performance", label: "Performance" },
  { id: "product", label: "Product & Social" },
];

export const BLOG_ARTICLES: BlogArticle[] = [
  {
    id: "all-games-one-launcher",
    category: "launchers",
    categoryLabel: "Guide · All launchers",
    title: "All-in-one game launcher: every PC game in one library (free)",
    date: "Dec 13, 2026",
    dateIso: "2026-12-13",
    readTime: "5 min read",
    summary:
      "Steam, Epic, Xbox Game Pass, Battle.net, Riot, Ubisoft, EA, GOG and your own .exe games in one free library on Windows, macOS and Linux. Setup takes 2 minutes.",
    searchKeywords:
      "all games in one launcher all in one game launcher combine steam epic xbox game pass library unified game library pc one launcher for all games",
    mediaType: "screenshot",
    screenshotSrc: `${import.meta.env.BASE_URL}screenshots/kuro-library.webp`,
    markdown: `## Why one launcher for everything?

Most PC players end up with five or six launchers: Steam for most games, Epic for the free weekly games, the Xbox app for Game Pass, Battle.net for Blizzard, the Riot Client for VALORANT and League. Each one has its own library, its own playtime counter and its own background process.

An all-in-one launcher doesn't replace those stores: they still handle purchases, downloads and updates. It reads what each store has installed and gives you **one library, one search bar and one playtime history** for all of it.

## Step 1: install Kuro

Download the latest release for Windows, macOS or Linux from the [download page on GitHub](https://github.com/Kurolauncher/kuro-launcher/releases/latest). Kuro is free and updates itself silently afterwards.

## Step 2: let it scan your stores

There is nothing to connect and no account to create. On first launch Kuro reads each store's local install data and builds your library:

| Store | What Kuro finds |
| --- | --- |
| **Steam** | Every SteamLibrary folder on every drive, with playtime and achievements |
| **Epic Games** | Installed games from the Epic launcher (Heroic or Legendary on Linux) |
| **Xbox / Microsoft Store** | Installed PC Game Pass and Microsoft Store games |
| **Battle.net** | Overwatch 2, Call of Duty, Diablo IV, WoW, Hearthstone… |
| **Riot Games** | VALORANT, League of Legends, TFT, LoR, 2XKO |
| **Ubisoft Connect, EA App, GOG** | Installed games from each launcher |
| **Rockstar, RecompLauncher, Prism Launcher** | GTA V, Red Dead Redemption 2, PC recomps, Minecraft instances |

Store-specific details are in the guides for [Steam](/blog/steam/), [Riot Games](/blog/riot/), [Battle.net & Epic](/blog/battlenet-epic/) and [Ubisoft, EA, GOG & Xbox](/blog/multi-store/).

## Step 3: add games that aren't in any store

Emulators, DRM-free games, mods and indie builds can be added by hand: open **Settings → Local games**, choose **Add an executable (.exe)** and pick the file. Kuro looks the game up on the Steam store by name to fetch its artwork, and you can set your own cover and backdrop.

## Step 4: organize the library

- **Favorites** pin the games you play every day to the home screen.
- **Collections** group games your way (by genre, by friend group, "backlog"…) with drag and drop.
- **Custom covers** replace any artwork you don't like.

## Step 5: play from Kuro

Launching a game from Kuro starts it through its own store, so cloud saves, DRM and overlays keep working. On top of that you get things the stores don't do together:

- **One playtime history** across every launcher, with a [heatmap and a monthly Wrapped](/blog/wrapped/).
- **[Kuro Boost](/blog/boost/)**, which prepares your PC for the game and restores it when you quit.
- **[Automatic clips](/blog/auto-clips/)** of your best moments in VALORANT, CS2, Dota 2 and League of Legends.

> Kuro uses about 45 MB of RAM at idle ([here's why](/blog/tauri-rust/)), so keeping it open next to your other launchers costs almost nothing.`,
  },
  {
    id: "valorant-auto-clip",
    category: "product",
    categoryLabel: "Guide · VALORANT",
    title: "How to auto clip your VALORANT kills (no hotkey needed)",
    date: "Dec 13, 2026",
    dateIso: "2026-12-13",
    readTime: "4 min read",
    summary:
      "Set up automatic VALORANT clips in Kuro: every multi-kill, ACE and clutch saved on its own from the kill feed, with no hotkey to press mid-fight.",
    searchKeywords:
      "valorant auto clip how to clip valorant automatically valorant clips without hotkey valorant highlights recorder ace clip valorant medal alternative",
    mediaType: "emblem",
    platform: "riot",
    markdown: `## The problem with clip hotkeys

The best moments in VALORANT are the ones where your hands are busiest. By the time the round is over and you remember to hit your clip key, the 4K is already out of the replay buffer, or you saved 30 seconds of walking back to spawn.

Kuro solves that by watching the game for you and saving clips on its own.

## How Kuro detects your kills

VALORANT doesn't offer a game-event API to third-party apps, so Kuro reads the **kill feed** in the top-right corner of the screen:

1. Kuro gets your Riot ID from the Riot Client running on your PC.
2. It analyzes **already recorded** replay segments, not the live game: nothing is injected into VALORANT and there is no effect on your FPS.
3. Each kill feed row is read with the Windows OCR engine. Your name on the left is a kill, your name on the right is a death (ignored).
4. Kills that follow each other are chained into one clip named **Double Kill**, **Triple Kill**, **Quadra Kill** or **ACE**. The ACE, CLUTCH and FLAWLESS banners are detected too.

The full technical breakdown is in [Medal-style auto-clips](/blog/auto-clips/).

## Setup in 4 steps

1. **Open Settings → Captures** in Kuro.
2. **Turn on the instant replay.** The defaults are fine for most PCs: a 30-second buffer at 60 FPS in H.264.
3. Under **Smart Auto-Capture (Medal style)**, enable **Universal Auto-Clip (Windows native OCR)**.
4. **Launch VALORANT from Kuro** (or just start it: Kuro detects the Riot Client) and play.

Clips only happen **during a match**: menus, agent select and your desktop when you alt-tab are skipped.

## Tips for better clips

- **Keep the kill feed visible.** Don't cover the top-right corner with overlays or other apps.
- **Leave the cooldown on.** "Cooldown between 2 Auto-Clips" stops near-duplicate clips of the same play.
- **Your manual hotkey still works.** Press **F9** to save the last 30 seconds whenever you want, or **F10** to bookmark a moment.
- **Check the end-of-match recap.** Kuro lists every clip from the game so you can keep the good ones and delete the rest.

## Other games

The same engine clips **Counter-Strike 2** and **Dota 2** through official Game State Integration (one click on "Install CS2 config" or "Install Dota 2 config"), and **League of Legends** through Riot's Live Client API: multikills, First Blood, Baron and Dragon. See [GPU instant replay](/blog/replay/) for the recording side.`,
  },
  {
    id: "more-fps-gaming-laptop",
    category: "performance",
    categoryLabel: "Guide · Performance",
    title: "How to get more FPS on a gaming laptop (Windows 11)",
    date: "Dec 13, 2026",
    dateIso: "2026-12-13",
    readTime: "6 min read",
    summary:
      "The settings that actually raise FPS on a Windows 11 gaming laptop: dedicated GPU, power mode, MUX switch, background apps, drivers and heat, and how Kuro Boost automates them.",
    searchKeywords:
      "more fps gaming laptop increase fps windows 11 laptop low fps fix dedicated gpu not used power mode best performance mux switch boost fps laptop",
    mediaType: "emblem",
    markdown: `## Start with the free FPS

Gaming laptops lose performance in predictable places. Before buying anything, check these in order: they cost nothing and the first three often matter the most.

## 1. Plug it in

On battery, Windows and the GPU driver cut power hard. Many laptops run their GPU at a fraction of its wattage unplugged. Always play on the charger when performance matters.

## 2. Make sure the game uses the dedicated GPU

Laptops have two GPUs: the integrated one (power-saving) and the dedicated NVIDIA or AMD one. If a game runs on the integrated GPU, you lose most of your FPS.

- Open **Settings → System → Display → Graphics**.
- Add the game's .exe and set it to **High performance**.

Windows only reads this preference **when the program starts**, so set it before launching the game.

## 3. Set the power mode to Best performance

In **Settings → System → Power & battery**, set **Power mode** to **Best performance** while you play. Some laptops also ship a vendor tool (Armoury Crate, Lenovo Vantage, Omen Gaming Hub, Alienware Command Center…) with its own "Turbo" or "Performance" profile: use it, it often raises the power limits further than Windows does.

## 4. Use the MUX switch if you have one

Many recent gaming laptops have a **MUX switch** (sometimes called "dGPU only", "Ultimate" or Advanced Optimus). It connects the dedicated GPU straight to the screen instead of passing frames through the integrated GPU, which usually adds FPS. It's in the vendor tool or the BIOS and needs a reboot.

## 5. Quiet the background apps

Browsers with many tabs, launchers idling in the tray, cloud sync (OneDrive, Google Drive), RGB software and updaters all take CPU time and memory. Close what you don't need, or at least don't let them run at full priority while you play.

## 6. Turn on Game Mode and check HAGS

- **Game Mode** (Settings → Gaming → Game Mode): keep it on.
- **Hardware-accelerated GPU scheduling (HAGS)** (Settings → System → Display → Graphics → Default graphics settings): on for recent NVIDIA and AMD GPUs, and required for DLSS Frame Generation.

## 7. Update the GPU driver

Get the latest driver straight from NVIDIA or AMD. New drivers regularly add performance fixes for recent games.

## 8. Watch the heat

A laptop that runs too hot lowers its clocks (thermal throttling). Keep the vents clear, play on a hard surface, use a cooling pad if needed and clean the fans now and then.

## Let Kuro Boost do it every time

Doing all this before each session is tedious, so [Kuro Boost](/blog/boost/) automates the parts a launcher can safely handle:

| Step | Manual | Kuro Boost |
| --- | --- | --- |
| Dedicated GPU | Set per game in Windows settings | Set for every game in your library **before** launch |
| Power | Switch the power mode by hand | High / Ultimate Performance plan, or Best performance mode on laptops that only allow Balanced |
| Background apps | Close them yourself | Lowered priority and efficiency mode for known background apps |
| The game itself | — | Kept out of Windows efficiency mode and timer coalescing |
| Afterwards | Switch everything back | Restored automatically when you quit |

Kuro Boost never touches audio, anti-cheat, overlays or voice chat, and only acts while a game is running. Under **Settings → Performance**, it also shows your power plan, Game Mode, HAGS and DirectFlip status and can clear DirectX shader caches.

> Recording your games too? Read [how to record gameplay without losing FPS](/blog/record-gameplay-without-fps-loss/).`,
  },
  {
    id: "playnite-gog-galaxy-alternative",
    category: "launchers",
    categoryLabel: "Guide · Alternatives",
    title: "Kuro vs Playnite vs GOG Galaxy: a free launcher alternative",
    date: "Dec 13, 2026",
    dateIso: "2026-12-13",
    readTime: "4 min read",
    summary:
      "Looking for a Playnite or GOG Galaxy 2.0 alternative? How Kuro compares as an all-in-one game launcher, with Linux support, auto-clips and GPU replay built in.",
    searchKeywords:
      "playnite alternative gog galaxy alternative gog galaxy 2.0 alternative best game launcher all in one launcher comparison playnite vs gog galaxy linux",
    mediaType: "emblem",
    markdown: `## Three ways to get one library

**Playnite**, **GOG Galaxy 2.0** and **Kuro** all answer the same question: how do I see every PC game I own in one place? They take different routes.

- **Playnite** is a free, open-source library manager for Windows, built around a large ecosystem of community extensions and themes.
- **GOG Galaxy 2.0** is GOG's own client for Windows and macOS. It combines your GOG library with other platforms through integrations.
- **Kuro** is a free launcher for Windows, macOS and Linux that detects each store's installed games on its own and adds capture and performance tools on top.

## Side by side

| | Kuro | Playnite | GOG Galaxy 2.0 |
| --- | --- | --- | --- |
| Price | Free | Free, open source | Free |
| Windows | Yes | Yes | Yes |
| macOS | Yes | No | Yes |
| Linux | Yes (AppImage, deb, rpm) | No | No |
| Multi-store library | Built in | Through extensions | Through integrations |
| Built-in instant replay & auto-clips | Yes | No | No |
| FPS boost while playing | Yes (Kuro Boost) | No | No |
| Playtime stats | Yes, with heatmap & monthly Wrapped | Yes | Yes |

## When Kuro is the better fit

- **You play on Linux or switch between systems.** Kuro runs on all three and finds Steam (Proton included), Heroic, Legendary and Prism Launcher games on Linux. See [Kuro on Windows, macOS and Linux](/blog/linux-macos/).
- **You want clips without another app.** Kuro records with your GPU's hardware encoder and saves your best moments automatically. See [auto-clips](/blog/auto-clips/) and [zero-copy GPU replay](/blog/zero-copy-replay/).
- **You care about performance.** Kuro stays around 45 MB of RAM ([why](/blog/tauri-rust/)) and [Kuro Boost](/blog/boost/) prepares your PC for each game.
- **You don't want to set anything up.** Store detection works out of the box, with no plugin to install per store.

## When another launcher may suit you

If you rely on a specific Playnite extension or theme, or you mainly buy on GOG and like Galaxy's achievements and friends integration, those tools remain good choices. Nothing stops you from trying Kuro alongside them: it doesn't change anything in your stores.

> Ready to try it? Follow [how to put all your PC games in one launcher](/blog/all-games-one-launcher/).`,
  },
  {
    id: "record-gameplay-without-fps-loss",
    category: "performance",
    categoryLabel: "Guide · Recording",
    title: "How to record gameplay without losing FPS",
    date: "Dec 13, 2026",
    dateIso: "2026-12-13",
    readTime: "5 min read",
    summary:
      "Why recording can cost FPS and how to avoid it: hardware encoders (NVENC, AMF, Quick Sync), instant replay instead of full recording, the right codec, resolution and bitrate.",
    searchKeywords:
      "record gameplay without losing fps record games no fps drop nvenc vs x264 best recording settings low end pc instant replay shadowplay alternative clip software low cpu",
    mediaType: "emblem",
    markdown: `## Where the FPS goes

Recording a game costs performance in three places:

1. **Capturing** each frame from the screen.
2. **Encoding** those frames into a video.
3. **Moving** frames between the graphics card and system memory.

Each step can steal time from the game. The goal is to keep all three off the CPU and as close to the GPU as possible.

## 1. Use the hardware encoder

Every modern GPU has a dedicated video encoder that works next to the 3D cores, not instead of them:

| GPU | Encoder |
| --- | --- |
| NVIDIA GeForce | NVENC |
| AMD Radeon | AMF |
| Intel (integrated or Arc) | Quick Sync |

Encoding on the CPU (x264) can look slightly better at the same bitrate, but it competes with the game for CPU time. For gaming, **always pick the hardware encoder**.

## 2. Use instant replay instead of recording everything

Full-session recording writes huge files and keeps the disk busy. An **instant replay buffer** keeps only the last few seconds in a rolling buffer and writes a file when something happens. You get the moments you care about at a fraction of the cost.

## 3. Pick sensible settings

- **Frame rate:** 60 FPS is smooth and widely supported. Going higher doubles the work for little benefit when sharing.
- **Resolution:** recording at native resolution avoids a scaling pass; drop to 1080p if files are too big.
- **Codec:** **H.264** plays everywhere (Discord, browsers, phones). **HEVC** and **AV1** give smaller files at the same quality on GPUs that support them.
- **Disk:** save clips to an SSD, not a near-full drive.

## 4. Avoid copying frames to the CPU

Many recorders capture a frame on the GPU, copy it to system memory, then send it back to the GPU encoder. That round trip costs CPU time and memory bandwidth on every frame.

Kuro's instant replay is **zero-copy**: frames stay on the graphics card from capture to NVENC or AMF encoding. On an RTX 4070 laptop that meant about **5x less CPU** than the previous pipeline. The details are in [Zero-copy GPU replay](/blog/zero-copy-replay/).

## How to set it up in Kuro

1. Open **Settings → Captures** and turn on the instant replay.
2. Keep the defaults to start: **30-second buffer, 60 FPS, H.264, native resolution**. Kuro picks your GPU's hardware encoder.
3. Press **F9** to save the last 30 seconds, **F8** for a screenshot, **F10** to bookmark a moment.
4. Optional: turn on [auto-clips](/blog/auto-clips/) so kills and highlights are saved without pressing anything.

> If you also want more FPS while you play, see [how to get more FPS on a gaming laptop](/blog/more-fps-gaming-laptop/).`,
  },
  {
    id: "auto-clips",
    category: "product",
    categoryLabel: "Capture · Auto-Clips",
    title: "Medal-style auto-clips: VALORANT kill feed, CS2, Dota 2 & LoL",
    date: "Dec 10, 2026",
    dateIso: "2026-12-10",
    readTime: "4 min read",
    summary:
      "How Kuro clips your multi-kills automatically: it reads the VALORANT kill feed, chains kills into Double, Triple and Quadra clips, and shows a recap at the end of each match.",
    searchKeywords: "auto clip valorant kill feed medal alternative cs2 gsi dota 2 lol multikill double kill ace clutch end of match recap",
    mediaType: "emblem",
    markdown: `## One clip per action, named after the best moment

Kuro keeps the last seconds of gameplay in a GPU replay buffer. When something happens, it doesn't save a clip right away: it opens a short window. If a second kill lands in that window, the window is extended and the clip gets a better name: **Double Kill**, then **Triple Kill**, then **Quadra Kill** or **ACE**.

You get a single clip covering the whole sequence, saved a few seconds after the last kill so the aftermath is in it too. A lone kill doesn't make a clip on its own: it's kept in case a second one follows.

## VALORANT: reading the kill feed

VALORANT has no game-event API for third-party apps, and a double kill shows no text on screen. So Kuro reads the **kill feed** in the top-right corner:

1. Your Riot name comes from the Riot Client running on your PC (its local API).
2. Each finished replay segment is decoded on its keyframes only, which keeps it light.
3. The white names are isolated from the red and teal plates and read with the Windows OCR engine.
4. In each feed row, the killer is on the left and the victim on the right: your name on the left is **your kill**, on the right it's **your death** and is ignored.

Kuro only does this **during a match**: menus, agent select and your desktop when you alt-tab are skipped.

| Game | How kills are detected |
| --- | --- |
| **VALORANT** | Kill feed reading + ACE, CLUTCH and FLAWLESS banners |
| **Counter-Strike 2** | Game State Integration (round kills) |
| **Dota 2** | Game State Integration (kills, streaks) |
| **League of Legends** | Live Client Data API (multikills, First Blood, Baron, Dragon) |
| **Other games** | On-screen banners (Play of the Game, Victory Royale, boss kills…) |

## End-of-match recap

When a VALORANT match ends, Kuro shows how many clips were saved, how many were automatic, and how many of your kills it detected, both in game and in the launcher. For other games, the recap appears when you close the game.

> If a moment was missed, \`captures/.buffer/.ocr/ocr.log\` lists what was read on each segment, so it can be checked instead of guessed.`,
  },
  {
    id: "zero-copy-replay",
    category: "performance",
    categoryLabel: "Capture · GPU",
    title: "Zero-copy GPU replay: 5x less CPU while you record",
    date: "Dec 10, 2026",
    dateIso: "2026-12-10",
    readTime: "3 min read",
    summary:
      "Kuro's instant replay now keeps every frame on the graphics card, from screen capture to NVENC or AMF encoding. Measured on an RTX 4070 laptop: about 5x less CPU.",
    searchKeywords: "zero copy capture ddagrab nvenc amf quick sync instant replay low cpu desktop duplication shadowplay alternative",
    mediaType: "emblem",
    markdown: `## The problem: a round trip through the CPU

Capturing the screen with the Desktop Duplication API gives you frames that already live on the GPU. Many recorders then copy each frame back to system memory, convert its colors on the CPU, and send it to the GPU encoder again, 60 times per second.

## What Kuro does now

The captured frame goes **straight to the hardware encoder**: NVIDIA NVENC and AMD AMF take Direct3D 11 textures directly, Intel Quick Sync maps them without a copy. The older paths are still there as fallbacks, tried in order, and Kuro remembers which one worked last time.

| Path | CPU time for 8 s of 1080p60 capture* |
| --- | --- |
| Capture → CPU copy → color conversion → NVENC | 10.7 s |
| **Capture → NVENC (zero-copy)** | **2.0 s** |

*Measured with ffmpeg on an RTX 4070 laptop GPU.

## Smaller fixes that matter

- **The last seconds are kept.** The segment being written when you press the hotkey used to be dropped, so clips missed up to 3 seconds of the action. It's now included and cut cleanly before its unfinished end.
- **One recorder only.** Two parts of the launcher could start the replay at once and record into the same folder. Starts are now serialized.
- **No orphan recorder.** On Windows, the capture process is tied to Kuro: if Kuro crashes or is killed, the recorder stops with it.
- **Game audio stays in.** Started on a silent desktop, the replay used to fall back to video only for the whole session. It now restarts with sound once a game is running.`,
  },
  {
    id: "rockstar-recomp",
    category: "launchers",
    categoryLabel: "Launchers · New",
    title: "Rockstar Games Launcher & RecompLauncher support",
    date: "Dec 10, 2026",
    dateIso: "2026-12-10",
    readTime: "2 min read",
    summary:
      "GTA V, Red Dead Redemption 2 and other Rockstar titles now appear in Kuro with their artwork, and so do PC recomps installed with RecompLauncher.",
    searchKeywords: "rockstar games launcher gta v red dead redemption 2 recomplauncher recomp zelda 64 recompiled majora's mask n64 pc port launcher",
    mediaType: "emblem",
    markdown: `## Rockstar Games Launcher

Kuro reads the games registered by the Rockstar Games Launcher on Windows and starts them through it, so sign-in and updates keep working.

- The real game program is picked, not the BattlEye loader or the language selector.
- Copies bought on Steam or Epic stay under those stores and aren't listed twice.
- Covers, backgrounds and the game page (description, screenshots) come from the game's Steam store page.

## RecompLauncher

[RecompLauncher](https://github.com/elripalda/RecompLauncher) installs PC recomps: native PC versions of console games, built from your own copy of the game. Kuro reads its library and lists every installed recomp:

- On **Windows, macOS and Linux**, including the Flatpak and portable installs.
- Games start through RecompLauncher (\`--play\`), so its play time, save backups and quick menu keep working. Without the launcher, Kuro runs the game's program directly.
- Your custom covers from RecompLauncher are reused, and the original game's name is shown when it's known.`,
  },
  {
    id: "linux-macos",
    category: "launchers",
    categoryLabel: "Platforms",
    title: "Kuro on Windows, macOS and Linux",
    date: "Dec 10, 2026",
    dateIso: "2026-12-10",
    readTime: "3 min read",
    summary:
      "Kuro ships for Windows, macOS and Linux (AppImage, deb, rpm). Here is what works on each system, from Heroic and Prism Launcher to Epic on macOS.",
    searchKeywords: "linux game launcher appimage deb rpm heroic legendary proton wine macos epic games prism launcher minecraft cross platform",
    mediaType: "emblem",
    markdown: `## One launcher, three systems

Every release is built and tested on Windows, macOS and Linux by the project's CI.

| | Windows | macOS | Linux |
| --- | --- | --- | --- |
| Steam | Yes | Yes | Yes (Proton games included) |
| Epic Games | Yes | Yes | Through Heroic / Legendary |
| GOG | Yes | — | Through Heroic |
| Riot, Battle.net, Ubisoft, EA, Xbox, Rockstar | Yes | — | — |
| RecompLauncher | Yes | Yes | Yes (incl. Flatpak) |
| Prism Launcher (Minecraft) | Yes | Yes | Yes (incl. Flatpak & AppImage) |
| Instant replay & auto-clips | Yes | — | X11 / XWayland |

## What changed recently

- **macOS**: Epic games are also found through the launcher's install list, and Prism Launcher instances are detected and started directly.
- **Linux**: the game boost only acts during a detected game session and never empties the page cache, which would make the game reload its files from disk.
- **Updates**: the AppImage updates itself silently; \`.deb\` and \`.rpm\` installs are offered the matching package.`,
  },
  {
    id: "silent-updates",
    category: "product",
    categoryLabel: "Product · Updates",
    title: "Silent, signed auto-updates (and safer saves)",
    date: "Dec 10, 2026",
    dateIso: "2026-12-10",
    readTime: "2 min read",
    summary:
      "Kuro now downloads, verifies and installs new versions in the background with no installer window, never during a game, and can no longer lose your stats in a crash.",
    searchKeywords: "auto update silent tauri updater signed release no installer window windows macos linux appimage atomic save",
    mediaType: "emblem",
    markdown: `## Updates you don't have to think about

With **Settings → Automatic updates** on (the default), Kuro checks for a new version at startup and every few hours:

1. The update is downloaded in the background.
2. Its signature is checked against the key built into Kuro, so a tampered file is refused.
3. It installs with **no installer window** and Kuro restarts on its own.

Kuro never restarts under a running game: the update waits until you're done. You can also check by hand from the same settings card.

## Your stats are safer too

Kuro stores your playtime, favorites and settings in a single file. It used to be written in place: a crash or power cut during a save could corrupt it, and the launcher would then start from zero. Saves are now written to a temporary file and swapped in atomically, and a file that can't be read is set aside instead of being overwritten.`,
  },
  {
    id: "tauri-rust",
    category: "product",
    categoryLabel: "Architecture · Rust",
    title: "Tauri v2 + Rust: why Kuro uses ~45 MB of RAM",
    date: "Dec 6, 2026",
    dateIso: "2026-12-06",
    readTime: "3 min read",
    summary:
      "How Kuro's Tauri v2 (Rust + WebView2) architecture replaces heavy Electron processes with a native, ultra-fast Windows desktop app.",
    searchKeywords: "tauri v2 rust react typescript tailwind framer motion memory ram electron",
    mediaType: "emblem",
    platform: "rust",
    markdown: `## A launcher built to get out of the way the moment your game starts

Most modern PC launchers bundle an entire Chromium browser and Node.js runtime via Electron. That means hundreds of megabytes of RAM consumed continuously before you even launch a single game.

**Kuro** takes the opposite approach with **Tauri v2**:

- The system backend (launcher scanning, process tracking, Kuro Boost, GPU recording, Discord IPC) is compiled natively in **Rust**.
- The UI (React, TypeScript, Tailwind CSS, Framer Motion) runs inside Windows' built-in **WebView2** engine instead of shipping another browser.

## Architecture comparison

| Component | Kuro (Tauri v2) | Typical Electron Launchers |
| --- | --- | --- |
| System core | Native Rust binary | Node.js runtime + JS IPC |
| Rendering engine | Windows WebView2 | Bundled full Chromium |
| Idle memory footprint | ~45 MB RAM | ~480 MB RAM |
| Windows shell | Custom frameless window | Heavy standard frame |

## Obsidian & frosted-glass design

Kuro's visual identity pairs pure black (\`#000000\`) and obsidian tones with borderless floating pills and \`backdrop-blur\` surfaces that let fullscreen HD game artwork breathe in the background.

\`\`\`json
{
  "palettes": ["mono", "ocean", "sage", "amber"],
  "scrolling": "Inertial smooth scroll",
  "startup": "Animated loading screen + custom frameless window"
}
\`\`\`

> Switch accent palettes anytime under **Settings > Appearance** or tune frosted-glass intensity and hero vignette depth.`,
  },
  {
    id: "boost",
    category: "performance",
    categoryLabel: "Performance · Kuro Boost",
    title: "Kuro Boost: what really adds FPS on a gaming PC",
    date: "Dec 10, 2026",
    dateIso: "2026-12-10",
    readTime: "3 min read",
    summary:
      "Kuro Boost sets the dedicated GPU before launch, lifts power limits, holds background apps back and never throttles the game, then restores everything when you quit.",
    searchKeywords: "kuro boost fps gaming laptop dedicated gpu optimus power mode best performance ecoqos background apps anti-cheat priority",
    mediaType: "screenshot",
    screenshotSrc: `${import.meta.env.BASE_URL}screenshots/kuro-boost.webp`,
    markdown: `## What actually adds FPS

A launcher can't invent frames. What it can do is remove what holds your game back. On a gaming laptop or desktop, that comes down to a few things, and Kuro Boost now focuses on them:

1. **The dedicated GPU, set before the game starts.** Windows only reads the "high performance GPU" preference when a program launches, so Kuro assigns it to every game in your library ahead of time instead of mid-session.
2. **Power limits.** For the duration of the game, Kuro switches to the High or Ultimate Performance plan. Many laptops only allow the Balanced plan: there, Kuro moves the Windows power mode to **Best performance** instead.
3. **Background apps held back.** Browsers, launchers idling in the tray, Spotify, OneDrive and RGB tools get a lower priority and Windows' efficiency mode while you play. Any app you switch back to gets its full speed again right away.
4. **The game is never throttled.** Kuro opts the game out of Windows' efficiency mode and timer coalescing, so it keeps its pace even on a second monitor.

## What it no longer does

- **No more emptying every process's memory.** Flushing the game's own memory causes stutters when it reads that memory back. Kuro only reclaims memory from known background apps, once at launch and then only when RAM is really short.
- **Nothing on the desktop.** Boost only runs during a game session (a game from your library, or a fullscreen app in the foreground) and everything is restored when it ends, mouse acceleration included.
- **Audio, anti-cheat, overlays and voice chat are never touched.** Slowing them down causes crackling audio, overlay stutter or anti-cheat kicks.

> Some anti-cheats (BattlEye, Vanguard…) block priority changes on the game. Kuro now says so instead of counting the game as boosted.

## Windows checks & cache cleaner

Under **Settings → Boost**, Kuro shows the power plan, Game Mode, HAGS and DirectFlip status, and offers a one-click cleaner for temporary files and DirectX shader caches.`,
  },
  {
    id: "replay",
    category: "performance",
    categoryLabel: "Capture · Instant Replay",
    title: "GPU Instant Replay (AV1 60 FPS) & Smart Auto-Clips",
    date: "Nov 29, 2026",
    dateIso: "2026-11-29",
    readTime: "4 min read",
    summary:
      "Hardware circular buffer recording via NVENC, AMF, or QuickSync, plus automatic highlight detection with CS2 GSI, LoL API, Steam achievements, and WinRT OCR.",
    searchKeywords: "instant replay gpu nvenc amf quicksync av1 hevc h264 auto-clip cs2 dota2 lol ocr winrt webhook discord",
    mediaType: "screenshot",
    screenshotSrc: `${import.meta.env.BASE_URL}screenshots/kuro-replay.webp`,
    markdown: `## Hardware circular buffer without FPS drops

Instant Replay continuously records your recent gameplay in a circular buffer encoded directly on your GPU:

- **Hardware encoders**: NVIDIA \`NVENC\`, AMD \`AMF\`, Intel \`QuickSync\`
- **Codecs**: \`H.264\`, \`HEVC\`, \`AV1\` up to **60 FPS**
- **Audio**: game audio + microphone input with built-in **noise suppression**

## Global in-game hotkeys

\`\`\`text
F9  -> Save Instant Replay clip
F8  -> Take HD screenshot
F10 -> Drop a timeline bookmark
\`\`\`

## 4 smart Auto-Clip triggers

Beyond manual hotkeys, Kuro automatically captures your best moments without interrupting gameplay:

| Source | Triggered events |
| --- | --- |
| **Steam Achievements** | Instant clip when a Steam achievement unlocks |
| **CS2 & Dota 2 GSI** | Game State Integration (kills, clutches, round highlights) |
| **LoL Live Client API** | Real-time League of Legends combat events |
| **Native Windows OCR (WinRT)** | Multi-game screen detection for kills, aces, and victories |

## Minimalist gallery & Discord Webhook sharing

Every clip and screenshot lands in Kuro's clean built-in gallery with a streamlined video player, quick delete, and **1-click Discord channel sharing via Webhook**.`,
  },
  {
    id: "wrapped",
    category: "product",
    categoryLabel: "Analytics · Stats",
    title: "Gaming Wrapped for Steam, Battle.net & Epic: playtime stats",
    date: "Nov 24, 2026",
    dateIso: "2026-11-24",
    readTime: "3 min read",
    summary:
      "A monthly Wrapped for every launcher: Kuro merges Steam playtime with live-tracked Battle.net, Epic, Riot and local .exe sessions into a heatmap, streaks and an animated recap.",
    searchKeywords: "stats wrapped monthly recap heatmap streaks podium playtime analytics battle.net wrapped steam wrapped epic games wrapped gaming wrapped playtime tracker",
    mediaType: "screenshot",
    screenshotSrc: `${import.meta.env.BASE_URL}screenshots/kuro-wrapped.webp`,
    markdown: `## Complete PC playtime tracking across every store

Most playtime trackers miss everything outside Steam. Kuro unifies:

- Your existing **Steam** playtime history
- **Live-tracked sessions** across **Epic Games, Riot Games, Battle.net**, and **local \`.exe\` games**

## Your Monthly Recap ("Wrapped")

Open **Settings > Activity** anytime to view your monthly summary for the current or previous month:

- **#1 game of the month** with share of total playtime
- **Month-over-month delta** compared to the previous month
- **Animated Top 3 podium** of your most played titles
- **Favorite time slot**, **active days**, and **longest session**

## Activity heatmap & streaks

The annual activity calendar maps your daily gaming rhythm alongside an hourly weekday matrix, per-game and per-platform breakdowns, session records, and active **streaks**.`,
  },
  {
    id: "social",
    category: "product",
    categoryLabel: "Social · Discord IPC",
    title: "Native Discord Rich Presence & Steam Friends Dock",
    date: "Nov 19, 2026",
    dateIso: "2026-11-19",
    readTime: "2 min read",
    summary:
      "Always-on local Discord IPC with live session timer, real-time online Steam friends dock, and customizable profile pop-up.",
    searchKeywords: "discord rich presence rpc local ipc steam friends profile avatar banner ring",
    mediaType: "screenshot",
    screenshotSrc: `${import.meta.env.BASE_URL}screenshots/kuro-social.webp`,
    markdown: `## Native Discord Rich Presence built in Rust

Kuro communicates directly with your local Discord desktop client over **native local IPC**, requiring zero external dependencies or background scripts:

\`\`\`text
In launcher -> "Playing Kuro · In Kuro"
In game     -> "Playing <Game Name>" + live session timer
\`\`\`

## Live Steam friends dock & profile pop-up

The floating dock on the right displays your online Steam friends and what they are currently playing in real time.

Click your profile pill in the top bar to open the customization pop-up:

- **Display name** and **custom status**
- **Avatar** and local **banner**
- **Accent ring color** and presence status`,
  },
  {
    id: "steam",
    category: "launchers",
    categoryLabel: "Guide · Steam",
    title: "Steam: VDF detection, global achievements & live friends",
    date: "Nov 14, 2026",
    dateIso: "2026-11-14",
    readTime: "3 min read",
    summary:
      "Local indexing of all SteamLibrary folders, full Game Dossier with Metacritic scores, and Steam achievement progress with global rarity.",
    searchKeywords: "steam vdf acf achievements global rarity metacritic dossier friends",
    mediaType: "emblem",
    platform: "steam",
    markdown: `## Automatic local indexing of Steam libraries

On startup, Kuro automatically locates your Steam installation and parses \`libraryfolders.vdf\` along with local app manifests to surface every installed game across all drives.

## Game Dossier & global achievement rarity

Every Steam title includes a full dossier view:

- Editorial description, developers, publishers, and **Metacritic score**
- Screenshot galleries and **randomized or custom HD backdrop slideshows**
- Full **Steam achievements** list showing completion progress and **global rarity percentages**

> Pin up to 16 favorite games from Steam or any other launcher right into the floating top bar for 1-click launching.`,
  },
  {
    id: "riot",
    category: "launchers",
    categoryLabel: "Guide · Riot Games",
    title: "Riot Games: VALORANT, LoL, TFT, LoR & 2XKO",
    date: "Nov 10, 2026",
    dateIso: "2026-11-10",
    readTime: "2 min read",
    summary:
      "Automatic detection of all Riot titles, real-time session tracking, and smart Auto-Clips via LoL Live Client API and WinRT OCR.",
    searchKeywords: "riot games valorant lol league of legends tft lor 2xko live client api ocr",
    mediaType: "emblem",
    platform: "riot",
    markdown: `## Every Riot Games title in one library

Kuro automatically detects installed Riot Games titles on Windows:

- **VALORANT**
- **League of Legends** & **Teamfight Tactics (TFT)**
- **Legends of Runeterra (LoR)**
- **2XKO**

## Live tracking & Auto-Clip triggers

Whenever a Riot game is running, Kuro tracks your session in real time to populate your monthly stats and Discord Rich Presence.

In **League of Legends**, Kuro connects to the local **Live Client API** to clip key plays automatically. In **VALORANT**, native **Windows OCR (WinRT)** captures aces, multi-kills, and match victories.`,
  },
  {
    id: "battlenet-epic",
    category: "launchers",
    categoryLabel: "Guide · Battle.net & Epic",
    title: "Battle.net & Epic Games: unified live tracking",
    date: "Nov 5, 2026",
    dateIso: "2026-11-05",
    readTime: "2 min read",
    summary:
      "Access Overwatch 2, Call of Duty, Diablo IV, WoW, Hearthstone, and your entire Epic Games library inside Kuro.",
    searchKeywords: "battle.net epic games overwatch 2 call of duty diablo iv wow hearthstone",
    mediaType: "emblem",
    platform: "battlenet",
    markdown: `## Automatic Epic Games & Battle.net indexing

Stop opening multiple clients just to see what is installed on your PC. Kuro automatically detects:

- **Battle.net**: *Overwatch 2*, *Call of Duty*, *Diablo IV*, *World of Warcraft*, *Hearthstone*, and more
- **Epic Games**: direct local parsing of your installed Epic manifests

## 1-click launch & Focus Mode

Every Epic and Battle.net session gets live playtime tracking, Discord Rich Presence timers, and **Kuro Boost**—which automatically throttles third-party clients in the background once your game launches.`,
  },
  {
    id: "multi-store",
    category: "launchers",
    categoryLabel: "Guide · Multi-Launchers",
    title: "Ubisoft, EA, GOG, Xbox & local .exe games",
    date: "Nov 1, 2026",
    dateIso: "2026-11-01",
    readTime: "3 min read",
    summary:
      "Unify Ubisoft Connect, EA App, GOG Galaxy, Xbox / Microsoft Store, and add any local Windows .exe game manually.",
    searchKeywords: "ubisoft connect ea app gog galaxy xbox microsoft store exe local games",
    mediaType: "emblem",
    platform: "xbox",
    markdown: `## 8 PC storefronts in a single view

Alongside Steam, Epic, Riot, and Battle.net, Kuro automatically detects games installed from:

- **Ubisoft Connect**
- **EA App**
- **GOG Galaxy**
- **Xbox / Microsoft Store**

## Add any local .exe game

Have an indie build, DRM-free install, or standalone game? Click **\`+ .exe\`** in the library toolbar (or open **Settings > Local Games**):

1. Select any \`.exe\` executable on your drive.
2. Assign a title, custom cover art, and HD backdrop.
3. Get full **live playtime tracking**, **Kuro Boost**, **Instant Replay**, and **Discord Rich Presence**.`,
  },
];

export function getArticleById(id: ArticleId): BlogArticle {
  return BLOG_ARTICLES.find((a) => a.id === id) ?? BLOG_ARTICLES[0];
}

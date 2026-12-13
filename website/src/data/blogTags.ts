import type { ArticleId } from "./kuroBlog";

export type TagId =
  | "auto-clips"
  | "instant-replay"
  | "fps-boost"
  | "valorant"
  | "league-of-legends"
  | "counter-strike-2"
  | "dota-2"
  | "steam"
  | "epic-games"
  | "battle-net"
  | "multi-launcher"
  | "discord"
  | "linux-macos"
  | "rust-tauri"
  | "playtime-stats"
  | "guides";

export interface BlogTag {
  id: TagId;
  /** Short chip label */
  label: string;
  /** H1 and <title> of the tag page */
  heading: string;
  /** Meta description, kept under ~155 characters */
  description: string;
  /** Visible intro paragraph so each tag page has its own content */
  intro: string;
}

export const BLOG_TAGS: BlogTag[] = [
  {
    id: "auto-clips",
    label: "Auto-Clips",
    heading: "Auto-clips: automatic gaming highlights",
    description:
      "How Kuro saves your kills and multi-kills automatically in VALORANT, CS2, Dota 2 and League of Legends: a free, built-in Medal-style auto-clipper.",
    intro:
      "Kuro records the last seconds of gameplay on your GPU and turns kills, multi-kills, aces and clutches into named clips on its own, so you never have to press a hotkey in the middle of a fight.",
  },
  {
    id: "instant-replay",
    label: "Instant Replay",
    heading: "GPU instant replay & game recording",
    description:
      "Kuro's instant replay keeps a hardware-encoded buffer (NVENC, AMF, Quick Sync) with near-zero CPU cost: a lightweight ShadowPlay-style recorder in your launcher.",
    intro:
      "Instant replay keeps a rolling buffer of your game on the graphics card and saves it when you ask, or when Kuro spots a highlight. These guides cover the encoders, the zero-copy pipeline and what it costs in performance.",
  },
  {
    id: "fps-boost",
    label: "FPS & Performance",
    heading: "FPS boost & PC gaming performance",
    description:
      "What really adds FPS on a gaming PC or laptop: dedicated GPU, power limits, background apps. How Kuro Boost works and why the launcher stays light.",
    intro:
      "A launcher can't invent frames, but it can stop stealing them. Here is what Kuro Boost changes while you play, what it deliberately leaves alone, and how the app itself stays out of your game's way.",
  },
  {
    id: "valorant",
    label: "VALORANT",
    heading: "VALORANT: auto-clips & session tracking",
    description:
      "Automatic VALORANT clips from the kill feed (Double, Triple, Quadra, ACE), Riot Client detection and playtime tracking in the Kuro launcher.",
    intro:
      "VALORANT has no public game-event API, so Kuro reads the kill feed itself to clip your multi-kills, and detects the Riot Client to track every session.",
  },
  {
    id: "league-of-legends",
    label: "League of Legends",
    heading: "League of Legends: auto-clips & tracking",
    description:
      "Auto-clip multikills, First Blood, Baron and Dragon in League of Legends through the Live Client Data API, with session tracking in Kuro.",
    intro:
      "Kuro uses League of Legends' Live Client Data API to clip multikills and objectives automatically, and tracks LoL, TFT and other Riot games alongside the rest of your library.",
  },
  {
    id: "counter-strike-2",
    label: "Counter-Strike 2",
    heading: "Counter-Strike 2: auto-clips with GSI",
    description:
      "Kuro clips your CS2 round kills automatically with Game State Integration and records them with a low-CPU GPU instant replay.",
    intro:
      "Counter-Strike 2 exposes Game State Integration, which lets Kuro know the moment you get a kill and save the right part of the replay buffer.",
  },
  {
    id: "dota-2",
    label: "Dota 2",
    heading: "Dota 2: automatic kill & streak clips",
    description:
      "Automatic Dota 2 clips of kills and streaks through Game State Integration, saved from Kuro's GPU instant replay buffer.",
    intro:
      "Kuro listens to Dota 2's Game State Integration to catch kills and streaks, then saves them as clips from the GPU replay buffer.",
  },
  {
    id: "steam",
    label: "Steam",
    heading: "Steam in Kuro: library, achievements & friends",
    description:
      "How Kuro reads your Steam libraries locally, shows achievements with global rarity, live friends, and merges Steam playtime into your stats.",
    intro:
      "Kuro indexes every SteamLibrary folder on your drives, then adds achievements, global rarity, live friends and playtime to the same library as your other stores.",
  },
  {
    id: "epic-games",
    label: "Epic Games",
    heading: "Epic Games Store games in Kuro",
    description:
      "Launch and track your Epic Games library in Kuro on Windows and macOS, or through Heroic and Legendary on Linux.",
    intro:
      "Your Epic Games library shows up in Kuro next to Steam and the other stores, with live playtime tracking. On Linux, Kuro picks up games installed through Heroic or Legendary.",
  },
  {
    id: "battle-net",
    label: "Battle.net",
    heading: "Battle.net games in Kuro",
    description:
      "Overwatch 2, Call of Duty, Diablo IV, World of Warcraft and Hearthstone in one library with live session tracking in Kuro.",
    intro:
      "Kuro detects your Battle.net games, from Overwatch 2 and Call of Duty to Diablo IV and World of Warcraft, and tracks how long you play each one.",
  },
  {
    id: "multi-launcher",
    label: "All launchers",
    heading: "One launcher for every PC game store",
    description:
      "Steam, Epic, Riot, Battle.net, Ubisoft Connect, EA App, GOG, Xbox, Rockstar, RecompLauncher and local .exe games in one free library.",
    intro:
      "Kuro is an all-in-one game launcher: it finds the games installed by each store on your PC and puts them in a single library. These guides go store by store.",
  },
  {
    id: "discord",
    label: "Discord",
    heading: "Discord Rich Presence & social features",
    description:
      "Native Discord Rich Presence over local IPC, clip sharing through Discord webhooks and a live Steam friends dock in Kuro.",
    intro:
      "Kuro talks to Discord locally to show what you're playing, can post clips to a Discord webhook, and keeps your online Steam friends one click away.",
  },
  {
    id: "linux-macos",
    label: "Linux & macOS",
    heading: "Kuro on Linux & macOS",
    description:
      "A free game launcher for Linux (AppImage, deb, rpm) and macOS: Steam, Proton, Heroic, Prism Launcher, Epic on Mac, and silent updates.",
    intro:
      "Kuro isn't Windows-only. Here is what works on Linux and macOS, how updates are installed on each system, and how the app is built to run everywhere.",
  },
  {
    id: "rust-tauri",
    label: "Rust & Tauri",
    heading: "Under the hood: Rust, Tauri v2 & engineering",
    description:
      "How Kuro is built: Tauri v2 and Rust instead of Electron, ~45 MB of RAM, zero-copy GPU capture and signed silent updates.",
    intro:
      "Engineering notes on how Kuro stays small and fast: a native Rust core, the system WebView instead of a bundled browser, and a capture pipeline that never leaves the GPU.",
  },
  {
    id: "playtime-stats",
    label: "Playtime stats",
    heading: "Playtime stats, heatmap & monthly Wrapped",
    description:
      "Track playtime across Steam, Epic, Riot, Battle.net and local games, with an activity heatmap, streaks and an animated monthly Wrapped.",
    intro:
      "Kuro merges playtime from every launcher into one set of stats, then turns it into an activity heatmap, streaks and a monthly Wrapped recap.",
  },
  {
    id: "guides",
    label: "How-to guides",
    heading: "PC gaming how-to guides",
    description:
      "Step-by-step guides: one launcher for all your PC games, more FPS on a gaming laptop, recording without FPS loss and automatic VALORANT clips.",
    intro:
      "Practical, step-by-step guides for PC players: organizing every game you own, getting more performance out of your hardware and capturing your best moments without thinking about it.",
  },
];

/** Tags of each article. A Record so every new article must be tagged. */
export const ARTICLE_TAGS: Record<ArticleId, TagId[]> = {
  "all-games-one-launcher": ["guides", "multi-launcher", "steam", "epic-games", "battle-net"],
  "valorant-auto-clip": ["guides", "valorant", "auto-clips", "instant-replay"],
  "more-fps-gaming-laptop": ["guides", "fps-boost"],
  "playnite-gog-galaxy-alternative": ["multi-launcher", "linux-macos", "auto-clips"],
  "record-gameplay-without-fps-loss": ["guides", "instant-replay", "fps-boost"],
  "auto-clips": ["auto-clips", "valorant", "counter-strike-2", "dota-2", "league-of-legends", "instant-replay"],
  "zero-copy-replay": ["instant-replay", "fps-boost", "rust-tauri"],
  "rockstar-recomp": ["multi-launcher"],
  "linux-macos": ["linux-macos", "multi-launcher", "steam", "epic-games"],
  "silent-updates": ["linux-macos", "rust-tauri"],
  "tauri-rust": ["rust-tauri", "fps-boost"],
  boost: ["fps-boost"],
  replay: ["instant-replay", "auto-clips", "counter-strike-2", "dota-2", "league-of-legends", "discord"],
  wrapped: ["playtime-stats", "steam", "epic-games", "battle-net"],
  social: ["discord", "steam"],
  steam: ["steam", "playtime-stats", "multi-launcher"],
  riot: ["valorant", "league-of-legends", "auto-clips", "multi-launcher"],
  "battlenet-epic": ["battle-net", "epic-games", "multi-launcher", "playtime-stats"],
  "multi-store": ["multi-launcher"],
};

export function getTagById(id: TagId): BlogTag | undefined {
  return BLOG_TAGS.find((t) => t.id === id);
}

export function getArticleTags(id: ArticleId): BlogTag[] {
  return ARTICLE_TAGS[id]
    .map((t) => getTagById(t))
    .filter((t): t is BlogTag => Boolean(t));
}

export function getArticlesForTag(tag: TagId): ArticleId[] {
  return (Object.keys(ARTICLE_TAGS) as ArticleId[]).filter((id) =>
    ARTICLE_TAGS[id].includes(tag)
  );
}

/** Other articles ranked by how many tags they share with this one. */
export function getRelatedArticleIds(id: ArticleId, limit = 3): ArticleId[] {
  const own = new Set(ARTICLE_TAGS[id]);
  return (Object.keys(ARTICLE_TAGS) as ArticleId[])
    .filter((other) => other !== id)
    .map((other) => ({
      other,
      score: ARTICLE_TAGS[other].filter((t) => own.has(t)).length,
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.other);
}

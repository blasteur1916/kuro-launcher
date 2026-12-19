export interface FaqItem {
  question: string;
  answer: string;
}

/** Shown on the home page and mirrored in the FAQPage structured data. */
export const HOME_FAQ: FaqItem[] = [
  {
    question: "Is Kuro free?",
    answer:
      "Yes. Kuro is free to download and use. It runs locally on your PC, is distributed through GitHub releases and updates itself silently in the background.",
  },
  {
    question: "Which game launchers and stores does Kuro support?",
    answer:
      "Steam, Epic Games, Riot Games (VALORANT, League of Legends, TFT), Battle.net, Ubisoft Connect, EA App, GOG, Xbox / Microsoft Store, Rockstar Games Launcher, RecompLauncher and Prism Launcher. You can also add any local .exe game by hand.",
  },
  {
    question: "Does Kuro work on Linux and macOS?",
    answer:
      "Yes. Kuro runs on Windows 10/11, macOS and Linux (AppImage, .deb and .rpm). On Linux it finds Steam games (Proton included) and games installed with Heroic or Legendary; on macOS it supports Steam, Epic Games, RecompLauncher and Prism Launcher.",
  },
  {
    question: "How do Kuro's automatic clips work?",
    answer:
      "Kuro keeps the last seconds of gameplay in a GPU replay buffer. When you get a kill it waits a few seconds for the next one, then saves a single clip named after the best moment: Double, Triple, Quadra Kill or ACE. It reads the VALORANT kill feed, CS2 and Dota 2 Game State Integration and the League of Legends Live Client API.",
  },
  {
    question: "Can Kuro replace a separate clipping or recording app?",
    answer:
      "For most players, yes. Kuro includes Medal-style auto-clips and a hardware-encoded instant replay (NVENC, AMF or Quick Sync) that keeps frames on the graphics card, so recording costs very little CPU.",
  },
  {
    question: "Does Kuro Boost really increase FPS?",
    answer:
      "Kuro Boost removes what holds a game back: it assigns the dedicated GPU before launch, switches to a high-performance power plan, lowers the priority of background apps and keeps the game out of Windows efficiency mode. Everything is restored when you quit. It never touches anti-cheat, audio or voice chat.",
  },
  {
    question: "How much RAM does Kuro use?",
    answer:
      "About 45 MB at idle. Kuro is built with Tauri v2 and Rust and uses the system WebView instead of bundling a full Chromium browser like Electron launchers do.",
  },
  {
    question: "Is Kuro an alternative to Playnite or GOG Galaxy?",
    answer:
      "Kuro plays the same role of gathering every store into one library, and adds built-in auto-clips, GPU instant replay, Kuro Boost, playtime stats with a monthly Wrapped and Discord Rich Presence.",
  },
  {
    question: "Is Kuro Launcher made by Kuro Games?",
    answer:
      "No. Kuro Launcher is an independent, open-source PC game launcher and is not affiliated with Kuro Games, the studio behind Wuthering Waves and Punishing: Gray Raven. To play their games, use the official Kuro Games launcher or Steam; games installed through Steam show up in Kuro Launcher with the rest of your library.",
  },
];

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, X } from "lucide-react";
import type { PaletteConfig } from "../data/kuroData";
import type { DownloadOs } from "../data/seo";

interface DownloadHelpProps {
  palette: PaletteConfig;
}

// The installers aren't code-signed yet, so Windows and macOS show a warning on first launch
const STEPS: Record<DownloadOs, { title: string; steps: string[] }> = {
  windows: {
    title: "Your Windows download has started",
    steps: [
      "Open Kuro-Windows-Setup.exe from your downloads.",
      "If Windows shows “Windows protected your PC”, click More info, then Run anyway. Kuro is open source but not code-signed yet.",
      "Kuro finds your Steam, Epic, Xbox, Battle.net and Riot games on its own.",
    ],
  },
  macos: {
    title: "Your macOS download has started",
    steps: [
      "Open Kuro-macOS.dmg and drag Kuro into Applications.",
      "If macOS says Kuro can't be opened, go to System Settings → Privacy & Security and click Open Anyway.",
      "Launch Kuro: it picks up Steam, Epic and Prism Launcher games.",
    ],
  },
  linux: {
    title: "Your Linux download has started",
    steps: [
      "Make the AppImage executable: chmod +x Kuro-Linux.AppImage",
      "Run it. It updates itself silently afterwards.",
      "Prefer a package? .deb and .rpm builds are on the GitHub release page.",
    ],
  },
};

/** Shows install tips after any /download/<os> link is clicked, anywhere on the page. */
export function DownloadHelp({ palette }: DownloadHelpProps) {
  const [os, setOs] = useState<DownloadOs | null>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.('a[href*="/download/"]');
      if (!link) return;
      const target = link.getAttribute("href")?.split("/download/")[1] as DownloadOs | undefined;
      if (target && target in STEPS) setOs(target);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  const info = os ? STEPS[os] : null;

  return (
    <AnimatePresence>
      {info && (
        <motion.aside
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.25, ease: [0.23, 1, 0.32, 1] }}
          className="fixed z-[90] left-4 right-4 bottom-4 sm:left-auto sm:right-6 sm:bottom-6 sm:w-[400px] rounded-[22px] bg-[#2e2e2e] p-5 shadow-[0_18px_48px_rgba(0,0,0,0.5)]"
        >
          <div className="flex items-start justify-between gap-4">
            <p className="flex items-center gap-2 text-[15px] font-semibold text-[#f5f5f5]">
              <CheckCircle2 className="w-5 h-5 shrink-0" style={{ color: palette.accentHex }} />
              {info.title}
            </p>
            <button
              type="button"
              onClick={() => setOs(null)}
              aria-label="Close"
              className="w-7 h-7 shrink-0 rounded-full bg-[#3a3a3a] hover:bg-[#474747] flex items-center justify-center text-[#e4e4e4]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <ol className="mt-4 space-y-2.5">
            {info.steps.map((step, i) => (
              <li key={i} className="grid grid-cols-[22px_minmax(0,1fr)] gap-2 text-[13.5px] leading-[1.5] text-[#d4d4d4]">
                <span className="font-mono text-[12px] font-semibold pt-[1px]" style={{ color: palette.accentHex }}>
                  {i + 1}.
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}

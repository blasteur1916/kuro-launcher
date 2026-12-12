import { useEffect, useState } from "react";
import type { Game } from "../types";
import { api, type ProtonDbSummary } from "../lib/tauri";
import { usePlatformInfo } from "../lib/platformInfo";
import { useI18n } from "../lib/i18n";

const TIER_STYLE: Record<string, string> = {
  platinum: "bg-[#b4c7dc] text-zinc-950",
  gold: "bg-[#cfb53b] text-zinc-950",
  silver: "bg-[#a6a6a6] text-zinc-950",
  bronze: "bg-[#cd7f32] text-zinc-950",
  borked: "bg-red-500 text-white",
};

/** How well a Steam game runs through Proton (ProtonDB), shown on Linux only. */
export function ProtonBadge({ game, className = "" }: { game: Game | null; className?: string }) {
  const { pick } = useI18n();
  const platform = usePlatformInfo();
  const [summary, setSummary] = useState<ProtonDbSummary | null>(null);
  const appid = game?.source === "steam" ? game.appid ?? "" : "";
  const enabled = platform?.os === "linux" && /^\d+$/.test(appid);

  useEffect(() => {
    setSummary(null);
    if (!enabled) return;
    let alive = true;
    void api.getProtonDbSummary(appid).then((s) => alive && setSummary(s)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [appid, enabled]);

  if (!enabled || !summary) return null;
  const tier = summary.tier.toLowerCase();
  const label = tier.charAt(0).toUpperCase() + tier.slice(1);
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        void api.openLink(`https://www.protondb.com/app/${appid}`).catch(() => {});
      }}
      title={pick(
        `ProtonDB : ${label} (${summary.total} rapports)`,
        `ProtonDB: ${label} (${summary.total} reports)`,
        `ProtonDB: ${label} (${summary.total} informes)`,
        `ProtonDB: ${label} (${summary.total} Berichte)`,
        `ProtonDB: ${label} (${summary.total} raportów)`
      )}
      className={`inline-flex items-center gap-1.5 h-6 px-2.5 rounded-full text-[11px] font-bold ${TIER_STYLE[tier] ?? "bg-white/15 text-white"} ${className}`}
    >
      <span className="opacity-70 font-semibold">ProtonDB</span>
      {label}
    </button>
  );
}

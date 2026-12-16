import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Users } from "lucide-react";
import type { SteamProfile, ViewMode } from "../types";
import { personaStateLabel, resolveImageSrc } from "../lib/tauri";
import { useI18n } from "../lib/i18n";
import { BrandLogo } from "./BrandLogo";

/** Top navigation shared by every page, like the fullscreen mode's header. */
export function NavBar({
  activeView,
  onSelectView,
  onLogoTap,
  logoGlitch = false,
  pluginTabs = [],
  activeDownloads = 0,
}: {
  activeView: ViewMode;
  onSelectView: (view: ViewMode) => void;
  onLogoTap?: () => void;
  logoGlitch?: boolean;
  pluginTabs?: { view: ViewMode; label: string }[];
  /** Downloads in progress, shown as a badge. */
  activeDownloads?: number;
}) {
  const { pick } = useI18n();
  const items: { id: ViewMode; label: string }[] = [
    { id: "hero", label: pick("Accueil", "Home", "Inicio", "Start", "Start") },
    { id: "library", label: pick("Bibliothèque", "Library", "Biblioteca", "Bibliothek", "Biblioteka") },
    { id: "catalog", label: pick("Catalogue", "Store", "Catálogo", "Katalog", "Katalog") },
    // Always shown: saved clips stay viewable even when recording isn't available here
    { id: "captures", label: pick("Clips", "Clips", "Clips", "Clips", "Klipy") },
    { id: "downloads", label: pick("Téléchargements", "Downloads", "Descargas", "Downloads", "Pobieranie") },
    ...pluginTabs.map((t) => ({ id: t.view, label: t.label })),
    { id: "settings", label: pick("Paramètres", "Settings", "Ajustes", "Einstellungen", "Ustawienia") },
  ];

  return (
    <nav className="fixed top-4 left-[4vw] z-40 flex items-center gap-5 pointer-events-none">
      <button
        type="button"
        onClick={() => {
          onLogoTap?.();
          onSelectView("hero");
        }}
        className={`pointer-events-auto text-white drop-shadow-[0_4px_14px_rgba(0,0,0,0.75)] ${logoGlitch ? "logo-glitch" : ""}`}
        title="Kuro"
      >
        <BrandLogo className="w-8 h-8" />
      </button>
      <div className="pointer-events-auto h-11 flex items-center gap-0.5 rounded-full bg-black p-1 shadow-[0_10px_30px_rgba(0,0,0,0.65)]">
        {items.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectView(item.id)}
              className={`relative h-9 px-4 rounded-full text-sm font-semibold transition-colors ${
                active ? "text-zinc-950" : "text-white/60 hover:text-white"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="nav-pill"
                  transition={{ type: "spring", stiffness: 460, damping: 36 }}
                  className="absolute inset-0 rounded-full bg-accent"
                />
              )}
              <span className="relative">{item.label}</span>
              {item.id === "downloads" && activeDownloads > 0 && (
                <span className="relative ml-1.5 inline-flex min-w-4 h-4 px-1 items-center justify-center rounded-full bg-white text-zinc-950 text-[10px] font-bold align-middle">
                  {activeDownloads}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

function initials(name: string) {
  return name.trim().slice(0, 2).toUpperCase();
}

/** Friends in a popover instead of a permanent side panel. */
export function FriendsButton({ friends }: { friends: SteamProfile[] }) {
  const { pick } = useI18n();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const online = friends.filter((f) => f.persona_state > 0);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);

  if (friends.length === 0) return null;
  const sorted = [...friends].sort((a, b) => Number(b.persona_state > 0) - Number(a.persona_state > 0));

  return (
    <div ref={ref} className="pointer-events-auto relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={pick("Amis", "Friends", "Amigos", "Freunde", "Znajomi")}
        className="h-11 pl-3 pr-4 rounded-full bg-black shadow-[0_10px_30px_rgba(0,0,0,0.65)] inline-flex items-center gap-2.5 text-white/75 hover:text-white transition"
      >
        <Users className="w-4 h-4" strokeWidth={1.85} />
        <span className="text-xs font-semibold tabular-nums">{online.length}</span>
      </button>
      {open && (
        <div className="absolute right-0 top-[52px] w-72 max-h-96 overflow-y-auto no-scrollbar rounded-2xl bg-zinc-900 shadow-[0_24px_64px_rgba(0,0,0,0.8)] p-1.5 z-50">
          <div className="px-3 py-2 text-xs font-semibold text-white/45">
            {pick("Amis", "Friends", "Amigos", "Freunde", "Znajomi")} · {online.length}{" "}
            {pick("en ligne", "online", "en línea", "online", "online")}
          </div>
          {sorted.map((f) => (
            <div key={f.steam_id} className="flex items-center gap-3 px-3 py-2 rounded-xl hover:bg-white/[0.06]">
              <div className="relative w-8 h-8 shrink-0">
                {f.avatar_url ? (
                  <img src={resolveImageSrc(f.avatar_url)} alt="" className="w-8 h-8 rounded-full object-cover" />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center text-[10px] font-bold text-white/70">
                    {initials(f.persona_name)}
                  </div>
                )}
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-zinc-900 ${
                    f.game_extra_info ? "bg-emerald-400" : f.persona_state > 0 ? "bg-sky-400" : "bg-zinc-600"
                  }`}
                />
              </div>
              <div className="min-w-0">
                <div className={`text-sm font-medium truncate ${f.persona_state > 0 ? "text-white" : "text-white/45"}`}>
                  {f.persona_name}
                </div>
                <div className="text-xs text-white/45 truncate">
                  {personaStateLabel(f.persona_state, f.game_extra_info)}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

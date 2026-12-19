import { useState } from "react";
import { Check, Loader2, Plus, Search, X } from "lucide-react";
import type { RobloxExperience } from "../types";
import { api } from "../lib/tauri";
import { useI18n } from "../lib/i18n";

/**
 * Roblox games in the library without opening Roblox: search by name or paste
 * a game link; each one then starts straight into its game.
 */
export function RobloxGamesCard({ initial }: { initial: RobloxExperience[] }) {
  const { pick } = useI18n();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<RobloxExperience[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [saved, setSaved] = useState<RobloxExperience[]>(initial);
  const [busy, setBusy] = useState<number | null>(null);

  const search = async () => {
    if (!query.trim()) return;
    setSearching(true);
    try {
      setResults(await api.searchRobloxExperiences(query.trim()));
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const isSaved = (e: RobloxExperience) => saved.some((s) => s.place_id === e.place_id);
  const toggle = async (e: RobloxExperience) => {
    setBusy(e.place_id);
    try {
      const settings = isSaved(e) ? await api.removeRobloxExperience(e.place_id) : await api.addRobloxExperience(e);
      setSaved(settings.roblox_experiences ?? []);
    } finally {
      setBusy(null);
    }
  };

  const tile = (e: RobloxExperience) => {
    const on = isSaved(e);
    return (
      <div key={e.place_id} className="flex flex-col gap-2 min-w-0">
        <div className="relative aspect-square rounded-xl overflow-hidden bg-zinc-900">
          {e.icon_url && <img src={e.icon_url} alt="" loading="lazy" className="w-full h-full object-cover" />}
        </div>
        <div className="text-xs font-semibold text-white truncate" title={e.name}>
          {e.name}
        </div>
        <button
          type="button"
          disabled={busy !== null}
          onClick={() => void toggle(e)}
          className={`h-8 rounded-lg text-xs font-bold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50 ${
            on ? "bg-white/[0.08] text-white/80 hover:bg-white/[0.14]" : "bg-white text-zinc-950 hover:bg-zinc-200"
          }`}
        >
          {busy === e.place_id ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : on ? (
            <X className="w-3.5 h-3.5" />
          ) : (
            <Plus className="w-3.5 h-3.5" />
          )}
          {on ? pick("Retirer", "Remove", "Quitar", "Entfernen", "Usuń") : pick("Ajouter", "Add", "Añadir", "Hinzufügen", "Dodaj")}
        </button>
      </div>
    );
  };

  return (
    <div className="rounded-2xl bg-white/[0.05] p-5 flex flex-col gap-4">
      <div>
        <div className="text-sm font-semibold text-white">{pick("Jeux Roblox", "Roblox games", "Juegos de Roblox", "Roblox-Spiele", "Gry Roblox")}</div>
        <div className="text-xs text-white/50 mt-0.5 max-w-xl">
          {pick(
            "Cherchez un jeu par son nom ou collez son lien : il apparaît dans la bibliothèque et se lance directement dedans, sans passer par l'appli Roblox.",
            "Search a game by name or paste its link: it shows up in the library and starts straight into the game, without going through the Roblox app.",
            "Busca un juego por nombre o pega su enlace: aparece en la biblioteca y se inicia directamente.",
            "Suche ein Spiel per Name oder füge seinen Link ein: Es erscheint in der Bibliothek und startet direkt.",
            "Wyszukaj grę po nazwie lub wklej link: pojawi się w bibliotece i uruchomi się od razu."
          )}
        </div>
      </div>
      <form
        className="flex gap-2"
        onSubmit={(ev) => {
          ev.preventDefault();
          void search();
        }}
      >
        <div className="relative flex-1 max-w-md">
          <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(ev) => setQuery(ev.target.value)}
            onKeyDown={(ev) => ev.stopPropagation()}
            placeholder={pick("RIVALS, Blox Fruits… ou un lien roblox.com/games/…", "RIVALS, Blox Fruits… or a roblox.com/games/… link", "RIVALS… o un enlace", "RIVALS… oder ein Link", "RIVALS… lub link")}
            className="w-full h-9 pl-8 pr-3 rounded-xl bg-black/40 text-sm text-white placeholder:text-white/25 focus:outline-none focus:bg-black/60"
          />
        </div>
        <button type="submit" disabled={searching || !query.trim()} className="h-9 px-4 rounded-xl bg-white text-zinc-950 text-xs font-bold hover:bg-zinc-200 disabled:opacity-40 inline-flex items-center gap-1.5 transition">
          {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
          {pick("Chercher", "Search", "Buscar", "Suchen", "Szukaj")}
        </button>
      </form>

      {results !== null &&
        (results.length === 0 ? (
          <p className="text-xs text-white/45">{pick("Aucun jeu trouvé.", "No games found.", "Ningún juego encontrado.", "Keine Spiele gefunden.", "Nie znaleziono gier.")}</p>
        ) : (
          <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))" }}>
            {results.map(tile)}
          </div>
        ))}

      {saved.length > 0 && (
        <div className="border-t border-white/10 pt-4 flex flex-col gap-3">
          <div className="text-xs font-semibold text-white/60 inline-flex items-center gap-1.5">
            <Check className="w-3.5 h-3.5" />
            {pick("Dans la bibliothèque", "In the library", "En la biblioteca", "In der Bibliothek", "W bibliotece")} · {saved.length}
          </div>
          <div className="grid gap-4" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))" }}>
            {saved.map(tile)}
          </div>
        </div>
      )}
    </div>
  );
}

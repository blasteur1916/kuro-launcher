import { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Plus, RotateCw, Search } from "lucide-react";
import { api, type FoundGame } from "../lib/tauri";
import { useI18n } from "../lib/i18n";

/** Games found on the PC outside the launchers (Settings → Local games). */
export function PcGamesCard({
  onAdd,
}: {
  onAdd: (name: string, exePath: string) => Promise<void>;
}) {
  const { pick } = useI18n();
  const [games, setGames] = useState<FoundGame[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);

  const load = useCallback(async (rescan: boolean) => {
    setScanning(rescan);
    try {
      setGames(await api.getPcGames(rescan));
    } catch {
      setGames([]);
    } finally {
      setScanning(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
    let unlisten: (() => void) | undefined;
    void listen("pc-games-found", () => void load(false)).then((fn) => (unlisten = fn));
    return () => unlisten?.();
  }, [load]);

  const add = async (g: FoundGame) => {
    setAdding(g.exe_path);
    try {
      await onAdd(g.name, g.exe_path);
      setGames((prev) => prev?.filter((x) => x.exe_path !== g.exe_path) ?? null);
    } finally {
      setAdding(null);
    }
  };

  return (
    <div className="rounded-2xl bg-zinc-900 p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-white flex items-center gap-2">
            <Search className="w-4 h-4" />
            {pick("Trouvés sur ce PC", "Found on this PC", "Encontrados en este PC", "Auf diesem PC gefunden", "Znalezione na tym PC")}
          </div>
          <p className="mt-1 text-xs text-white/45 max-w-xl leading-relaxed">
            {pick(
              "Kuro repère au démarrage les jeux installés hors des launchers (itch.io, GOG hors-ligne, jeux indépendants…) grâce à leur moteur (Unity, Unreal, Godot…). Seuls les vrais jeux sont listés, pas les logiciels.",
              "At startup Kuro spots games installed outside the launchers (itch.io, offline GOG, indie games…) from their engine (Unity, Unreal, Godot…). Only real games are listed, not apps.",
              "Al iniciar, Kuro detecta juegos instalados fuera de los launchers (itch.io, GOG sin conexión, indies…) por su motor (Unity, Unreal, Godot…). Solo se listan juegos, no programas.",
              "Beim Start findet Kuro Spiele außerhalb der Launcher (itch.io, Offline-GOG, Indies…) anhand ihrer Engine (Unity, Unreal, Godot…). Nur echte Spiele, keine Programme.",
              "Przy starcie Kuro wykrywa gry zainstalowane poza launcherami (itch.io, GOG offline, indie…) po ich silniku (Unity, Unreal, Godot…). Tylko gry, nie programy."
            )}
          </p>
        </div>
        <button
          type="button"
          disabled={scanning}
          onClick={() => void load(true)}
          className="h-9 px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.14] inline-flex items-center gap-2 text-sm font-medium text-white shrink-0 disabled:opacity-50"
        >
          <RotateCw className={`w-3.5 h-3.5 ${scanning ? "animate-spin" : ""}`} />
          {pick("Rescanner", "Rescan", "Volver a buscar", "Neu scannen", "Skanuj ponownie")}
        </button>
      </div>

      {games === null ? (
        <p className="text-xs text-white/40">{pick("Analyse en cours…", "Scanning…", "Analizando…", "Wird gescannt…", "Skanowanie…")}</p>
      ) : games.length === 0 ? (
        <p className="text-xs text-white/40">
          {pick(
            "Aucun nouveau jeu : tout est déjà dans votre bibliothèque.",
            "No new games: everything is already in your library.",
            "Ningún juego nuevo: todo está ya en tu biblioteca.",
            "Keine neuen Spiele: alles ist schon in deiner Bibliothek.",
            "Brak nowych gier: wszystko jest już w bibliotece."
          )}
        </p>
      ) : (
        <div className="flex flex-col">
          {games.map((g) => (
            <div key={g.exe_path} className="flex items-center gap-3 py-2.5 border-t border-white/[0.06] first:border-t-0">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-white truncate">{g.name}</span>
                  <span className="px-2 py-0.5 rounded-full bg-white/[0.07] text-[10px] font-medium text-white/55 shrink-0">{g.engine}</span>
                </div>
                <div className="text-[11px] text-white/35 truncate">{g.exe_path}</div>
              </div>
              <button
                type="button"
                disabled={adding === g.exe_path}
                onClick={() => void add(g)}
                className="h-8 px-3.5 rounded-full bg-white text-zinc-950 inline-flex items-center gap-1.5 text-xs font-semibold hover:bg-zinc-200 shrink-0 disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {pick("Ajouter", "Add", "Añadir", "Hinzufügen", "Dodaj")}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

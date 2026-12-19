import { useEffect, useMemo, useRef, useState } from "react";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { Check, ExternalLink, FolderOpen, ImageOff, Link2, Loader2, RotateCcw, Search } from "lucide-react";
import type { Game } from "../../types";
import { api, resolveImageSrc } from "../../lib/tauri";
import { useI18n } from "../../lib/i18n";
import { GameCover, gameHeroSrc } from "../../components/GameCover";
import type { KuroPluginContext } from "../types";

/**
 * Built-in "Custom Covers" plugin: a Settings section to pick a game's cover or background
 * from SteamGridDB, an image URL or a local file, and to reset it again.
 */

type Kind = "cover" | "hero" | "logo";

interface SgdbResponse<T> {
  success: boolean;
  data?: T;
  errors?: string[];
}
interface SgdbGame {
  id: number;
  name: string;
  release_date?: number;
}
interface SgdbImage {
  id: number;
  url: string;
  thumb: string;
  width: number;
  height: number;
  style: string;
  author?: { name: string };
}

const KEY_URL = "https://www.steamgriddb.com/profile/preferences/api";
const COVER_QUERY = "dimensions=600x900,342x482,660x930&types=static&nsfw=false&humor=false";
const HERO_QUERY = "types=static&nsfw=false&humor=false";
const LOGO_QUERY = "types=static&nsfw=false&humor=false";

// Path → response, for the session: switching games back and forth costs nothing.
const cache = new Map<string, Promise<unknown>>();

function sgdb<T>(key: string, path: string): Promise<T | null> {
  const id = `${key}\n${path}`;
  let hit = cache.get(id) as Promise<SgdbResponse<T>> | undefined;
  if (!hit) {
    hit = api.steamGridDbGet<SgdbResponse<T>>(key, path);
    cache.set(id, hit);
    hit.catch(() => cache.delete(id));
  }
  return hit.then((r) => (r.success && r.data ? r.data : null));
}

const cleanName = (name: string) => name.replace(/[™®©]/g, "").trim();

/** SteamGridDB games matching `game`: the exact Steam entry first, then name matches. */
async function findMatches(key: string, game: Game): Promise<SgdbGame[]> {
  const out: SgdbGame[] = [];
  if (game.source === "steam" && game.appid) {
    const exact = await sgdb<SgdbGame>(key, `/games/steam/${encodeURIComponent(game.appid)}`).catch(() => null);
    if (exact) out.push(exact);
  }
  const byName = await sgdb<SgdbGame[]>(key, `/search/autocomplete/${encodeURIComponent(cleanName(game.name))}`);
  for (const g of byName ?? []) if (!out.some((x) => x.id === g.id)) out.push(g);
  return out;
}

export function activate(kuro: KuroPluginContext) {
  const readKey = () => kuro.storage.get<string>("apiKey", "");
  const setImage = (game: Game, kind: Kind, url: string) =>
    kind === "cover" ? kuro.launcher.setCover(game, url) : kind === "hero" ? kuro.launcher.setHero(game, url) : kuro.launcher.setLogo(game, url);

  function ApiKeyField({ onSaved }: { onSaved?: (key: string) => void }) {
    const { pick } = useI18n();
    const [value, setValue] = useState(readKey);
    const [saved, setSaved] = useState(false);
    const save = () => {
      const key = value.trim();
      kuro.storage.set("apiKey", key);
      setSaved(true);
      onSaved?.(key);
    };
    return (
      <div className="flex flex-col gap-2">
        <div className="text-sm font-semibold text-white">
          {pick("Clé API SteamGridDB", "SteamGridDB API key", "Clave API de SteamGridDB", "SteamGridDB-API-Schlüssel", "Klucz API SteamGridDB")}
        </div>
        <div className="text-xs text-white/50 max-w-xl">
          {pick(
            "Gratuite : connectez-vous sur SteamGridDB puis copiez la clé depuis vos préférences.",
            "Free: sign in to SteamGridDB and copy the key from your preferences.",
            "Gratis: inicia sesión en SteamGridDB y copia la clave desde tus preferencias.",
            "Kostenlos: bei SteamGridDB anmelden und den Schlüssel aus den Einstellungen kopieren.",
            "Darmowy: zaloguj się na SteamGridDB i skopiuj klucz z ustawień."
          )}{" "}
          <button type="button" onClick={() => void api.openLink(KEY_URL).catch(() => {})} className="inline-flex items-center gap-1 text-white/80 hover:text-white underline underline-offset-2">
            {pick("Obtenir une clé", "Get a key", "Obtener una clave", "Schlüssel holen", "Zdobądź klucz")}
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
        <div className="flex gap-2">
          <input
            type="password"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setSaved(false);
            }}
            onKeyDown={(e) => e.key === "Enter" && save()}
            placeholder="0123456789abcdef…"
            className="flex-1 max-w-md h-9 px-3 rounded-xl bg-black/40 text-sm text-white placeholder:text-white/25 focus:outline-none focus:bg-black/60"
          />
          <button type="button" onClick={save} className="h-9 px-4 rounded-xl bg-white text-zinc-950 text-xs font-bold hover:bg-zinc-200 inline-flex items-center gap-1.5 transition">
            {saved && <Check className="w-3.5 h-3.5" />}
            {pick("Enregistrer", "Save", "Guardar", "Speichern", "Zapisz")}
          </button>
        </div>
      </div>
    );
  }

  function SteamGridDbPicker({ game, kind, apiKey, current }: { game: Game; kind: Kind; apiKey: string; current: string }) {
    const { pick } = useI18n();
    const [matches, setMatches] = useState<SgdbGame[] | null>(null);
    const [matchId, setMatchId] = useState<number | null>(null);
    const [images, setImages] = useState<SgdbImage[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [applying, setApplying] = useState<number | null>(null);

    useEffect(() => {
      let live = true;
      setMatches(null);
      setMatchId(null);
      setError(null);
      findMatches(apiKey, game)
        .then((m) => {
          if (!live) return;
          setMatches(m);
          setMatchId(m[0]?.id ?? null);
        })
        .catch((e) => live && setError(String(e)));
      return () => {
        live = false;
      };
    }, [apiKey, game.id]);

    useEffect(() => {
      if (matchId === null) return;
      let live = true;
      setImages(null);
      const path =
        kind === "cover"
          ? `/grids/game/${matchId}?${COVER_QUERY}`
          : kind === "hero"
            ? `/heroes/game/${matchId}?${HERO_QUERY}`
            : `/logos/game/${matchId}?${LOGO_QUERY}`;
      sgdb<SgdbImage[]>(apiKey, path)
        .then((imgs) => live && setImages(imgs ?? []))
        .catch((e) => live && setError(String(e)));
      return () => {
        live = false;
      };
    }, [apiKey, matchId, kind]);

    const apply = async (img: SgdbImage) => {
      setApplying(img.id);
      try {
        await setImage(game, kind, img.url);
      } finally {
        setApplying(null);
      }
    };

    if (error) return <p className="text-xs text-amber-300 break-words">{error}</p>;
    if (matches === null) return <Spinner />;
    if (matches.length === 0) {
      return (
        <p className="text-xs text-white/45">
          {pick("Aucun résultat sur SteamGridDB.", "No results on SteamGridDB.", "Sin resultados en SteamGridDB.", "Keine Treffer auf SteamGridDB.", "Brak wyników na SteamGridDB.")}
        </p>
      );
    }
    return (
      <div className="flex flex-col gap-3">
        {matches.length > 1 && (
          <select
            value={matchId ?? ""}
            onChange={(e) => setMatchId(Number(e.target.value))}
            className="self-start max-w-md h-9 px-3 rounded-xl bg-black/40 text-sm text-white focus:outline-none"
          >
            {matches.map((m) => (
              <option key={m.id} value={m.id} className="bg-zinc-900">
                {m.name}
                {m.release_date ? ` (${new Date(m.release_date * 1000).getFullYear()})` : ""}
              </option>
            ))}
          </select>
        )}
        {images === null ? (
          <Spinner />
        ) : images.length === 0 ? (
          <p className="text-xs text-white/45">
            {pick("Aucune image pour ce jeu.", "No images for this game.", "No hay imágenes para este juego.", "Keine Bilder für dieses Spiel.", "Brak obrazów dla tej gry.")}
          </p>
        ) : (
          <div
            className="grid gap-3"
            style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${kind === "cover" ? 120 : kind === "logo" ? 180 : 260}px, 1fr))` }}
          >
            {images.map((img) => {
              const isCurrent = current === img.url;
              return (
                <button
                  key={img.id}
                  type="button"
                  disabled={applying !== null}
                  onClick={() => void apply(img)}
                  title={img.author?.name ? `${img.style} · ${img.author.name}` : img.style}
                  className={`group relative rounded-xl overflow-hidden bg-white/[0.04] transition hover:scale-[1.03] disabled:cursor-wait ${
                    kind === "cover" ? "aspect-[2/3]" : kind === "logo" ? "aspect-[2/1] bg-[repeating-conic-gradient(#27272a_0%_25%,#18181b_0%_50%)] bg-[length:16px_16px]" : "aspect-[96/31]"
                  } ${isCurrent ? "ring-[3px] ring-accent" : "hover:ring-2 hover:ring-white/70"}`}
                >
                  <img src={img.thumb} alt="" loading="lazy" decoding="async" className={`w-full h-full ${kind === "logo" ? "object-contain p-3" : "object-cover"}`} />
                  {(isCurrent || applying === img.id) && (
                    <span className="absolute top-2 right-2 w-6 h-6 rounded-full bg-accent text-zinc-950 flex items-center justify-center">
                      {applying === img.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  function Spinner() {
    return <Loader2 className="w-5 h-5 text-white/40 animate-spin" />;
  }

  function GameEditor({ game, apiKey, onNeedKey }: { game: Game; apiKey: string; onNeedKey: () => void }) {
    const { pick } = useI18n();
    const state = kuro.launcher.useState();
    const [kind, setKind] = useState<Kind>("cover");
    const [url, setUrl] = useState("");
    const customCover = state.customCovers[game.id] ?? "";
    const customHero = state.customHeroes[game.id] ?? "";
    const customLogo = state.customLogos[game.id] ?? "";
    const current = kind === "cover" ? customCover : kind === "hero" ? customHero : customLogo;
    const set = (value: string) => setImage(game, kind, value);

    useEffect(() => setUrl(""), [game.id, kind]);

    const pickFile = async () => {
      const selected = await openFileDialog({
        multiple: false,
        filters: [{ name: "Images", extensions: ["png", "jpg", "jpeg", "webp", "gif"] }],
      });
      if (typeof selected === "string" && selected) await set(selected);
    };
    const urlOk = /^https:\/\/\S+$/i.test(url.trim());

    const section = "rounded-2xl bg-white/[0.04] p-5 flex flex-col gap-3";
    const label = "text-xs font-semibold uppercase tracking-wider text-white/40";
    const tab = (on: boolean) => `h-8 px-4 rounded-full text-xs font-semibold transition ${on ? "bg-accent text-zinc-950" : "text-white/60 hover:text-white"}`;

    return (
      <div className="flex flex-col gap-5 min-w-0">
        <div className="flex items-end gap-5">
          <div className="relative w-28 aspect-[2/3] rounded-xl overflow-hidden bg-zinc-900 shrink-0 shadow-[0_12px_32px_rgba(0,0,0,0.6)]">
            <GameCover game={game} />
          </div>
          <div className="relative flex-1 min-w-0 max-w-xl aspect-[96/31] rounded-xl overflow-hidden bg-zinc-900 hidden md:block">
            <img src={gameHeroSrc(game)} alt="" className="w-full h-full object-cover" onError={(e) => (e.currentTarget.style.visibility = "hidden")} />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-2xl font-bold text-white truncate">{game.name}</h2>
            <div className="mt-1 flex gap-2 text-[11px] text-white/45">
              {customCover && <span className="px-2 py-0.5 rounded-full bg-white/[0.08]">{pick("Jaquette perso", "Custom cover", "Portada propia", "Eigenes Cover", "Własna okładka")}</span>}
              {customHero && <span className="px-2 py-0.5 rounded-full bg-white/[0.08]">{pick("Fond perso", "Custom background", "Fondo propio", "Eigener Hintergrund", "Własne tło")}</span>}
              {customLogo && <span className="px-2 py-0.5 rounded-full bg-white/[0.08]">{pick("Logo perso", "Custom logo", "Logo propio", "Eigenes Logo", "Własne logo")}</span>}
            </div>
          </div>
          <div className="inline-flex rounded-full bg-black/50 p-0.5 gap-0.5">
            <button type="button" className={tab(kind === "cover")} onClick={() => setKind("cover")}>
              {pick("Jaquette", "Cover", "Portada", "Cover", "Okładka")}
            </button>
            <button type="button" className={tab(kind === "hero")} onClick={() => setKind("hero")}>
              {pick("Arrière-plan", "Background", "Fondo", "Hintergrund", "Tło")}
            </button>
            <button type="button" className={tab(kind === "logo")} onClick={() => setKind("logo")}>
              {pick("Logo", "Logo", "Logo", "Logo", "Logo")}
            </button>
          </div>
        </div>

        <div className={section}>
          <div className="flex items-center justify-between gap-3">
            <span className={label}>SteamGridDB</span>
            {current && (
              <button type="button" onClick={() => void set("")} className="h-8 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white/80 inline-flex items-center gap-1.5 transition">
                <RotateCcw className="w-3.5 h-3.5" />
                {pick("Restaurer l'original", "Restore original", "Restaurar original", "Original wiederherstellen", "Przywróć oryginał")}
              </button>
            )}
          </div>
          {apiKey ? (
            <SteamGridDbPicker game={game} kind={kind} apiKey={apiKey} current={current} />
          ) : (
            <div className="flex flex-wrap items-center gap-3 text-xs text-white/50">
              {pick(
                "Ajoutez une clé API SteamGridDB pour rechercher des images.",
                "Add a SteamGridDB API key to search for images.",
                "Añade una clave API de SteamGridDB para buscar imágenes.",
                "Füge einen SteamGridDB-API-Schlüssel hinzu, um Bilder zu suchen.",
                "Dodaj klucz API SteamGridDB, aby wyszukiwać obrazy."
              )}
              <button type="button" onClick={onNeedKey} className="h-8 px-3.5 rounded-full bg-white text-zinc-950 font-bold hover:bg-zinc-200 transition">
                {pick("Ajouter une clé", "Add key", "Añadir clave", "Schlüssel hinzufügen", "Dodaj klucz")}
              </button>
            </div>
          )}
        </div>

        <div className={section}>
          <span className={label}>{pick("Autre image", "Other image", "Otra imagen", "Anderes Bild", "Inny obraz")}</span>
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[240px]">
              <Link2 className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter" && urlOk) void set(url.trim());
                }}
                placeholder="https://…/image.png"
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-black/40 text-sm text-white placeholder:text-white/25 focus:outline-none focus:bg-black/60"
              />
            </div>
            <button type="button" disabled={!urlOk} onClick={() => void set(url.trim())} className="h-9 px-4 rounded-xl bg-white text-zinc-950 text-xs font-bold hover:bg-zinc-200 disabled:opacity-40 transition">
              {pick("Appliquer", "Apply", "Aplicar", "Übernehmen", "Zastosuj")}
            </button>
            <button type="button" onClick={() => void pickFile()} className="h-9 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white/80 inline-flex items-center gap-1.5 transition">
              <FolderOpen className="w-3.5 h-3.5" />
              {pick("Fichier…", "File…", "Archivo…", "Datei…", "Plik…")}
            </button>
          </div>
          {urlOk && (
            <img
              src={resolveImageSrc(url.trim())}
              alt=""
              className={`rounded-xl bg-zinc-900 ${kind === "cover" ? "w-28 aspect-[2/3] object-cover" : kind === "logo" ? "w-56 aspect-[2/1] object-contain p-3" : "w-80 aspect-[96/31] object-cover"}`}
              onError={(e) => (e.currentTarget.style.opacity = "0.2")}
            />
          )}
        </div>
      </div>
    );
  }

  /** Lives in Settings → Plugins, under the plugin's switch. */
  function CoversSettings() {
    const { pick } = useI18n();
    const state = kuro.launcher.useState();
    const [apiKey, setApiKey] = useState(readKey);
    const keyRef = useRef<HTMLDivElement>(null);
    const [query, setQuery] = useState("");
    const [customOnly, setCustomOnly] = useState(false);
    const [selectedId, setSelectedId] = useState<string | null>(() => state.selectedGame?.id ?? null);

    const isCustom = (id: string) => Boolean(state.customCovers[id] || state.customHeroes[id]);
    const list = useMemo(() => {
      const q = query.trim().toLowerCase();
      return [...state.games]
        .filter((g) => (!q || g.name.toLowerCase().includes(q)) && (!customOnly || isCustom(g.id)))
        .sort((a, b) => a.name.localeCompare(b.name));
    }, [state.games, state.customCovers, state.customHeroes, query, customOnly]);
    const game = state.games.find((g) => g.id === selectedId) ?? list[0] ?? null;
    const customCount = state.games.filter((g) => isCustom(g.id)).length;

    return (
      <div className="flex flex-col gap-6">
      <div ref={keyRef}>
        <ApiKeyField onSaved={setApiKey} />
      </div>
      <div className="border-t border-white/10 pt-5 flex gap-6 items-start">
        <aside className="w-64 shrink-0 flex flex-col gap-3 h-[600px]">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.stopPropagation()}
              placeholder={pick("Rechercher...", "Search...", "Buscar...", "Suchen...", "Szukaj...")}
              className="w-full h-9 pl-8 pr-3 rounded-xl bg-white/[0.06] text-sm text-white placeholder:text-white/35 focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={() => setCustomOnly((v) => !v)}
            className={`self-start h-7 px-3 rounded-full text-[11px] font-semibold transition ${customOnly ? "bg-accent text-zinc-950" : "bg-white/[0.06] text-white/60 hover:text-white"}`}
          >
            {pick("Personnalisés", "Customized", "Personalizados", "Angepasst", "Zmienione")} <span className="tabular-nums opacity-60">{customCount}</span>
          </button>
          <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar flex flex-col gap-0.5">
            {list.map((g) => (
              <button
                key={g.id}
                type="button"
                data-pad-card
                onClick={() => setSelectedId(g.id)}
                className={`flex items-center gap-3 px-2 py-1.5 rounded-xl text-left transition ${
                  game?.id === g.id ? "bg-white/[0.12] text-white" : "text-white/65 hover:text-white hover:bg-white/[0.05]"
                }`}
              >
                <span className="relative w-8 aspect-[2/3] rounded-md overflow-hidden bg-zinc-900 shrink-0">
                  <GameCover game={g} />
                </span>
                <span className="flex-1 min-w-0 truncate text-sm">{g.name}</span>
                {isCustom(g.id) && <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" />}
              </button>
            ))}
            {list.length === 0 && (
              <div className="flex items-center gap-2 px-2 py-4 text-xs text-white/40">
                <ImageOff className="w-4 h-4" />
                {pick("Aucun jeu", "No games", "Ningún juego", "Keine Spiele", "Brak gier")}
              </div>
            )}
          </div>
        </aside>
        <div className="flex-1 min-w-0">
          {game && (
            <GameEditor
              key={game.id}
              game={game}
              apiKey={apiKey}
              onNeedKey={() => keyRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })}
            />
          )}
        </div>
      </div>
      </div>
    );
  }

  kuro.registerSettings(CoversSettings);

  /** The same editor for one game, opened from its page (no trip to Settings). */
  function SingleGameEditor({ game }: { game: Game }) {
    const [apiKey, setApiKey] = useState(readKey);
    const [askKey, setAskKey] = useState(false);
    return (
      <div className="flex flex-col gap-5">
        {(askKey || !apiKey) && <ApiKeyField onSaved={(k) => { setApiKey(k); setAskKey(false); }} />}
        <GameEditor game={game} apiKey={apiKey} onNeedKey={() => setAskKey(true)} />
      </div>
    );
  }
  gameImageEditor = SingleGameEditor;
  kuro.onDispose(() => {
    if (gameImageEditor === SingleGameEditor) gameImageEditor = null;
  });
}

/** Set while the plugin is on: the game page shows it in a "Customize" window. */
export let gameImageEditor: ((props: { game: Game }) => JSX.Element) | null = null;

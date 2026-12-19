import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Download, ExternalLink, HardDrive, Loader2, Play, Search } from "lucide-react";
import type { Game } from "../types";
import { api, formatSize, type DownloadItem, type SteamLibrary } from "../lib/tauri";
import { OVERLAY_FADE } from "../lib/overlayMotion";
import { useI18n } from "../lib/i18n";
import { GameCover } from "./GameCover";

const CDN = "https://cdn.cloudflare.steamstatic.com/steam/apps";

/** Bytes per second from the last samples of each download (smoothed). */
function useSpeeds(items: DownloadItem[]) {
  const samples = useRef(new Map<string, { t: number; bytes: number; speed: number }>());
  return useMemo(() => {
    const now = Date.now();
    const out = new Map<string, number>();
    for (const d of items) {
      const prev = samples.current.get(d.id);
      let speed = prev?.speed ?? 0;
      if (prev && d.bytes_done >= prev.bytes && now > prev.t) {
        const instant = ((d.bytes_done - prev.bytes) * 1000) / (now - prev.t);
        speed = prev.speed ? prev.speed * 0.6 + instant * 0.4 : instant;
      }
      if (d.state !== "downloading" && d.state !== "installing") speed = 0;
      samples.current.set(d.id, { t: now, bytes: d.bytes_done, speed });
      out.set(d.id, speed);
    }
    return out;
  }, [items]);
}

function duration(secs: number): string {
  if (!Number.isFinite(secs) || secs <= 0) return "";
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  return h > 0 ? `${h} h ${m} min` : m > 0 ? `${m} min` : `${Math.ceil(secs)} s`;
}

/** All downloads and updates across stores, plus installing Steam games. */
export function DownloadsView({
  games,
  onClose,
  onPlay,
  onOpenDetails,
}: {
  games: Game[];
  onClose: () => void;
  onPlay?: (g: Game) => void;
  onOpenDetails?: (g: Game) => void;
}) {
  const { pick } = useI18n();
  const [items, setItems] = useState<DownloadItem[] | null>(null);
  const [finished, setFinished] = useState<DownloadItem[]>([]);
  const [uninstalled, setUninstalled] = useState<Game[] | null>(null);
  const [query, setQuery] = useState("");
  const [shelf, setShelf] = useState<"all" | "missing" | "installed">("all");
  const [shown, setShown] = useState(60);
  const [libraries, setLibraries] = useState<SteamLibrary[]>([]);
  const [library, setLibrary] = useState("");
  // Downloads Kuro asked Steam to start, until Steam picks them up.
  const [starting, setStarting] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null);
  const previous = useRef<Map<string, DownloadItem>>(new Map());
  const speeds = useSpeeds(items ?? []);

  // Live progress: fast refresh while the page is open.
  useEffect(() => {
    let alive = true;
    const tick = () =>
      void api
        .getDownloads()
        .then((list) => {
          if (!alive) return;
          // Gone from the list after downloading = finished this session.
          const ids = new Set(list.map((d) => d.id));
          const done = [...previous.current.values()].filter(
            (d) => !ids.has(d.id) && (d.state === "downloading" || d.state === "installing" || d.state === "verifying")
          );
          if (done.length) setFinished((f) => [...done, ...f].slice(0, 10));
          previous.current = new Map(list.map((d) => [d.id, d]));
          // Unchanged (nothing downloading): no re-render of the page.
          setItems((prev) => (JSON.stringify(prev) === JSON.stringify(list) ? prev : list));
        })
        .catch(() => alive && setItems([]));
    tick();
    const t = window.setInterval(() => {
      if (!document.hidden) tick();
    }, 1500);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, []);

  useEffect(() => {
    void api.getUninstalledSteamGames().then(setUninstalled).catch(() => setUninstalled([]));
    void api
      .getSteamLibraries()
      .then((libs) => {
        setLibraries(libs);
        setLibrary((cur) => cur || libs[0]?.path || "");
      })
      .catch(() => {});
  }, []);

  // Steam took over: the download shows up as active.
  useEffect(() => {
    if (!items || starting.size === 0) return;
    const picked = items.filter((d) => starting.has(d.id) && (d.state === "downloading" || d.state === "installing"));
    if (picked.length) {
      setStarting((s) => new Set([...s].filter((id) => !picked.some((d) => d.id === id))));
      setNotice(null);
    }
  }, [items, starting]);

  const restartNotice = pick(
    "Steam redémarre en arrière-plan pour lancer le téléchargement (environ 20 s).",
    "Steam is restarting in the background to start the download (about 20 s).",
    "Steam se reinicia en segundo plano para iniciar la descarga (unos 20 s).",
    "Steam startet im Hintergrund neu, um den Download zu beginnen (etwa 20 s).",
    "Steam uruchamia się ponownie w tle, aby rozpocząć pobieranie (ok. 20 s)."
  );

  const startInstall = async (g: Game) => {
    const appid = g.appid ?? g.id;
    setStarting((s) => new Set(s).add(appid));
    try {
      await api.startSteamDownload(appid, g.name, library);
      setUninstalled((list) => list?.filter((x) => x.id !== g.id) ?? list);
      setNotice({ text: restartNotice, error: false });
    } catch (e) {
      setStarting((s) => new Set([...s].filter((id) => id !== appid)));
      setNotice({ text: String(e), error: true });
    }
  };

  const resume = async (d: DownloadItem) => {
    if (d.source !== "steam") {
      void api.openStoreDownloads(d.source).catch(() => {});
      return;
    }
    setStarting((s) => new Set(s).add(d.id));
    try {
      await api.resumeSteamDownload(d.appid);
      setNotice({ text: restartNotice, error: false });
    } catch (e) {
      setStarting((s) => new Set([...s].filter((id) => id !== d.id)));
      setNotice({ text: String(e), error: true });
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const byId = useMemo(() => new Map(games.map((g) => [g.id, g])), [games]);
  const active = (items ?? []).filter((d) => d.state === "downloading" || d.state === "installing" || d.state === "verifying");
  const waiting = (items ?? []).filter((d) => !active.includes(d));
  // The whole Steam library: installed games from the library, the rest from Steam's files.
  const steamInstalled = useMemo(() => games.filter((g) => g.source === "steam"), [games]);
  const steamLibrary = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = [
      ...(shelf === "installed" ? [] : (uninstalled ?? []).map((g) => ({ game: g, installed: false }))),
      ...(shelf === "missing" ? [] : steamInstalled.map((g) => ({ game: g, installed: true }))),
    ];
    return list
      .filter((x) => !q || x.game.name.toLowerCase().includes(q))
      .sort((a, b) => a.game.name.localeCompare(b.game.name, undefined, { sensitivity: "base" }));
  }, [uninstalled, steamInstalled, shelf, query]);
  const busyIds = useMemo(() => new Set((items ?? []).map((d) => d.appid)), [items]);

  const stateLabel = (d: DownloadItem) => {
    switch (d.state) {
      case "downloading":
        return d.is_update ? pick("Mise à jour", "Updating", "Actualizando", "Aktualisierung", "Aktualizacja") : pick("Téléchargement", "Downloading", "Descargando", "Download", "Pobieranie");
      case "installing":
        return pick("Installation", "Installing", "Instalando", "Installation", "Instalacja");
      case "verifying":
        return pick("Vérification", "Verifying", "Verificando", "Überprüfung", "Weryfikacja");
      case "paused":
        return pick("En pause", "Paused", "En pausa", "Pausiert", "Wstrzymane");
      case "error":
        return pick("Erreur", "Error", "Error", "Fehler", "Błąd");
      default:
        return d.is_update ? pick("Mise à jour en attente", "Update queued", "Actualización en cola", "Update in Warteschlange", "Aktualizacja w kolejce") : pick("En attente", "Queued", "En cola", "In Warteschlange", "W kolejce");
    }
  };

  const cover = (d: DownloadItem) => {
    const g = byId.get(d.id);
    if (g) return <GameCover game={g} />;
    return d.source === "steam" ? (
      <img src={`${CDN}/${d.appid}/library_600x900.jpg`} alt="" className="absolute inset-0 w-full h-full object-cover" onError={(e) => (e.currentTarget.style.display = "none")} />
    ) : null;
  };

  const row = (d: DownloadItem, big: boolean) => {
    const pct = d.bytes_total > 0 ? Math.min(100, (d.bytes_done / d.bytes_total) * 100) : 0;
    const speed = speeds.get(d.id) ?? 0;
    const eta = speed > 0 ? (d.bytes_total - d.bytes_done) / speed : 0;
    const waitingState = d.state === "paused" || d.state === "queued" || d.state === "error";
    const isStarting = starting.has(d.id);
    return (
      <div key={d.id} className={`flex items-center gap-4 rounded-2xl bg-zinc-900 ${big ? "p-4" : "px-4 py-3"}`}>
        <div className={`relative shrink-0 overflow-hidden rounded-lg bg-zinc-800 ${big ? "w-16 aspect-[2/3]" : "w-10 aspect-[2/3]"}`}>{cover(d)}</div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-3">
            <span className={`font-semibold text-white truncate ${big ? "text-base" : "text-sm"}`}>{d.name}</span>
            <span className="text-xs text-white/50 shrink-0 tabular-nums">
              {d.bytes_total > 0 ? `${d.bytes_done > 0 ? formatSize(d.bytes_done) : "0 MB"} / ${formatSize(d.bytes_total)}` : ""}
            </span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className={`h-full rounded-full transition-[width] duration-700 ${d.state === "error" ? "bg-amber-400" : d.state === "paused" || d.state === "queued" ? "bg-white/40" : "bg-white"}`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-white/50">
            <span className={d.state === "error" ? "text-amber-300" : "text-white/70"}>
              {d.state === "error" && <AlertTriangle className="inline w-3.5 h-3.5 mr-1 -mt-0.5" />}
              {stateLabel(d)}
              {d.error_code ? ` (${pick("code", "code", "código", "Code", "kod")} ${d.error_code})` : ""}
            </span>
            <span className="tabular-nums">{pct.toFixed(pct < 10 ? 1 : 0)} %</span>
            {speed > 0 && <span className="tabular-nums">{formatSize(speed)}/s</span>}
            {eta > 0 && <span>{pick(`reste ${duration(eta)}`, `${duration(eta)} left`, `quedan ${duration(eta)}`, `noch ${duration(eta)}`, `zostało ${duration(eta)}`)}</span>}
            <span className="uppercase tracking-wide text-[10px] text-white/35">{d.source}</span>
          </div>
        </div>
        {waitingState && (
          <button
            type="button"
            disabled={isStarting}
            onClick={() => void resume(d)}
            className="h-9 px-3.5 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 inline-flex items-center gap-2 text-xs font-semibold shrink-0 disabled:opacity-60"
          >
            {isStarting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
            {isStarting
              ? pick("Démarrage…", "Starting…", "Iniciando…", "Startet…", "Uruchamianie…")
              : d.state === "error"
                ? pick("Réessayer", "Retry", "Reintentar", "Erneut", "Ponów")
                : pick("Reprendre", "Resume", "Reanudar", "Fortsetzen", "Wznów")}
          </button>
        )}
        <button
          type="button"
          onClick={() => void api.openStoreDownloads(d.source).catch(() => {})}
          title={pick("Ouvrir dans la boutique (pause, ordre de la file)", "Open in the store (pause, queue order)", "Abrir en la tienda", "Im Store öffnen", "Otwórz w sklepie")}
          className="h-9 w-9 rounded-full bg-white/[0.08] hover:bg-white/[0.14] inline-flex items-center justify-center text-white shrink-0"
        >
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  };

  return (
    <motion.section
      data-pad-scope
      variants={OVERLAY_FADE}
      initial="hidden"
      animate="shown"
      exit="leave"
      className="fixed inset-0 z-20 flex flex-col bg-zinc-950 pt-[84px] overflow-hidden"
    >
      <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar">
        <div className="w-full max-w-6xl mx-auto px-8 pb-12">
          <div className="pt-[4vh] pb-6">
            <h2 className="text-[2.6rem] font-extrabold leading-none tracking-tight text-white">
              {pick("Téléchargements", "Downloads", "Descargas", "Downloads", "Pobieranie")}
            </h2>
            <p className="mt-2 text-sm text-white/45">
              {pick(
                "Lancez, reprenez et suivez les téléchargements de toutes vos boutiques, en direct.",
                "Start, resume and follow downloads from all your stores, live.",
                "Inicia, reanuda y sigue las descargas de todas tus tiendas, en directo.",
                "Starte, setze fort und verfolge Downloads aller Stores, live.",
                "Uruchamiaj, wznawiaj i śledź pobieranie ze wszystkich sklepów na żywo."
              )}
            </p>
            {notice && (
              <div
                className={`mt-4 flex items-center gap-2 rounded-2xl px-4 py-3 text-sm ${
                  notice.error ? "bg-amber-400/10 text-amber-200" : "bg-zinc-900 text-white/80"
                }`}
              >
                {notice.error ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <Loader2 className="w-4 h-4 shrink-0 animate-spin" />}
                <span className="flex-1">{notice.text}</span>
                <button type="button" onClick={() => setNotice(null)} className="text-xs text-white/45 hover:text-white">
                  {pick("Fermer", "Dismiss", "Cerrar", "Schließen", "Zamknij")}
                </button>
              </div>
            )}
          </div>

          {items === null ? (
            <div className="flex items-center gap-2 text-sm text-white/45">
              <Loader2 className="w-4 h-4 animate-spin" />
              {pick("Analyse…", "Checking…", "Comprobando…", "Wird geprüft…", "Sprawdzanie…")}
            </div>
          ) : (
            <div className="flex flex-col gap-8">
              <section>
                <h3 className="mb-3 text-base font-semibold text-white/85">
                  {pick("En cours", "In progress", "En curso", "Läuft", "W toku")}
                  <span className="ml-2 text-sm text-white/35 tabular-nums">{active.length}</span>
                </h3>
                {active.length === 0 ? (
                  <p className="text-sm text-white/40">{pick("Aucun téléchargement en cours.", "Nothing downloading right now.", "No hay descargas en curso.", "Gerade keine Downloads.", "Brak aktywnych pobrań.")}</p>
                ) : (
                  <div className="flex flex-col gap-3">{active.map((d) => row(d, true))}</div>
                )}
              </section>

              {waiting.length > 0 && (
                <section>
                  <h3 className="mb-3 text-base font-semibold text-white/85">
                    {pick("En attente et en pause", "Queued and paused", "En cola y en pausa", "Wartend und pausiert", "W kolejce i wstrzymane")}
                    <span className="ml-2 text-sm text-white/35 tabular-nums">{waiting.length}</span>
                  </h3>
                  <div className="flex flex-col gap-2">{waiting.map((d) => row(d, false))}</div>
                </section>
              )}

              {finished.length > 0 && (
                <section>
                  <h3 className="mb-3 text-base font-semibold text-white/85">{pick("Terminés", "Finished", "Terminadas", "Fertig", "Zakończone")}</h3>
                  <div className="flex flex-col gap-2">
                    {finished.map((d) => (
                      <div key={d.id} className="flex items-center gap-3 rounded-2xl bg-zinc-900 px-4 py-3 text-sm text-white/80">
                        <CheckCircle2 className="w-4 h-4 text-white" />
                        <span className="truncate">{d.name}</span>
                        <span className="ml-auto text-xs text-white/40">{formatSize(d.bytes_total)}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-white/85">
                    {pick("Ma bibliothèque Steam", "My Steam library", "Mi biblioteca de Steam", "Meine Steam-Bibliothek", "Moja biblioteka Steam")}
                    {uninstalled && <span className="ml-2 text-sm text-white/35 tabular-nums">{uninstalled.length + steamInstalled.length}</span>}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2">
                  <div className="flex h-9 rounded-full bg-zinc-900 p-1">
                    {(
                      [
                        ["all", pick("Tous", "All", "Todos", "Alle", "Wszystkie")],
                        ["missing", pick("Non installés", "Not installed", "No instalados", "Nicht installiert", "Niezainstalowane")],
                        ["installed", pick("Installés", "Installed", "Instalados", "Installiert", "Zainstalowane")],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          setShelf(key);
                          setShown(60);
                        }}
                        className={`px-3 rounded-full text-xs font-medium transition-colors ${shelf === key ? "bg-white text-zinc-950" : "text-white/60 hover:text-white"}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  {libraries.length > 0 && shelf !== "installed" && (
                    <label className="relative inline-flex items-center" title={pick("Dossier d'installation", "Install folder", "Carpeta de instalación", "Installationsordner", "Folder instalacji")}>
                      <HardDrive className="w-3.5 h-3.5 text-white/40 absolute left-3 pointer-events-none" />
                      <select
                        value={library}
                        onChange={(e) => setLibrary(e.target.value)}
                        className="h-9 max-w-[320px] pl-8 pr-3 rounded-full bg-zinc-900 text-sm text-white focus:outline-none appearance-none cursor-pointer truncate"
                      >
                        {libraries.map((l) => (
                          <option key={l.path} value={l.path} className="bg-zinc-900">
                            {l.path} · {pick(`${formatSize(l.free_bytes)} libres`, `${formatSize(l.free_bytes)} free`, `${formatSize(l.free_bytes)} libres`, `${formatSize(l.free_bytes)} frei`, `${formatSize(l.free_bytes)} wolne`)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={query}
                      onChange={(e) => {
                        setQuery(e.target.value);
                        setShown(60);
                      }}
                      placeholder={pick("Rechercher…", "Search…", "Buscar…", "Suchen…", "Szukaj…")}
                      className="w-56 h-9 pl-8 pr-3 rounded-full bg-zinc-900 text-sm text-white placeholder:text-white/35 focus:outline-none"
                    />
                  </div>
                  </div>
                </div>
                {uninstalled === null ? (
                  <p className="text-sm text-white/40">{pick("Chargement…", "Loading…", "Cargando…", "Wird geladen…", "Wczytywanie…")}</p>
                ) : steamLibrary.length === 0 ? (
                  <p className="text-sm text-white/40">{pick("Aucun jeu.", "No games.", "No hay juegos.", "Keine Spiele.", "Brak gier.")}</p>
                ) : (
                  <>
                    <div className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">
                      {steamLibrary.slice(0, shown).map(({ game: g, installed }) => {
                        const appid = g.appid ?? g.id;
                        const busy = starting.has(appid) || busyIds.has(appid);
                        return (
                          <div key={`${installed ? "i" : "u"}_${g.id}`} className="group min-w-0">
                            <div className="relative aspect-[2/3] rounded-xl overflow-hidden bg-zinc-900">
                              <div className={installed ? "" : "absolute inset-0 grayscale-[0.6] opacity-70 group-hover:grayscale-0 group-hover:opacity-100 transition"}>
                                <GameCover game={g} />
                              </div>
                              {installed && (
                                <span className="absolute top-2 left-2 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-white">
                                  {pick("Installé", "Installed", "Instalado", "Installiert", "Zainstalowana")}
                                </span>
                              )}
                              <div className="absolute inset-x-0 bottom-0 p-2 pt-8 flex justify-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity bg-gradient-to-t from-black/80 to-transparent">
                                {installed ? (
                                  <div className="flex gap-1.5">
                                    {onPlay && (
                                      <button
                                        type="button"
                                        onClick={() => onPlay(g)}
                                        className="h-8 px-3 rounded-full bg-white text-zinc-950 inline-flex items-center gap-1.5 text-xs font-semibold hover:bg-zinc-200"
                                      >
                                        <Play className="w-3.5 h-3.5 fill-current" />
                                        {pick("Jouer", "Play", "Jugar", "Spielen", "Graj")}
                                      </button>
                                    )}
                                    {onOpenDetails && (
                                      <button
                                        type="button"
                                        onClick={() => onOpenDetails(g)}
                                        className="h-8 px-3 rounded-full bg-white/15 text-white text-xs font-medium hover:bg-white/25"
                                      >
                                        {pick("Détails", "Details", "Detalles", "Details", "Szczegóły")}
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void (library ? startInstall(g) : api.installSteamGame(appid).catch(() => {}))}
                                    className="h-8 px-3 rounded-full bg-white text-zinc-950 inline-flex items-center gap-1.5 text-xs font-semibold hover:bg-zinc-200 disabled:opacity-60"
                                  >
                                    {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                                    {busy ? pick("En cours", "Starting", "En curso", "Läuft", "W toku") : pick("Télécharger", "Download", "Descargar", "Herunterladen", "Pobierz")}
                                  </button>
                                )}
                              </div>
                            </div>
                            <div className="mt-1.5 flex items-baseline justify-between gap-2">
                              <span className={`text-sm truncate ${installed ? "text-white/90" : "text-white/60"}`}>{g.name}</span>
                              {installed && g.size_on_disk > 0 && <span className="text-[11px] text-white/35 shrink-0 tabular-nums">{formatSize(g.size_on_disk)}</span>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                    {steamLibrary.length > shown && (
                      <div className="mt-5 flex justify-center">
                        <button
                          type="button"
                          onClick={() => setShown((n) => n + 60)}
                          className="h-9 px-4 rounded-full bg-zinc-900 hover:bg-zinc-800 text-sm text-white/80"
                        >
                          {pick("Afficher plus", "Show more", "Mostrar más", "Mehr anzeigen", "Pokaż więcej")}
                          <span className="ml-2 text-white/40 tabular-nums">{steamLibrary.length - shown}</span>
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </motion.section>
  );
}

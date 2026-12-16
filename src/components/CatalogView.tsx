import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, Download, ExternalLink, Gift, Loader2, Play, Search, X } from "lucide-react";
import type { Game } from "../types";
import { api, type CatalogHome, type CatalogItem, type CatalogOffer } from "../lib/tauri";
import { OVERLAY_FADE } from "../lib/overlayMotion";
import { useI18n } from "../lib/i18n";

const CDN = "https://cdn.cloudflare.steamstatic.com/steam/apps";

/** Steam tag ids for the genre chips. */
const GENRES: { tag: number | null; fr: string; en: string }[] = [
  { tag: null, fr: "Tous", en: "All" },
  { tag: 19, fr: "Action", en: "Action" },
  { tag: 21, fr: "Aventure", en: "Adventure" },
  { tag: 122, fr: "RPG", en: "RPG" },
  { tag: 1663, fr: "FPS", en: "FPS" },
  { tag: 1695, fr: "Monde ouvert", en: "Open world" },
  { tag: 9, fr: "Stratégie", en: "Strategy" },
  { tag: 599, fr: "Simulation", en: "Simulation" },
  { tag: 1667, fr: "Horreur", en: "Horror" },
  { tag: 699, fr: "Course", en: "Racing" },
  { tag: 701, fr: "Sport", en: "Sports" },
  { tag: 1685, fr: "Coop", en: "Co-op" },
  { tag: 492, fr: "Indé", en: "Indie" },
  { tag: 113, fr: "Free to Play", en: "Free to Play" },
];

type Sort = "topsellers" | "popularnew" | "popularcomingsoon";

const SOURCE_LABEL: Record<string, string> = {
  riot: "Riot Games",
  battlenet: "Battle.net",
  hoyo: "HoYoverse",
  recomp: "Recomp",
  rockstar: "Rockstar",
  kurogames: "Kuro Games",
  retrac: "Retrac",
};

/** Every launcher whose whole catalog can be browsed. */
const BROWSE_STORES: { id: string; label: string }[] = [
  { id: "steam", label: "Steam" },
  { id: "epic", label: "Epic Games" },
  { id: "gog", label: "GOG" },
  { id: "ubisoft", label: "Ubisoft" },
  { id: "battlenet", label: "Battle.net" },
  { id: "riot", label: "Riot Games" },
  { id: "rockstar", label: "Rockstar" },
  { id: "hoyo", label: "HoYoverse" },
  { id: "kurogames", label: "Kuro Games" },
  { id: "recomp", label: "Recomps" },
  { id: "retrac", label: "Retrac" },
];

/** https pages open in the browser; launcher links (battlenet://…) in the launcher. */
export function openOffer(url: string) {
  return url.startsWith("https://") ? api.openLink(url) : api.openStoreUri(url);
}

function norm(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function bestOffer(item: CatalogItem): CatalogOffer | null {
  const priced = item.offers.filter((o) => o.price >= 0);
  if (priced.length === 0) return item.offers[0] ?? null;
  return priced.reduce((a, b) => (b.price < a.price ? b : a));
}

/** Portrait cover: Steam's library art, else the store image on a blurred backdrop. */
function CatalogCover({ item }: { item: CatalogItem }) {
  const sources = useMemo(
    () =>
      [
        item.steam_appid ? `${CDN}/${item.steam_appid}/library_600x900.jpg` : null,
        item.steam_appid ? `${CDN}/${item.steam_appid}/header.jpg` : null,
        item.image || null,
      ].filter((s): s is string => !!s),
    [item]
  );
  const [idx, setIdx] = useState(0);
  const src = sources[idx];
  if (!src)
    return (
      <div className="absolute inset-0 bg-gradient-to-br from-zinc-700 to-zinc-900 flex items-center justify-center p-3 text-center">
        <span className="text-base font-bold text-white/80 leading-tight">{item.title}</span>
      </div>
    );
  if (idx === 0 && item.steam_appid) {
    return <img src={src} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover" onError={() => setIdx((i) => i + 1)} />;
  }
  return (
    <>
      <img src={src} alt="" aria-hidden className="absolute inset-0 w-full h-full object-cover blur-xl scale-125 opacity-60" />
      <img src={src} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-contain" onError={() => setIdx((i) => i + 1)} />
    </>
  );
}

/** The whole store catalog: every store, owned or not, launcher installed or not. */
export function CatalogView({
  games,
  onClose,
  onPlay,
  onOpenDownloads,
}: {
  games: Game[];
  onClose: () => void;
  onPlay: (g: Game) => void;
  onOpenDownloads: () => void;
}) {
  const { pick, lang } = useI18n();
  const fr = lang === "fr";
  const [home, setHome] = useState<CatalogHome | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CatalogItem[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [sort, setSort] = useState<Sort>("topsellers");
  const [store, setStore] = useState("steam");
  const steamBrowse = store === "steam";
  const [tag, setTag] = useState<number | null>(null);
  const [browse, setBrowse] = useState<CatalogItem[]>([]);
  const [page, setPage] = useState(0);
  const [browseLoading, setBrowseLoading] = useState(false);
  const [browseEnd, setBrowseEnd] = useState(false);
  const [ownedSteam, setOwnedSteam] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<CatalogItem | null>(null);
  const [recompShelf, setRecompShelf] = useState<CatalogItem[]>([]);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void api
      .getCatalogHome()
      .then(setHome)
      .catch(() => setHome({ free: [], deals: [], top_sellers: [], new_releases: [], specials: [], launchers: [] }));
    void api
      .browseCatalog("recomp", null, 0)
      .then((r) => setRecompShelf(r.slice(0, 40)))
      .catch(() => {});
    void api
      .getUninstalledSteamGames()
      .then((list) => setOwnedSteam(new Set(list.map((g) => g.appid ?? g.id))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (open) setOpen(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, open]);

  // Search every store, debounced.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    let alive = true;
    const t = window.setTimeout(() => {
      void api
        .searchCatalog(q)
        .then((r) => alive && setResults(r))
        .catch(() => alive && setResults([]))
        .finally(() => alive && setSearching(false));
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query]);

  // Browse: a new sort or genre starts again from the first page.
  useEffect(() => {
    setBrowse([]);
    setPage(0);
    setBrowseEnd(false);
  }, [sort, tag, store]);

  useEffect(() => {
    let alive = true;
    setBrowseLoading(true);
    void api
      .browseCatalog(steamBrowse ? sort : store, steamBrowse ? tag : null, page)
      .then((items) => {
        if (!alive) return;
        if (items.length === 0) setBrowseEnd(true);
        setBrowse((prev) => {
          const seen = new Set(prev.map((i) => i.id));
          return [...prev, ...items.filter((i) => !seen.has(i.id))];
        });
      })
      .catch(() => alive && setBrowseEnd(true))
      .finally(() => alive && setBrowseLoading(false));
    return () => {
      alive = false;
    };
  }, [sort, tag, page, store, steamBrowse]);

  // Endless scroll: load the next page when the end of the grid shows up.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || results) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting && !browseLoading && !browseEnd) setPage((p) => p + 1);
    }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [browseLoading, browseEnd, results]);

  const installedBySteam = useMemo(() => {
    const m = new Map<string, Game>();
    for (const g of games) if (g.source === "steam" && g.appid) m.set(g.appid, g);
    return m;
  }, [games]);
  const installedByTitle = useMemo(() => new Map(games.map((g) => [norm(g.name), g])), [games]);

  const installedGame = (item: CatalogItem): Game | null =>
    (item.steam_appid ? installedBySteam.get(item.steam_appid) : undefined) ?? installedByTitle.get(norm(item.title)) ?? null;
  const ownsOnSteam = (item: CatalogItem) => !!item.steam_appid && ownedSteam.has(item.steam_appid);

  const price = (o: CatalogOffer | null) => {
    if (!o || o.price < 0) return null;
    if (o.price === 0) return pick("Gratuit", "Free", "Gratis", "Kostenlos", "Darmowe");
    try {
      return new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { style: "currency", currency: o.currency || "EUR" }).format(o.price);
    } catch {
      return `${o.price.toFixed(2)} ${o.currency}`;
    }
  };

  const card = (item: CatalogItem, size: "shelf" | "grid") => {
    const best = bestOffer(item);
    const installed = installedGame(item);
    const owned = !installed && ownsOnSteam(item);
    const p = price(best);
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setOpen(item)}
        className={`group text-left min-w-0 ${size === "shelf" ? "w-[156px] shrink-0" : ""}`}
      >
        <div className="relative aspect-[2/3] rounded-xl overflow-hidden bg-zinc-900 transition-transform duration-200 group-hover:-translate-y-1">
          <CatalogCover item={item} />
          {(installed || owned) && (
            <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-white">
              <Check className="w-3 h-3" />
              {installed ? pick("Installé", "Installed", "Instalado", "Installiert", "Zainstalowana") : pick("Possédé", "Owned", "En propiedad", "Im Besitz", "Posiadana")}
            </span>
          )}
          {best && best.discount > 0 && best.price > 0 && (
            <span className="absolute top-2 right-2 rounded-md bg-white px-1.5 py-0.5 text-[11px] font-bold text-zinc-950 tabular-nums">-{best.discount}%</span>
          )}
          {item.source && (
            <span className="absolute bottom-2 left-2 rounded-full bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-white/90">
              {SOURCE_LABEL[item.source] ?? item.source}
            </span>
          )}
        </div>
        <div className="mt-1.5 text-sm text-white/90 truncate">{item.title}</div>
        {item.subtitle && item.subtitle !== item.title ? (
          <div className="text-xs text-white/45 truncate">{item.subtitle}</div>
        ) : (
          <div className="flex items-center gap-1.5 text-xs text-white/45 min-w-0">
            {p && <span className={best?.price === 0 ? "text-white font-semibold" : "text-white/80 tabular-nums"}>{p}</span>}
            {best && !item.source && <span className="truncate">{best.store}</span>}
          </div>
        )}
      </button>
    );
  };

  const shelf = (title: string, items: CatalogItem[] | undefined, icon?: React.ReactNode) =>
    items && items.length > 0 ? (
      <section>
        <h3 className="mb-3 flex items-center gap-2 text-base font-semibold text-white/85">
          {icon}
          {title}
          <span className="text-sm text-white/35 tabular-nums">{items.length}</span>
        </h3>
        <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2 -mx-1 px-1">{items.map((i) => card(i, "shelf"))}</div>
      </section>
    ) : null;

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
        <div className="w-full max-w-7xl mx-auto px-8 pb-16">
          <div className="pt-[4vh] pb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 className="text-[2.6rem] font-extrabold leading-none tracking-tight text-white">
                {pick("Catalogue", "Store", "Catálogo", "Katalog", "Katalog")}
              </h2>
              <p className="mt-2 text-sm text-white/45 max-w-xl">
                {pick(
                  "Tous les jeux de toutes les boutiques : Steam, Epic, GOG, Ubisoft, Fanatical… même sans leur launcher installé.",
                  "Every game from every store: Steam, Epic, GOG, Ubisoft, Fanatical… even without their launcher installed.",
                  "Todos los juegos de todas las tiendas: Steam, Epic, GOG, Ubisoft, Fanatical… incluso sin su launcher.",
                  "Alle Spiele aller Stores: Steam, Epic, GOG, Ubisoft, Fanatical… auch ohne installierten Launcher.",
                  "Wszystkie gry ze wszystkich sklepów: Steam, Epic, GOG, Ubisoft, Fanatical… nawet bez ich launchera."
                )}
              </p>
            </div>
            <div className="relative w-full max-w-md">
              <Search className="w-4 h-4 text-white/40 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={pick("Rechercher dans toutes les boutiques…", "Search every store…", "Buscar en todas las tiendas…", "Alle Stores durchsuchen…", "Szukaj we wszystkich sklepach…")}
                className="w-full h-11 pl-11 pr-10 rounded-full bg-zinc-900 text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-1 focus:ring-white/20"
              />
              {searching && <Loader2 className="w-4 h-4 text-white/40 absolute right-4 top-1/2 -translate-y-1/2 animate-spin" />}
            </div>
          </div>

          {results ? (
            results.length === 0 && !searching ? (
              <p className="text-sm text-white/40">{pick("Aucun résultat.", "No results.", "Sin resultados.", "Keine Ergebnisse.", "Brak wyników.")}</p>
            ) : (
              <div className="grid gap-x-4 gap-y-5 grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">{results.map((i) => card(i, "grid"))}</div>
            )
          ) : (
            <div className="flex flex-col gap-9">
              {home === null && (
                <div className="flex items-center gap-2 text-sm text-white/45">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {pick("Chargement du catalogue…", "Loading the store…", "Cargando el catálogo…", "Katalog wird geladen…", "Wczytywanie katalogu…")}
                </div>
              )}
              {shelf(pick("Gratuit en ce moment", "Free right now", "Gratis ahora", "Gerade kostenlos", "Teraz za darmo"), home?.free, <Gift className="w-4 h-4" />)}
              {shelf(pick("Riot, Battle.net et HoYoverse", "Riot, Battle.net and HoYoverse", "Riot, Battle.net y HoYoverse", "Riot, Battle.net und HoYoverse", "Riot, Battle.net i HoYoverse"), home?.launchers)}
              {shelf(pick("Recomps et portages PC (gratuits)", "Recomps and PC ports (free)", "Recomps y ports para PC (gratis)", "Recomps und PC-Ports (kostenlos)", "Rekompilacje i porty PC (darmowe)"), recompShelf)}
              {shelf(pick("Meilleures promos, toutes boutiques", "Best deals, every store", "Mejores ofertas, todas las tiendas", "Beste Angebote, alle Stores", "Najlepsze okazje, wszystkie sklepy"), home?.deals)}
              {shelf(pick("Meilleures ventes", "Top sellers", "Más vendidos", "Bestseller", "Bestsellery"), home?.top_sellers)}
              {shelf(pick("Promos Steam", "Steam specials", "Ofertas de Steam", "Steam-Angebote", "Promocje Steam"), home?.specials)}
              {shelf(pick("Nouveautés", "New releases", "Novedades", "Neuheiten", "Nowości"), home?.new_releases)}

              <section>
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-base font-semibold text-white/85">{pick("Tout parcourir", "Browse everything", "Explorar todo", "Alles durchsuchen", "Przeglądaj wszystko")}</h3>
                  <div className={`flex h-9 rounded-full bg-zinc-900 p-1 ${steamBrowse ? "" : "hidden"}`}>
                    {(
                      [
                        ["topsellers", pick("Populaires", "Popular", "Populares", "Beliebt", "Popularne")],
                        ["popularnew", pick("Nouveaux", "New", "Nuevos", "Neu", "Nowe")],
                        ["popularcomingsoon", pick("À venir", "Upcoming", "Próximamente", "Demnächst", "Wkrótce")],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setSort(key)}
                        className={`px-3 rounded-full text-xs font-medium transition-colors ${sort === key ? "bg-white text-zinc-950" : "text-white/60 hover:text-white"}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                {/* Launcher: each one's whole catalog. */}
                <div className="mb-3 flex gap-2 overflow-x-auto no-scrollbar">
                  {BROWSE_STORES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setStore(s.id)}
                      className={`h-9 px-4 shrink-0 rounded-full text-sm font-semibold transition-colors ${store === s.id ? "bg-white text-zinc-950" : "bg-zinc-900 text-white/75 hover:bg-zinc-800 hover:text-white"}`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <div className={`mb-5 flex flex-wrap gap-2 ${steamBrowse ? "" : "hidden"}`}>
                  {GENRES.map((g) => (
                    <button
                      key={g.tag ?? "all"}
                      type="button"
                      onClick={() => setTag(g.tag)}
                      className={`h-8 px-3.5 rounded-full text-xs font-medium transition-colors ${tag === g.tag ? "bg-white text-zinc-950" : "bg-zinc-900 text-white/70 hover:bg-zinc-800 hover:text-white"}`}
                    >
                      {fr ? g.fr : g.en}
                    </button>
                  ))}
                </div>
                <div className="grid gap-x-4 gap-y-5 grid-cols-[repeat(auto-fill,minmax(150px,1fr))]">{browse.map((i) => card(i, "grid"))}</div>
                <div ref={sentinel} className="h-16 flex items-center justify-center">
                  {browseLoading && <Loader2 className="w-5 h-5 text-white/40 animate-spin" />}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>

      <AnimatePresence>
        {open && (
          <CatalogDetails
            key={open.id}
            item={open}
            installed={installedGame(open)}
            owned={ownsOnSteam(open)}
            price={price}
            onClose={() => setOpen(null)}
            onPlay={onPlay}
            onOpenDownloads={onOpenDownloads}
          />
        )}
      </AnimatePresence>
    </motion.section>
  );
}

function CatalogDetails({
  item,
  installed,
  owned,
  price,
  onClose,
  onPlay,
  onOpenDownloads,
}: {
  item: CatalogItem;
  installed: Game | null;
  owned: boolean;
  price: (o: CatalogOffer | null) => string | null;
  onClose: () => void;
  onPlay: (g: Game) => void;
  onOpenDownloads: () => void;
}) {
  const { pick } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offers = [...item.offers].sort((a, b) => (a.price < 0 ? 1 : b.price < 0 ? -1 : a.price - b.price));
  const hero = item.steam_appid ? `${CDN}/${item.steam_appid}/header.jpg` : item.image;

  const download = async () => {
    if (!item.steam_appid) return;
    setBusy(true);
    setError(null);
    try {
      const libs = await api.getSteamLibraries().catch(() => []);
      if (libs[0]) await api.startSteamDownload(item.steam_appid, item.title, libs[0].path);
      else await api.installSteamGame(item.steam_appid);
      onOpenDownloads();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-40 bg-black/70 flex items-center justify-center p-6"
      onClick={onClose}
    >
      <motion.div
        initial={{ y: 16, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 16, opacity: 0 }}
        className="w-full max-w-xl max-h-full overflow-y-auto no-scrollbar rounded-2xl bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative aspect-[460/215] bg-zinc-800">
          {hero && <img src={hero} alt="" className="absolute inset-0 w-full h-full object-cover" />}
          <button
            type="button"
            onClick={onClose}
            className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/60 hover:bg-black/80 flex items-center justify-center text-white"
            aria-label={pick("Fermer", "Close", "Cerrar", "Schließen", "Zamknij")}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5">
          <h3 className="text-xl font-bold text-white">{item.title}</h3>
          {item.subtitle && item.subtitle !== item.title && <p className="mt-0.5 text-sm text-white/55">{item.subtitle}</p>}
          {item.note && <p className="mt-2 text-xs text-white/45">{item.note}</p>}

          <div className="mt-4 flex flex-wrap gap-2">
            {installed ? (
              <button
                type="button"
                onClick={() => {
                  onPlay(installed);
                  onClose();
                }}
                className="h-10 px-5 rounded-full bg-white text-zinc-950 inline-flex items-center gap-2 text-sm font-semibold hover:bg-zinc-200"
              >
                <Play className="w-4 h-4 fill-current" />
                {pick("Jouer", "Play", "Jugar", "Spielen", "Graj")}
              </button>
            ) : owned ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void download()}
                className="h-10 px-5 rounded-full bg-white text-zinc-950 inline-flex items-center gap-2 text-sm font-semibold hover:bg-zinc-200 disabled:opacity-60"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                {pick("Télécharger (déjà possédé)", "Download (already owned)", "Descargar (ya lo tienes)", "Herunterladen (im Besitz)", "Pobierz (posiadana)")}
              </button>
            ) : null}
          </div>
          {error && <p className="mt-2 text-xs text-amber-300">{error}</p>}

          <h4 className="mt-5 mb-2 text-sm font-semibold text-white/70">{pick("Où l'obtenir", "Where to get it", "Dónde conseguirlo", "Wo erhältlich", "Gdzie kupić")}</h4>
          <div className="flex flex-col gap-1.5">
            {offers.map((o, i) => {
              const p = price(o);
              return (
                <button
                  key={`${o.store}_${i}`}
                  type="button"
                  onClick={() => void openOffer(o.url).catch(() => {})}
                  className="flex items-center gap-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] px-3.5 py-2.5 text-left"
                >
                  <span className="text-sm text-white font-medium flex-1 truncate">{o.store}</span>
                  {o.discount > 0 && o.price > 0 && <span className="rounded-md bg-white px-1.5 py-0.5 text-[11px] font-bold text-zinc-950 tabular-nums">-{o.discount}%</span>}
                  {o.regular > o.price && o.price >= 0 && <span className="text-xs text-white/35 line-through tabular-nums">{price({ ...o, price: o.regular })}</span>}
                  {p && <span className="text-sm text-white tabular-nums">{p}</span>}
                  <ExternalLink className="w-3.5 h-3.5 text-white/40" />
                </button>
              );
            })}
          </div>
          {offers.some((o) => o.currency === "USD") && (
            <p className="mt-3 text-[11px] text-white/35">
              {pick(
                "Prix des autres boutiques en dollars US, via CheapShark. Le prix final s'affiche sur la boutique.",
                "Other stores' prices in US dollars, via CheapShark. The final price shows on the store.",
                "Precios de otras tiendas en dólares, vía CheapShark.",
                "Preise anderer Stores in US-Dollar, über CheapShark.",
                "Ceny innych sklepów w USD, przez CheapShark."
              )}
            </p>
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}

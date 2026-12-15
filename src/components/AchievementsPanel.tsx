import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Loader2, RefreshCw, Trophy } from "lucide-react";
import { api, resolveImageSrc, type AchievementOverviewGame } from "../lib/tauri";
import { useI18n } from "../lib/i18n";

const CALM: [number, number, number, number] = [0.16, 1, 0.3, 1];

type SortMode = "progress" | "recent" | "name";

/** Settings → Achievements: progress across Steam games, newest unlocks, per-game bars. */
export function AchievementsPanel() {
  const { pick, locale } = useI18n();
  const [games, setGames] = useState<AchievementOverviewGame[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [sort, setSort] = useState<SortMode>("progress");

  const load = async () => {
    setLoading(true);
    try {
      setGames(await api.getAchievementOverview(40));
    } catch {
      setGames([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const totals = useMemo(() => {
    const list = games ?? [];
    const unlocked = list.reduce((s, g) => s + g.unlocked, 0);
    const total = list.reduce((s, g) => s + g.total, 0);
    return {
      unlocked,
      total,
      percent: total ? Math.round((unlocked / total) * 100) : 0,
      perfect: list.filter((g) => g.total > 0 && g.unlocked === g.total).length,
    };
  }, [games]);

  const recent = useMemo(
    () =>
      (games ?? [])
        .flatMap((g) => g.recent.map((a) => ({ ...a, game: g.name })))
        .filter((a) => a.unlock_time)
        .sort((a, b) => (b.unlock_time ?? 0) - (a.unlock_time ?? 0))
        .slice(0, 6),
    [games]
  );

  const sorted = useMemo(() => {
    const list = [...(games ?? [])];
    if (sort === "name") list.sort((a, b) => a.name.localeCompare(b.name));
    else if (sort === "recent")
      list.sort((a, b) => (b.recent[0]?.unlock_time ?? 0) - (a.recent[0]?.unlock_time ?? 0));
    else list.sort((a, b) => b.percent - a.percent || b.unlocked - a.unlocked);
    return list;
  }, [games, sort]);

  const date = (unix?: number | null) =>
    unix ? new Date(unix * 1000).toLocaleDateString(locale, { day: "numeric", month: "short" }) : "";

  if (games === null) {
    return (
      <div className="h-64 flex items-center justify-center gap-2 text-sm text-white/50">
        <Loader2 className="w-4 h-4 animate-spin" />
        {pick("Lecture de vos succès Steam…", "Reading your Steam achievements…", "Leyendo tus logros de Steam…", "Steam-Erfolge werden gelesen…", "Wczytywanie osiągnięć Steam…")}
      </div>
    );
  }

  if (games.length === 0) {
    return (
      <div className="rounded-2xl bg-white/[0.04] p-8 text-center">
        <Trophy className="w-6 h-6 mx-auto text-white/35" />
        <p className="mt-3 text-sm font-medium text-white/80">
          {pick("Aucun succès trouvé", "No achievements found", "No se encontraron logros", "Keine Erfolge gefunden", "Nie znaleziono osiągnięć")}
        </p>
        <p className="mt-1 text-xs text-white/45 max-w-md mx-auto">
          {pick(
            "Kuro lit les succès enregistrés par Steam sur ce PC, même si votre profil est privé. Lancez un jeu Steam une fois pour qu'ils apparaissent.",
            "Kuro reads the achievements Steam stores on this PC, even with a private profile. Launch a Steam game once for them to show up.",
            "Kuro lee los logros que Steam guarda en este PC, incluso con un perfil privado. Abre un juego de Steam una vez para verlos.",
            "Kuro liest die Erfolge, die Steam auf diesem PC speichert, auch bei privatem Profil. Starte ein Steam-Spiel einmal, damit sie erscheinen.",
            "Kuro czyta osiągnięcia zapisane przez Steam na tym PC, nawet przy prywatnym profilu. Uruchom grę Steam raz, aby się pojawiły."
          )}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5 pb-6">
      <div className="rounded-2xl bg-white/[0.04] p-5">
        <div className="flex items-center justify-between gap-4">
          <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
            {pick("Succès", "Achievements", "Logros", "Erfolge", "Osiągnięcia")}
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-xs font-medium text-white/70 hover:text-white hover:bg-white/[0.08] transition disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            {pick("Actualiser", "Refresh", "Actualizar", "Aktualisieren", "Odśwież")}
          </button>
        </div>
        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
          <Stat label={pick("Débloqués", "Unlocked", "Desbloqueados", "Freigeschaltet", "Odblokowane")} value={`${totals.unlocked} / ${totals.total}`} />
          <Stat label={pick("Progression", "Completion", "Progreso", "Fortschritt", "Postęp")} value={`${totals.percent} %`} />
          <Stat label={pick("Jeux à 100 %", "Games at 100%", "Juegos al 100 %", "Spiele mit 100 %", "Gry na 100%")} value={String(totals.perfect)} />
          <Stat label={pick("Jeux suivis", "Games tracked", "Juegos seguidos", "Verfolgte Spiele", "Śledzone gry")} value={String(games.length)} />
        </div>
      </div>

      {recent.length > 0 && (
        <div>
          <div className="mb-2.5 text-xs font-medium text-white/45 uppercase tracking-wider">
            {pick("Derniers débloqués", "Latest unlocks", "Últimos desbloqueos", "Zuletzt freigeschaltet", "Ostatnio odblokowane")}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {recent.map((a) => (
              <div key={`${a.game}-${a.api_name}`} className="flex items-center gap-3 rounded-xl bg-white/[0.03] border border-white/[0.06] p-2.5">
                {a.icon_url ? (
                  <img src={a.icon_url} alt="" className="w-10 h-10 rounded-lg shrink-0" loading="lazy" />
                ) : (
                  <span className="w-10 h-10 rounded-lg bg-white/[0.06] flex items-center justify-center shrink-0">
                    <Trophy className="w-4 h-4 text-white/50" />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-white truncate">{a.name}</div>
                  <div className="text-[11px] text-white/45 truncate">{a.game}</div>
                </div>
                <span className="text-[11px] text-white/40 tabular-nums shrink-0">{date(a.unlock_time)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="mb-2.5 flex items-center justify-between gap-3">
          <div className="text-xs font-medium text-white/45 uppercase tracking-wider">
            {pick("Par jeu", "By game", "Por juego", "Nach Spiel", "Według gry")}
          </div>
          <div className="inline-flex rounded-full bg-white/[0.06] p-[3px]">
            {(
              [
                ["progress", pick("Progression", "Progress", "Progreso", "Fortschritt", "Postęp")],
                ["recent", pick("Récents", "Recent", "Recientes", "Zuletzt", "Ostatnie")],
                ["name", pick("Nom", "Name", "Nombre", "Name", "Nazwa")],
              ] as [SortMode, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setSort(id)}
                className={`h-7 px-3 rounded-full text-xs font-medium transition ${
                  sort === id ? "bg-accent text-zinc-950" : "text-white/60 hover:text-white"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="rounded-2xl bg-white/[0.03] divide-y divide-white/[0.05]">
          {sorted.map((g) => (
            <div key={g.id} className="flex items-center gap-3.5 px-4 py-3">
              {g.cover_url ? (
                <img src={resolveImageSrc(g.cover_url)} alt="" className="w-9 h-12 rounded-md object-cover shrink-0" loading="lazy" />
              ) : (
                <span className="w-9 h-12 rounded-md bg-white/[0.06] shrink-0" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-white truncate">{g.name}</span>
                  <span className="text-xs text-white/50 tabular-nums shrink-0">
                    {g.unlocked}/{g.total}
                    {g.unlocked === g.total && <Trophy className="inline w-3 h-3 ml-1.5 -mt-0.5 text-amber-300" />}
                  </span>
                </div>
                <div className="mt-2 h-1 rounded-full bg-white/[0.08] overflow-hidden">
                  <motion.div
                    className={`h-full rounded-full ${g.unlocked === g.total ? "bg-amber-300/90" : "bg-white/70"}`}
                    initial={false}
                    animate={{ width: `${Math.max(2, g.percent)}%` }}
                    transition={{ duration: 0.5, ease: CALM }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[11px] text-white/45">{label}</span>
      <span className="text-lg font-semibold text-white tabular-nums">{value}</span>
    </div>
  );
}

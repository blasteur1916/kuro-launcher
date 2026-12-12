import { useEffect, useState } from "react";
import { Gauge, Loader2 } from "lucide-react";
import { api, type BenchResult } from "../lib/tauri";
import { useI18n } from "../lib/i18n";

const HALF_SECS = 30;
const COUNTDOWN_SECS = 10;

/** Boost off vs on, measured by PresentMon (Settings → Performance). */
export function FpsTestCard() {
  const { pick } = useI18n();
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<BenchResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const t = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 500);
    return () => window.clearInterval(t);
  }, [running]);

  const start = async () => {
    setRunning(true);
    setElapsed(0);
    setResult(null);
    setError(null);
    try {
      setResult(await api.runFpsBenchmark(HALF_SECS));
    } catch (err) {
      setError(String(err));
    } finally {
      setRunning(false);
    }
  };

  const phase =
    elapsed < COUNTDOWN_SECS
      ? pick(
          `Retournez dans le jeu : la mesure commence dans ${COUNTDOWN_SECS - elapsed} s`,
          `Go back to your game: measuring starts in ${COUNTDOWN_SECS - elapsed} s`,
          `Vuelve al juego: la medición empieza en ${COUNTDOWN_SECS - elapsed} s`,
          `Zurück ins Spiel: Messung startet in ${COUNTDOWN_SECS - elapsed} s`,
          `Wróć do gry: pomiar za ${COUNTDOWN_SECS - elapsed} s`
        )
      : elapsed < COUNTDOWN_SECS + HALF_SECS
        ? pick("Mesure 1/2 : boost désactivé…", "Measuring 1/2: boost off…", "Medición 1/2: boost apagado…", "Messung 1/2: Boost aus…", "Pomiar 1/2: boost wyłączony…")
        : pick("Mesure 2/2 : boost activé…", "Measuring 2/2: boost on…", "Medición 2/2: boost encendido…", "Messung 2/2: Boost an…", "Pomiar 2/2: boost włączony…");

  const fmt = (n: number) => n.toFixed(1);
  const sign = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)} %`;

  return (
    <div className="mt-6 rounded-2xl bg-zinc-900 p-5 flex flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-white flex items-center gap-2">
            <Gauge className="w-4 h-4" />
            {pick("Tester mes FPS", "Test my FPS", "Probar mis FPS", "Meine FPS testen", "Testuj moje FPS")}
          </div>
          <p className="mt-1 text-xs text-white/45 max-w-2xl leading-relaxed">
            {pick(
              `Lancez un jeu, puis cliquez. Windows demande les droits administrateur (nécessaires pour lire les FPS), retournez dans le jeu et restez dans une scène similaire pendant ${HALF_SECS * 2} s : ${HALF_SECS} s sans boost, puis ${HALF_SECS} s avec. Mesure par Intel PresentMon.`,
              `Start a game, then click. Windows asks for admin rights (needed to read FPS); go back to the game and stay in a similar scene for ${HALF_SECS * 2} s: ${HALF_SECS} s without boost, then ${HALF_SECS} s with it. Measured by Intel PresentMon.`,
              `Inicia un juego y haz clic. Windows pide permisos de administrador (necesarios para leer los FPS); vuelve al juego y quédate en una escena similar ${HALF_SECS * 2} s: ${HALF_SECS} s sin boost y ${HALF_SECS} s con él. Medido con Intel PresentMon.`,
              `Starte ein Spiel und klicke. Windows fragt nach Adminrechten (nötig zum Lesen der FPS); geh zurück ins Spiel und bleib ${HALF_SECS * 2} s in einer ähnlichen Szene: ${HALF_SECS} s ohne Boost, dann ${HALF_SECS} s mit. Gemessen mit Intel PresentMon.`,
              `Uruchom grę i kliknij. Windows poprosi o uprawnienia administratora (potrzebne do odczytu FPS); wróć do gry i zostań w podobnej scenie ${HALF_SECS * 2} s: ${HALF_SECS} s bez boosta, potem ${HALF_SECS} s z nim. Pomiar: Intel PresentMon.`
            )}
          </p>
        </div>
        <button
          type="button"
          disabled={running}
          onClick={() => void start()}
          className="h-9 px-5 rounded-full bg-white text-zinc-950 text-sm font-semibold hover:bg-zinc-200 inline-flex items-center gap-2 shrink-0 disabled:opacity-50"
        >
          {running && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {running ? pick("Mesure…", "Measuring…", "Midiendo…", "Misst…", "Pomiar…") : pick("Lancer le test", "Start test", "Iniciar prueba", "Test starten", "Start testu")}
        </button>
      </div>

      {running && <p className="text-sm text-white/75">{phase}</p>}
      {error && <p className="text-xs text-amber-300">{error}</p>}

      {result && (
        <div className="grid grid-cols-[auto_1fr_1fr_1fr] gap-x-6 gap-y-2 text-sm">
          <span className="text-white/40 text-xs">{result.boost_on.app}</span>
          <span className="text-white/40 text-xs">{pick("Sans boost", "Boost off", "Sin boost", "Ohne Boost", "Bez boosta")}</span>
          <span className="text-white/40 text-xs">{pick("Avec boost", "Boost on", "Con boost", "Mit Boost", "Z boostem")}</span>
          <span className="text-white/40 text-xs">{pick("Écart", "Difference", "Diferencia", "Unterschied", "Różnica")}</span>

          <span className="text-white/70">{pick("FPS moyen", "Average FPS", "FPS medio", "Durchschnitt", "Średnie FPS")}</span>
          <span className="text-white tabular-nums">{fmt(result.boost_off.avg_fps)}</span>
          <span className="text-white tabular-nums">{fmt(result.boost_on.avg_fps)}</span>
          <span className="text-white font-semibold tabular-nums">{sign(result.avg_gain_pct)}</span>

          <span className="text-white/70">1% low</span>
          <span className="text-white tabular-nums">{fmt(result.boost_off.low_1pct_fps)}</span>
          <span className="text-white tabular-nums">{fmt(result.boost_on.low_1pct_fps)}</span>
          <span className="text-white font-semibold tabular-nums">{sign(result.low_gain_pct)}</span>

          <p className="col-span-4 mt-2 text-[11px] text-white/35 leading-relaxed">
            {pick(
              "Un écart de ±2 % est dans la marge normale d'une mesure : relancez le test 2 ou 3 fois au même endroit pour confirmer.",
              "A ±2 % difference is within normal measurement noise: run the test 2 or 3 times in the same spot to confirm.",
              "Una diferencia de ±2 % es ruido normal de medición: repite la prueba 2 o 3 veces en el mismo lugar.",
              "±2 % liegt im normalen Messrauschen: wiederhole den Test 2–3 Mal an derselben Stelle.",
              "Różnica ±2 % mieści się w normalnym szumie pomiaru: powtórz test 2–3 razy w tym samym miejscu."
            )}
          </p>
        </div>
      )}
    </div>
  );
}

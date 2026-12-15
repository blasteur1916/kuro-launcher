import { useEffect, useMemo, useRef, useState } from "react";
import { useDevTheme } from "../../DevThemeContext";
import type { ThemeLibraryProps } from "../../types";
import type { Game } from "../../../types";
import { coverSrc, fmtDate, fmtPlaytime, fmtSize, isInstalled, modeString } from "./util";

type Sort = "t" | "p" | "S" | "n";
const SORTS: { id: Sort; flag: string; label: string }[] = [
  { id: "t", flag: "-t", label: "last played" },
  { id: "p", flag: "-p", label: "playtime" },
  { id: "S", flag: "-S", label: "size" },
  { id: "n", flag: "", label: "name" },
];

/** Cover drawn into a tiny canvas and scaled up pixelated, tinted green by CSS.
 *  Drawing never reads pixels back, so cross-origin covers work too. */
function DitherCover({ game }: { game: Game }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const src = coverSrc(game);
    if (!src) return setFailed(true);
    const img = new Image();
    img.onload = () => {
      const c = ref.current?.getContext("2d");
      if (!c) return;
      c.imageSmoothingEnabled = true;
      c.drawImage(img, 0, 0, 40, 60);
    };
    img.onerror = () => setFailed(true);
    img.src = src;
    return () => {
      img.onload = null;
      img.onerror = null;
    };
  }, [game]);
  return failed ? (
    <div className="scp-cover scp-cover-empty">{game.name.slice(0, 18)}</div>
  ) : (
    <div className="scp-cover">
      <canvas ref={ref} width={40} height={60} />
    </div>
  );
}

/** Library as `ls -la`: one row per game, filter as grep, sort flags. */
export function Library({ games, uninstalledGames, runningGameIds, onSelect, onPlay, onStop, onToggleFavorite, onOpenDetails, onClose }: ThemeLibraryProps) {
  const ctl = useDevTheme();
  const ascii = ctl.options.ascii;
  const [grep, setGrep] = useState("");
  const [sort, setSort] = useState<Sort>("t");
  const [all, setAll] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && document.activeElement !== input.current) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const rows = useMemo(() => {
    const seen = new Set(games.map((g) => g.id));
    const list = all ? [...games, ...uninstalledGames.filter((g) => !seen.has(g.id))] : games;
    const q = grep.trim().toLowerCase();
    const hits = q ? list.filter((g) => g.name.toLowerCase().includes(q) || g.source.includes(q)) : list;
    const by: Record<Sort, (a: Game, b: Game) => number> = {
      t: (a, b) => b.last_played - a.last_played,
      p: (a, b) => b.playtime_minutes - a.playtime_minutes,
      S: (a, b) => b.size_on_disk - a.size_on_disk,
      n: () => 0,
    };
    return [...hits].sort((a, b) => by[sort](a, b) || a.name.localeCompare(b.name));
  }, [games, uninstalledGames, all, grep, sort]);

  const flags = `-l${all ? "a" : ""}${SORTS.find((s) => s.id === sort)?.flag.slice(1) ?? ""}`;

  return (
    <section className="scp-overlay">
      <div className="scp-page">
        <header className="scp-panel-h scp-sticky">
          <span>
            // LIBRARY <span className="scp-sub">ls {flags} ~/games{grep && ` | grep -i "${grep}"`}</span>
          </span>
          <span className="scp-pills">
            <span className="pill">{rows.length} SHOWN</span>
            <span className="pill green">{runningGameIds.size} RUNNING</span>
          </span>
        </header>
        <div className="scp-toolbar">
          <label className="scp-grep">
            <span className="scp-green">grep -i</span>
            <input ref={input} value={grep} onChange={(e) => setGrep(e.target.value)} placeholder="pattern" spellCheck={false} autoFocus />
          </label>
          {SORTS.map((s) => (
            <button key={s.id} type="button" className={`btn ${sort === s.id ? "green" : ""}`} onClick={() => setSort(s.id)} title={s.label}>
              {s.flag || "name"}
            </button>
          ))}
          <button type="button" className={`btn ${all ? "green" : ""}`} onClick={() => setAll((v) => !v)} title="include uninstalled">
            -a
          </button>
          <button type="button" className={`btn ${ascii ? "green" : ""}`} onClick={() => ctl.setOption(ctl.themeId, "ascii", !ascii)}>
            --covers
          </button>
        </div>

        {rows.length === 0 ? (
          <div className="scp-out scp-sub">ls: no match for "{grep}"</div>
        ) : ascii ? (
          <div className="scp-cover-grid">
            {rows.map((g) => (
              <button key={g.id} type="button" className="scp-cover-cell fcell" onClick={() => onSelect(g)} onDoubleClick={() => onPlay(g)}>
                <DitherCover game={g} />
                <span className="scp-ellipsis">{g.name}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="scp-ls" role="table">
            <div className="scp-ls-row scp-ls-head" role="row">
              <span>mode</span>
              <span>source</span>
              <span>time</span>
              <span>last played</span>
              <span>size</span>
              <span>name</span>
              <span />
            </div>
            {rows.map((g) => {
              const running = runningGameIds.has(g.id);
              return (
                <div key={g.id} role="row" className={`scp-ls-row scp-ls-wide ${isInstalled(g) ? "" : "is-dim"}`} onDoubleClick={() => onPlay(g)}>
                  <span className="scp-sub">{modeString(g, running)}</span>
                  <span className="scp-sub">{g.source}</span>
                  <span className="scp-num">{fmtPlaytime(g.playtime_minutes)}</span>
                  <span className="scp-sub">{fmtDate(g.last_played)}</span>
                  <span className="scp-num">{fmtSize(g.size_on_disk)}</span>
                  <button type="button" className={`scp-name ${running ? "scp-green" : ""}`} onClick={() => onSelect(g)}>
                    {g.name}
                  </button>
                  <span className="scp-row-actions">
                    {running ? (
                      <button type="button" onClick={() => onStop(g)} title="kill">■</button>
                    ) : (
                      <button type="button" onClick={() => onPlay(g)} title="./launch">▶</button>
                    )}
                    <button type="button" onClick={() => onToggleFavorite(g)} title="fav">{g.is_favorite ? "★" : "☆"}</button>
                    <button type="button" onClick={() => onOpenDetails(g)} title="details">≡</button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

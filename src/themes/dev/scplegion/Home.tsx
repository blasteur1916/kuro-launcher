import type { ThemeHomeProps } from "../../types";
import { PROMPT, fmtDate, fmtPlaytime, fmtSize, isInstalled, modeString } from "./util";

function Prompt({ cmd }: { cmd: string }) {
  return (
    <div className="scp-line">
      <span className="scp-green">{PROMPT}</span>
      <span className="scp-sub">:~$ </span>
      {cmd}
    </div>
  );
}

/** Start page as a terminal session: status, the selected game, recent games. */
export function Home({
  games,
  recentGames,
  selectedGame: g,
  runningGameIds,
  launching,
  onSelect,
  onPlay,
  onStop,
  onToggleFavorite,
  onOpenDetails,
  onOpenLibrary,
}: ThemeHomeProps) {
  const installed = games.filter(isInstalled).length;
  const running = g ? runningGameIds.has(g.id) : false;
  const totalMinutes = games.reduce((sum, x) => sum + (x.playtime_minutes || 0), 0);

  return (
    <div className="scp-page a-stagger">
      <Prompt cmd="uname -a" />
      <div className="scp-out">
        kuro 2.0 // {installed} installed // {runningGameIds.size} running // {fmtPlaytime(totalMinutes)} played
      </div>

      <Prompt cmd="cat ./selected" />
      {g ? (
        <section className="scp-panel">
          <header className="scp-panel-h">
            <span>// SELECTED</span>
            <span className={`pill ${running ? "green" : ""}`}>{running ? "RUNNING" : isInstalled(g) ? "READY" : "NOT INSTALLED"}</span>
          </header>
          <div className="scp-panel-b">
            <h1 className="scp-title">{g.name}</h1>
            <dl className="scp-kv">
              <dt>source</dt>
              <dd>{g.source}</dd>
              <dt>playtime</dt>
              <dd>{fmtPlaytime(g.playtime_minutes)}</dd>
              <dt>last played</dt>
              <dd>{fmtDate(g.last_played)}</dd>
              <dt>size</dt>
              <dd>{fmtSize(g.size_on_disk)}</dd>
              {g.install_dir && (
                <>
                  <dt>path</dt>
                  <dd className="scp-sub scp-ellipsis">{g.install_dir}</dd>
                </>
              )}
            </dl>
            <div className="scp-actions">
              {running ? (
                <button type="button" className="btn red" onClick={() => onStop(g)}>
                  ■ STOP
                </button>
              ) : (
                <button type="button" className="btn green big" disabled={launching} onClick={() => onPlay(g)}>
                  {launching ? "LAUNCHING..." : isInstalled(g) ? "▶ ./LAUNCH" : "+ INSTALL"}
                </button>
              )}
              <button type="button" className="btn" onClick={() => onToggleFavorite(g)}>
                {g.is_favorite ? "★ UNFAV" : "☆ FAV"}
              </button>
              <button type="button" className="btn" onClick={() => onOpenDetails(g)}>
                ≡ DETAILS
              </button>
            </div>
          </div>
        </section>
      ) : (
        <div className="scp-out scp-sub">cat: ./selected: no game selected</div>
      )}

      <Prompt cmd="ls -lt ~/games | head" />
      <div className="scp-ls" role="list">
        {recentGames.map((x) => {
          const isRunning = runningGameIds.has(x.id);
          return (
            <div
              key={x.id}
              role="listitem"
              className={`scp-ls-row ${g?.id === x.id ? "is-selected" : ""}`}
              onClick={() => onSelect(x)}
              onDoubleClick={() => onPlay(x)}
            >
              <span className="scp-sub">{modeString(x, isRunning)}</span>
              <span className="scp-sub">{x.source.padEnd(8, " ")}</span>
              <span className="scp-num">{fmtPlaytime(x.playtime_minutes)}</span>
              <span className="scp-sub">{fmtDate(x.last_played)}</span>
              <span className={isRunning ? "scp-green" : ""}>{x.name}</span>
              <button
                type="button"
                className="scp-run"
                title="./launch"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlay(x);
                }}
              >
                ▶
              </button>
            </div>
          );
        })}
      </div>
      <button type="button" className="scp-link" onClick={onOpenLibrary}>
        → cd ~/library ({games.length} total)
      </button>

      <div className="scp-line scp-hint">
        <span className="scp-green">{PROMPT}</span>
        <span className="scp-sub">:~$ </span>
        <span className="caret" />
        <span className="scp-dim"> press : for commands, alt+1..4 for windows</span>
      </div>
    </div>
  );
}

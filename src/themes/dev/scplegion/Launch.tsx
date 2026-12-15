import { useEffect, useState } from "react";
import { useReducedMotion } from "framer-motion";
import { useDevTheme } from "../../DevThemeContext";
import type { ThemeLaunch } from "../../types";
import { PROMPT } from "./util";

const SPINNER = "|/-\\";

/** Types `./launch "<game>"`, prints start-up logs, then reports ok / fail. */
export function Launch({ launch }: { launch: ThemeLaunch | null }) {
  const reduced = useReducedMotion();
  const { playSound } = useDevTheme();
  const [typed, setTyped] = useState(0);
  const [tick, setTick] = useState(0);
  const [visible, setVisible] = useState(false);
  const cmd = launch ? `./launch "${launch.game.name}"` : "";

  // New launch: show and retype the command.
  useEffect(() => {
    if (!launch) return;
    setVisible(true);
    setTyped(reduced ? cmd.length : 0);
    playSound("launch");
  }, [launch?.nonce]);

  useEffect(() => {
    if (!visible || typed >= cmd.length) return;
    const t = window.setTimeout(() => setTyped((n) => n + 1), 22);
    return () => window.clearTimeout(t);
  }, [visible, typed, cmd.length]);

  useEffect(() => {
    if (!visible) return;
    const t = window.setInterval(() => setTick((n) => n + 1), 90);
    return () => window.clearInterval(t);
  }, [visible]);

  // Finished: linger long enough to read, errors longer.
  useEffect(() => {
    if (!launch || launch.status === "running") return;
    if (launch.status === "error") playSound("error");
    const t = window.setTimeout(() => setVisible(false), launch.status === "error" ? 6000 : 2600);
    return () => window.clearTimeout(t);
  }, [launch?.status, launch?.nonce]);

  if (!launch || !visible) return null;
  const g = launch.game;
  const done = typed >= cmd.length;
  const stamp = (i: number) => `[${(i * 0.037 + 0.001).toFixed(3).padStart(7, " ")}]`;
  const logs = [
    `resolving target: ${g.name}`,
    `source: ${g.source}${g.appid ? ` // appid ${g.appid}` : ""}`,
    g.install_dir ? `cwd: ${g.install_dir}` : "cwd: (managed by launcher)",
    "spawning process...",
  ];

  return (
    <div className="scp-launch" role="status" onClick={() => setVisible(false)}>
      <div className="scp-panel scp-launch-win crt">
        <header className="scp-panel-h">
          <span>// LAUNCH</span>
          <span className={`pill ${launch.status === "ok" ? "green" : launch.status === "error" ? "red" : ""}`}>
            {launch.status === "running" ? "IN PROGRESS" : launch.status === "ok" ? "OK" : "FAILED"}
          </span>
        </header>
        <div className="scp-panel-b">
          <div className="scp-line">
            <span className="scp-green">{PROMPT}</span>
            <span className="scp-sub">:~/library$ </span>
            {cmd.slice(0, typed)}
            {!done && <span className="caret" />}
          </div>
          {done &&
            logs.map((l, i) => (
              <div key={l} className="scp-line scp-sub a-rise" style={{ animationDelay: `${i * 60}ms` }}>
                {stamp(i)} {l}
                {i === logs.length - 1 && launch.status === "running" && <span className="scp-green"> {SPINNER[tick % 4]}</span>}
              </div>
            ))}
          {done && launch.status === "ok" && (
            <div className="scp-line a-rise">
              <span className="scp-green">[  OK  ]</span> handed off to {g.source} // happy hunting
            </div>
          )}
          {done && launch.status === "error" && (
            <div className="scp-line a-rise">
              <span className="scp-red">[ FAIL ]</span> {launch.message}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

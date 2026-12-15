import { useEffect, useRef, useState } from "react";
import { useDevTheme } from "../../DevThemeContext";
import { DEV_THEMES } from "../../registry";
import type { ThemeOverlayProps } from "../../types";
import type { ViewMode } from "../../../types";
import { PROMPT, findGame, viewPath, fmtPlaytime } from "./util";

const CD: Record<string, ViewMode> = {
  "~": "hero",
  start: "hero",
  home: "hero",
  library: "library",
  lib: "library",
  games: "library",
  clips: "captures",
  captures: "captures",
  settings: "settings",
  config: "settings",
};

const HELP = [
  "play <game>        launch a game (alias: run, launch)",
  "open <game>        select a game on the start page",
  "ls [pattern]       list games, most recent first",
  "cd <window>        start | library | clips | settings",
  "set <opt> on|off   scanlines | ascii | sound",
  "theme list|reset   list themes / back to default (ctrl+shift+d)",
  "theme <id>         switch theme",
  "clear              clear output",
];

/** Prompt line above the status bar; ':' focuses it, Esc leaves it. */
export function CommandBar({ games, activeView, navigate, play, select }: ThemeOverlayProps) {
  const ctl = useDevTheme();
  const [value, setValue] = useState("");
  const [out, setOut] = useState<string[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [hIdx, setHIdx] = useState(-1);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      const typing = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el as HTMLElement | null)?.isContentEditable;
      if (!typing && e.key === ":" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const print = (...lines: string[]) => setOut((prev) => [...prev, ...lines].slice(-12));

  const run = (raw: string) => {
    const line = raw.trim();
    if (!line) return;
    print(`${PROMPT}:${viewPath(activeView)}$ ${line}`);
    setHistory((h) => [line, ...h.filter((x) => x !== line)].slice(0, 30));
    const [cmd, ...rest] = line.split(/\s+/);
    const arg = rest.join(" ");
    switch (cmd.toLowerCase()) {
      case "help":
      case "?":
        return print(...HELP);
      case "clear":
        return setOut([]);
      case "play":
      case "run":
      case "launch":
      case "./launch": {
        const g = findGame(games, arg);
        if (!g) return print(`${cmd}: ${arg || "<game>"}: no such game`);
        print(`launching ${g.name}...`);
        return play(g);
      }
      case "open":
      case "select": {
        const g = findGame(games, arg);
        if (!g) return print(`${cmd}: ${arg || "<game>"}: no such game`);
        select(g);
        return;
      }
      case "ls": {
        const q = arg.toLowerCase();
        const hits = games
          .filter((g) => !q || g.name.toLowerCase().includes(q))
          .sort((a, b) => b.last_played - a.last_played)
          .slice(0, 8);
        if (hits.length === 0) return print(`ls: no match for "${arg}"`);
        return print(...hits.map((g) => `${fmtPlaytime(g.playtime_minutes).padStart(8, " ")}  ${g.name}`));
      }
      case "cd": {
        const view = CD[(arg || "~").replace(/^~\//, "").toLowerCase()];
        if (!view) return print(`cd: ${arg}: no such window`);
        return navigate(view);
      }
      case "set": {
        const [opt, val] = rest;
        const known = (DEV_THEMES.find((t) => t.id === ctl.themeId)?.options ?? []).map((o) => o.id);
        if (!opt || !known.includes(opt) || !["on", "off"].includes(val ?? "")) {
          return print(`usage: set <${known.join("|")}> on|off`);
        }
        ctl.setOption(ctl.themeId, opt, val === "on");
        return print(`${opt} = ${val}`);
      }
      case "theme": {
        if (!arg || arg === "list") return print(...DEV_THEMES.map((t) => `${t.id === ctl.themeId ? "*" : " "} ${t.id}  // ${t.description}`), "  default  // theme reset");
        if (arg === "reset" || arg === "default") return ctl.reset();
        if (!DEV_THEMES.some((t) => t.id === arg)) return print(`theme: ${arg}: not found`);
        return ctl.setTheme(arg);
      }
      default:
        return print(`${cmd}: command not found // try help`);
    }
  };

  return (
    <div className="scp-cmd">
      {out.length > 0 && (
        <div className="scp-cmd-out" onClick={() => input.current?.focus()}>
          {out.map((l, i) => (
            <div key={i}>{l}</div>
          ))}
        </div>
      )}
      <label className="scp-cmd-line">
        <span className="scp-green">{PROMPT}</span>
        <span className="scp-sub">:{viewPath(activeView)}$&nbsp;</span>
        <input
          ref={input}
          value={value}
          spellCheck={false}
          autoComplete="off"
          placeholder="help"
          aria-label="command"
          onChange={(e) => {
            setValue(e.target.value);
            ctl.playSound("click");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              run(value);
              setValue("");
              setHIdx(-1);
            } else if (e.key === "Escape") {
              e.stopPropagation();
              if (value) setValue("");
              else if (out.length) setOut([]);
              else input.current?.blur();
            } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const next = Math.max(-1, Math.min(history.length - 1, hIdx + (e.key === "ArrowUp" ? 1 : -1)));
              setHIdx(next);
              setValue(next < 0 ? "" : history[next]);
            } else if (e.key === "Tab") {
              e.preventDefault();
              const [cmd, ...rest] = value.split(" ");
              const g = rest.length ? findGame(games, rest.join(" ")) : undefined;
              if (g) setValue(`${cmd} ${g.name}`);
            }
          }}
        />
      </label>
    </div>
  );
}

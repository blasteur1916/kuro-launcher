import { useEffect, useState } from "react";
import type { ThemeNavProps } from "../../types";
import { PROMPT, VIEW_NAMES, VIEW_ORDER } from "./util";

/** tmux-style status bar along the bottom edge; Alt+1..9 switch windows. */
export function Nav({ activeView, onSelectView, onLogoTap, logoGlitch, pluginTabs }: ThemeNavProps) {
  const windows = [
    ...VIEW_ORDER.slice(0, 3).map((view) => ({ view, name: VIEW_NAMES[view] })),
    ...pluginTabs.map((t) => ({ view: t.view, name: t.label.toLowerCase() })),
    { view: VIEW_ORDER[3], name: VIEW_NAMES[VIEW_ORDER[3]] },
  ];

  const [clock, setClock] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setClock(new Date()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const view = windows[Number(e.key) - 1]?.view;
      if (view) {
        e.preventDefault();
        onSelectView(view);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onSelectView, windows]);

  const hh = String(clock.getHours()).padStart(2, "0");
  const mm = String(clock.getMinutes()).padStart(2, "0");

  return (
    <nav className="scp-status" aria-label="windows">
      <button
        type="button"
        className={`scp-status-logo ${logoGlitch ? "logo-glitch" : ""}`}
        onClick={() => {
          onLogoTap();
          onSelectView("hero");
        }}
        title="Kuro"
      >
        [KURO]
      </button>
      <div className="scp-status-windows" role="tablist">
        {windows.map(({ view, name }, i) => (
          <button
            key={view}
            type="button"
            role="tab"
            aria-selected={activeView === view}
            onClick={() => onSelectView(view)}
            className={activeView === view ? "is-active" : ""}
          >
            {i + 1}:{name}
            {activeView === view ? "*" : " "}
          </button>
        ))}
      </div>
      <div className="scp-status-right">
        <span className="dot-live" aria-hidden="true" />
        <span>{PROMPT}</span>
        <span className="scp-dim">│</span>
        <span>
          {hh}:{mm}
        </span>
      </div>
    </nav>
  );
}

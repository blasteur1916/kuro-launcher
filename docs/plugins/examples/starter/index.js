// Starter template for a Kuro plugin. Plain JavaScript, no build step.
// Rename the folder AND "id" in plugin.json, then edit away.
// Guide: docs/plugins/README.md · Reference: docs/plugins/api.md

export function activate(kuro) {
  const { h, React } = kuro;
  const { useState } = React;

  // ---------------------------------------------------------------- settings
  // Stored per plugin in localStorage. Read with a default, write on change.
  const DEFAULTS = { title: "My page", toastOnExit: true, limit: 12 };
  const getSetting = (key) => kuro.storage.get(key, DEFAULTS[key]);

  function useSetting(key) {
    const [value, setValue] = useState(() => getSetting(key));
    return [value, (next) => { setValue(next); kuro.storage.set(key, next); }];
  }

  function Settings() {
    const [title, setTitle] = useSetting("title");
    const [toastOnExit, setToastOnExit] = useSetting("toastOnExit");
    const [limit, setLimit] = useSetting("limit");
    const row = "flex items-center justify-between gap-4 text-xs text-white/70";
    const input = "rounded-lg bg-black/40 px-2 py-1 text-white";
    return h("div", { className: "flex flex-col gap-3" },
      h("label", { className: row }, "Page title",
        h("input", { className: `${input} w-48`, value: title, onChange: (e) => setTitle(e.target.value) })),
      h("label", { className: row }, "Games shown",
        h("input", { className: `${input} w-20`, type: "number", min: 1, max: 100, value: limit,
          onChange: (e) => setLimit(Math.max(1, Math.min(100, Number(e.target.value) || 1))) })),
      h("label", { className: `${row} cursor-pointer` }, "Toast when a game closes",
        h("input", { type: "checkbox", className: "accent-white w-4 h-4", checked: toastOnExit,
          onChange: (e) => setToastOnExit(e.target.checked) }))
    );
  }
  kuro.registerSettings(Settings);

  // --------------------------------------------------------------------- tab
  // A page in the top navigation. `close()` goes back to Start.
  function Page({ close }) {
    // Live launcher state: re-renders when games, running games or selection change.
    const { games, runningGameIds, selectedGame } = kuro.launcher.useState();
    const [query, setQuery] = useState("");
    const title = getSetting("title");
    const shown = games
      .filter((g) => g.name.toLowerCase().includes(query.toLowerCase()))
      .slice(0, getSetting("limit"));

    return h("div", { className: "pt-[4vh] flex flex-col gap-6 max-w-3xl" },
      h("div", null,
        h("h2", { className: "text-[2.6rem] font-extrabold leading-none tracking-tight" }, title),
        h("p", { className: "mt-2 text-sm text-white/45" },
          `${games.length} games · ${runningGameIds.size} running · selected: ${selectedGame?.name ?? "none"}`)),

      h("input", {
        className: "h-10 rounded-full bg-white/[0.06] px-4 text-sm text-white placeholder:text-white/35 outline-none",
        placeholder: "Search…", value: query, onChange: (e) => setQuery(e.target.value),
      }),

      h("div", { className: "flex flex-col gap-2" },
        shown.map((g) => {
          const running = runningGameIds.has(g.id);
          return h("div", { key: g.id, className: "starter-card flex items-center gap-4" },
            g.cover_url ? h("img", { className: "starter-cover", src: g.cover_url, alt: "" }) : h("div", { className: "starter-cover" }),
            h("div", { className: "flex-1 min-w-0" },
              h("div", { className: "font-semibold truncate" }, g.name),
              h("div", { className: "text-xs text-white/45" }, `${Math.round(g.playtime_minutes / 60)} h · ${g.source}`)),
            h("button", { className: "h-8 px-3 rounded-full text-xs text-white/60 hover:text-white",
              onClick: () => kuro.launcher.openDetails(g) }, "Details"),
            h("button", { className: "h-8 px-4 rounded-full bg-white text-zinc-950 text-xs font-semibold",
              onClick: () => (running ? kuro.launcher.stop(g) : kuro.launcher.play(g)) }, running ? "Stop" : "Play"));
        })),

      h("button", { className: "self-start text-sm text-white/50 hover:text-white", onClick: close }, "← Back")
    );
  }
  kuro.registerTab({ id: "page", label: "Starter", component: Page });

  // ------------------------------------------------------------------ events
  kuro.on("game:started", ({ game }) => kuro.log("started", game.name));
  kuro.on("game:exited", ({ game }) => {
    if (getSetting("toastOnExit")) kuro.launcher.toast(`${game.name} closed`);
  });
  kuro.on("view:changed", ({ view }) => kuro.log("now on", view));

  // ---------------------------------------------------------------- overhaul
  // Optional: a selectable look (Settings → Appearance). Delete this block if you
  // don't need one. CSS lives in style.css under the className below.
  kuro.registerOverhaul({
    id: "accent",
    name: "Starter accent",
    description: "Example look: purple buttons",
    options: [{ id: "rounded", label: "Round every button", default: false }],
    theme: { className: "starter-accent" },
  });

  // --------------------------------------------------------- your own stuff
  // Timers, listeners etc. you create yourself: clean them up here.
  const timer = window.setInterval(() => {}, 60_000);
  kuro.onDispose(() => window.clearInterval(timer));

  kuro.log("loaded", kuro.plugin.version);
}

// Plain JavaScript, no build step: `kuro.h` is React.createElement.
export function activate(kuro) {
  const { h, React } = kuro;

  function MostPlayed({ close }) {
    const { games, runningGameIds } = kuro.launcher.useState();
    const limit = kuro.storage.get("limit", 10);
    const top = [...games].sort((a, b) => b.playtime_minutes - a.playtime_minutes).slice(0, limit);

    return h("div", { className: "pt-[4vh] flex flex-col gap-6" },
      h("h2", { className: "text-[2.6rem] font-extrabold leading-none tracking-tight" }, "Most played"),
      h("ol", { className: "flex flex-col gap-2 max-w-2xl" },
        top.map((g, i) =>
          h("li", { key: g.id, className: "flex items-center gap-4 rounded-xl bg-white/[0.05] px-4 py-3" },
            h("span", { className: "w-6 text-white/40 tabular-nums" }, i + 1),
            h("span", { className: "flex-1 truncate font-semibold" }, g.name),
            h("span", { className: "text-sm text-white/50 tabular-nums" }, `${Math.round(g.playtime_minutes / 60)} h`),
            h("button", {
              className: "h-8 px-4 rounded-full bg-white text-zinc-950 text-xs font-semibold",
              onClick: () => (runningGameIds.has(g.id) ? kuro.launcher.stop(g) : kuro.launcher.play(g)),
            }, runningGameIds.has(g.id) ? "Stop" : "Play")
          )
        )
      ),
      h("button", { className: "self-start text-sm text-white/50 hover:text-white", onClick: close }, "← Back")
    );
  }

  function Settings() {
    const [limit, setLimit] = React.useState(() => kuro.storage.get("limit", 10));
    return h("label", { className: "flex items-center justify-between gap-4 text-xs text-white/70" },
      "Games shown on the page",
      h("input", {
        type: "number", min: 3, max: 50, value: limit,
        className: "w-20 rounded-lg bg-black/40 px-2 py-1 text-white",
        onChange: (e) => {
          const n = Math.max(3, Math.min(50, Number(e.target.value) || 10));
          setLimit(n);
          kuro.storage.set("limit", n);
        },
      })
    );
  }

  kuro.registerTab({ id: "most-played", label: "Top", component: MostPlayed });
  kuro.registerSettings(Settings);
  kuro.on("game:exited", ({ game }) => kuro.launcher.toast(`See you soon, ${game.name}!`));
  kuro.log("ready");
}

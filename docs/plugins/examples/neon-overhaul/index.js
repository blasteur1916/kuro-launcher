export function activate(kuro) {
  const { h } = kuro;

  // Same props as the built-in NavBar (ThemeNavProps).
  function SideNav({ activeView, onSelectView, onLogoTap, pluginTabs }) {
    const pages = [
      { view: "hero", label: "Home" },
      { view: "library", label: "Library" },
      { view: "captures", label: "Clips" },
      ...pluginTabs,
      { view: "settings", label: "Settings" },
    ];
    return h("nav", { className: "neon-nav" },
      h("button", { className: "logo", onClick: () => { onLogoTap(); onSelectView("hero"); } }, "KURO"),
      pages.map((p) =>
        h("button", {
          key: p.view, role: "tab", "aria-selected": activeView === p.view,
          onClick: () => onSelectView(p.view),
        }, p.label)
      )
    );
  }

  kuro.registerOverhaul({
    id: "main",
    name: "Neon",
    description: "Neon colours, side navigation",
    options: [{ id: "glow", label: "Glowing titles", default: true }],
    theme: {
      className: "neon",
      vars: { "--neon": "#ff2bd6" },
      components: { NavBar: SideNav },
    },
  });
}

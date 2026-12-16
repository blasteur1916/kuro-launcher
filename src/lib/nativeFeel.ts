/**
 * Makes the window behave like a desktop app, not a web page: no browser
 * right-click menu ("Inspect", "Save as"), no Ctrl+F page search, no reload,
 * print or view-source shortcuts, no dragging images out of the window.
 * Text fields keep their own menu (copy, paste). Dev builds keep everything
 * for debugging.
 */
export function installNativeFeel() {
  if (!import.meta.env.PROD) return;

  const isEditable = (t: EventTarget | null) =>
    t instanceof HTMLElement && (t.isContentEditable || t.closest("input, textarea, select") !== null);

  window.addEventListener("contextmenu", (e) => {
    if (!isEditable(e.target)) e.preventDefault();
  });

  // Browser shortcuts that make no sense in an app.
  const blockedCtrl = new Set(["f", "g", "p", "r", "u", "s", "j", "h", "o"]);
  window.addEventListener(
    "keydown",
    (e) => {
      const key = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      if (key === "f5" || key === "f7" || key === "f3" || key === "browserback" || key === "browserforward") {
        e.preventDefault();
        return;
      }
      if (ctrl && e.shiftKey && (key === "i" || key === "c" || key === "j")) {
        e.preventDefault();
        return;
      }
      if (ctrl && !e.shiftKey && blockedCtrl.has(key)) {
        e.preventDefault();
        // Ctrl+F: the page's own search box, like a desktop app.
        if (key === "f") {
          const box = [...document.querySelectorAll<HTMLInputElement>("input[placeholder]")].find(
            (i) => i.offsetParent !== null && i.type !== "password" && !i.disabled
          );
          box?.focus();
          box?.select();
        }
      }
    },
    { capture: true }
  );

  // Back/forward mouse buttons would navigate the page.
  window.addEventListener("mouseup", (e) => {
    if (e.button === 3 || e.button === 4) e.preventDefault();
  });

  // Images and links dragged out of the window, or files dropped on it.
  window.addEventListener("dragstart", (e) => {
    const t = e.target;
    if (t instanceof HTMLImageElement || t instanceof HTMLAnchorElement) e.preventDefault();
  });
}

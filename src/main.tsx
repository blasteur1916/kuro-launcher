import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { ScreenOverlay } from "./components/ScreenOverlay";
import { preloadPlatformInfo } from "./lib/platformInfo";
import { installGlobalErrorLogging } from "./lib/debug";
import { installNativeFeel } from "./lib/nativeFeel";
import "./index.css";

installGlobalErrorLogging();
installNativeFeel();

const isOverlay =
  new URLSearchParams(window.location.search).get("overlay") === "1";

// The in-game notification window is transparent: drop the app's page background.
if (isOverlay) {
  document.body.classList.remove("bg-zinc-950");
  document.body.style.background = "transparent";
}

// Capabilities are resolved before first paint (with a 1.2s safety timeout so UI never hangs blank)
const platformReady = isOverlay
  ? Promise.resolve(null)
  : Promise.race([
      preloadPlatformInfo(),
      new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 1200)),
    ]);

void platformReady.then(() => {
  ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
    <React.StrictMode>
      {isOverlay ? <ScreenOverlay /> : <App />}
    </React.StrictMode>
  );
});

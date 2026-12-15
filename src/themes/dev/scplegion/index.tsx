import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/700.css";
import "./theme.css";
import type { DevTheme } from "../../types";
import { CommandBar } from "./CommandBar";
import { Home } from "./Home";
import { Launch } from "./Launch";
import { Library } from "./Library";
import { Nav } from "./Nav";
import { blip } from "./util";

const theme: DevTheme = {
  className: "theme-scplegion",
  sounds: {
    click: () => blip(1800, 18, 0.015),
    launch: () => {
      blip(660, 60);
      window.setTimeout(() => blip(990, 90), 70);
    },
    error: () => blip(180, 220, 0.04),
  },
  components: { NavBar: Nav, Home, Library, LaunchOverlay: Launch, Overlay: CommandBar },
};

export default theme;

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  // GitHub Pages serves under /kuro-launcher/; other hosts set SITE_BASE=/
  base: process.env.SITE_BASE || "/kuro-launcher/",
  plugins: [react()],
  server: {
    port: 5175,
    strictPort: false,
  },
});

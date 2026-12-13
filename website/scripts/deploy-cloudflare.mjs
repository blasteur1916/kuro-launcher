// Builds the site for https://kurolauncher.xyz, deploys it to Cloudflare Pages,
// then pings IndexNow (Bing, Yandex, Seznam...) with every URL of the sitemap.
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_ORIGIN = "https://kurolauncher.xyz";
const INDEXNOW_KEY = "d30e58fecfe0f6d29618b1adf2002a92";

const run = (cmd, env = {}) =>
  execSync(cmd, { cwd: rootDir, stdio: "inherit", env: { ...process.env, ...env } });

run("npm run build", { SITE_BASE: "/", VITE_SITE_ORIGIN: SITE_ORIGIN });
run("npx --yes wrangler@3 pages deploy dist --project-name kuro-launcher --branch main --commit-dirty=true", {
  WRANGLER_HIDE_BANNER: "true",
});

const sitemap = fs.readFileSync(path.join(rootDir, "dist", "sitemap.xml"), "utf8");
const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "Content-Type": "application/json; charset=utf-8" },
  body: JSON.stringify({
    host: new URL(SITE_ORIGIN).host,
    key: INDEXNOW_KEY,
    keyLocation: `${SITE_ORIGIN}/${INDEXNOW_KEY}.txt`,
    urlList,
  }),
});
console.log(`IndexNow: ${res.status} (${urlList.length} URLs)`);

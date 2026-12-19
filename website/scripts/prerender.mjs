import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const distDir = path.join(rootDir, "dist");
const ssrDir = path.join(rootDir, "dist-ssr");
const basePath = process.env.SITE_BASE || "/kuro-launcher/";

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildSeoHead(seo, rssUrl) {
  const title = escapeHtml(seo.title);
  const desc = escapeHtml(seo.description);
  const canonical = escapeHtml(seo.canonical);
  const ogImage = escapeHtml(seo.ogImage);
  const ogImageAlt = escapeHtml(seo.ogImageAlt);
  // Keep "</script>" sequences inside strings from closing the tag early
  const jsonLd = JSON.stringify(seo.jsonLd).replace(/</g, "\\u003c");

  const lines = [
    `<title>${title}</title>`,
    `<meta name="description" content="${desc}" />`,
    `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" />`,
    `<link rel="canonical" href="${canonical}" />`,
    `<link rel="alternate" hreflang="en" href="${canonical}" />`,
    `<link rel="alternate" hreflang="x-default" href="${canonical}" />`,
    `<link rel="alternate" type="application/rss+xml" title="Kuro Blog" href="${escapeHtml(rssUrl)}" />`,
  ];
  if (seo.keywords?.length) {
    lines.push(`<meta name="keywords" content="${escapeHtml(seo.keywords.join(", "))}" />`);
  }
  lines.push(
    `<meta property="og:type" content="${escapeHtml(seo.ogType)}" />`,
    `<meta property="og:site_name" content="Kuro Launcher" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta property="og:title" content="${title}" />`,
    `<meta property="og:description" content="${desc}" />`,
    `<meta property="og:url" content="${canonical}" />`,
    `<meta property="og:image" content="${ogImage}" />`,
    `<meta property="og:image:alt" content="${ogImageAlt}" />`
  );
  if (seo.ogImageWidth && seo.ogImageHeight) {
    lines.push(
      `<meta property="og:image:width" content="${seo.ogImageWidth}" />`,
      `<meta property="og:image:height" content="${seo.ogImageHeight}" />`
    );
  }
  if (seo.article) {
    lines.push(
      `<meta property="article:published_time" content="${escapeHtml(seo.article.publishedTime)}" />`,
      `<meta property="article:modified_time" content="${escapeHtml(seo.article.modifiedTime)}" />`,
      `<meta property="article:section" content="${escapeHtml(seo.article.section)}" />`,
      ...seo.article.tags.map((t) => `<meta property="article:tag" content="${escapeHtml(t)}" />`)
    );
  }
  lines.push(
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${title}" />`,
    `<meta name="twitter:description" content="${desc}" />`,
    `<meta name="twitter:image" content="${ogImage}" />`,
    `<meta name="twitter:image:alt" content="${ogImageAlt}" />`,
    `<script type="application/ld+json">${jsonLd}</script>`
  );
  return lines.join("\n    ");
}

function rfc822(dateIso) {
  return new Date(`${dateIso}T12:00:00Z`).toUTCString();
}

function write(rel, content) {
  const out = path.join(distDir, rel);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, content, "utf8");
  console.log(`Generated: ${rel}`);
}

async function main() {
  const templatePath = path.join(distDir, "index.html");
  const template = fs.readFileSync(templatePath, "utf8");

  const entryUrl = pathToFileURL(path.join(ssrDir, "entry-server.js")).href;
  const { render, getPrerenderRoutes, getFeedData } = await import(entryUrl);
  const routes = getPrerenderRoutes();
  const feed = getFeedData();
  const rssUrl = `${feed.blog}rss.xml`;

  for (const route of routes) {
    const appHtml = render(route.pathname);
    const seoHead = buildSeoHead(route.seo, rssUrl);

    let html = template.replace(
      /<!--seo-start-->[\s\S]*?<!--seo-end-->/,
      seoHead
    );
    html = html.replace("<!--app-html-->", appHtml);
    if (route.outFile === "index.html") {
      // The hero screenshot is the home page's LCP element
      html = html.replace(
        "</title>",
        `</title>
    <link rel="preload" as="image" type="image/webp" href="${basePath}screenshots/kuro-hero.webp" imagesrcset="${basePath}screenshots/kuro-hero-640.webp 640w, ${basePath}screenshots/kuro-hero-960.webp 960w, ${basePath}screenshots/kuro-hero.webp 1360w" imagesizes="(min-width: 1180px) 1056px, 92vw" fetchpriority="high" />`
      );
    }

    const outPath = path.join(distDir, route.outFile);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, html, "utf8");
    console.log(`Prerendered: ${route.outFile}`);
  }

  // sitemap.xml, with the screenshots attached to the home page for Google Images
  const homeImages = ["kuro-hero", "kuro-library", "kuro-replay", "kuro-boost", "kuro-wrapped", "kuro-social", "kuro-bigscreen"]
    .map((n) => `\n    <image:image><image:loc>${feed.home}screenshots/${n}.png</image:loc></image:image>`)
    .join("");
  const urlNodes = routes
    .map(
      (r) => `  <url>
    <loc>${escapeHtml(r.seo.canonical)}</loc>
    <lastmod>${r.lastmod}</lastmod>
    <changefreq>${r.changefreq}</changefreq>
    <priority>${r.priority}</priority>${r.outFile === "index.html" ? homeImages : ""}
  </url>`
    )
    .join("\n");
  write(
    "sitemap.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urlNodes}
</urlset>
`
  );

  // RSS feed for the blog (feed readers, Bing and aggregators pick it up)
  const items = feed.articles
    .map(
      (a) => `    <item>
      <title>${escapeHtml(a.title)}</title>
      <link>${a.url}</link>
      <guid isPermaLink="true">${a.url}</guid>
      <pubDate>${rfc822(a.dateIso)}</pubDate>
      <description>${escapeHtml(a.summary)}</description>
${a.tags.map((t) => `      <category>${escapeHtml(t)}</category>`).join("\n")}
    </item>`
    )
    .join("\n");
  write(
    "blog/rss.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Kuro Blog</title>
    <link>${feed.blog}</link>
    <atom:link href="${rssUrl}" rel="self" type="application/rss+xml" />
    <description>Guides for Kuro, the free all-in-one PC game launcher: auto-clips, instant replay, FPS boost and every store it supports.</description>
    <language>en</language>
    <lastBuildDate>${rfc822(feed.articles[0].dateIso)}</lastBuildDate>
${items}
  </channel>
</rss>
`
  );

  // llms.txt: a plain summary for AI assistants and answer engines
  write(
    "llms.txt",
    `# Kuro

> Kuro (Kuro Desktop, Kuro Launcher) is a free all-in-one PC game launcher for Windows, macOS and Linux. It gathers Steam, Epic Games, Riot Games, Battle.net, Ubisoft Connect, EA App, GOG, Xbox / Microsoft Store, Rockstar Games Launcher, RecompLauncher, Prism Launcher and local .exe games into one library, with Medal-style auto-clips, zero-copy GPU instant replay, Kuro Boost, playtime stats and Discord Rich Presence. Built with Tauri v2 and Rust (~45 MB of RAM).

- Website: ${feed.home}
- Download: https://github.com/Kurolauncher/kuro-launcher/releases/latest
- Source code: https://github.com/Kurolauncher/kuro-launcher

## FAQ

${feed.faq.map((f) => `### ${f.question}\n\n${f.answer}`).join("\n\n")}

## Blog articles

${feed.articles.map((a) => `- [${a.title}](${a.url}): ${a.summary}`).join("\n")}

## Topics

${feed.tags.map((t) => `- [${t.label}](${t.url}): ${t.description}`).join("\n")}
`
  );

  write(
    "robots.txt",
    `User-agent: *
Allow: /

Sitemap: ${feed.home}sitemap.xml
`
  );

  write(
    "site.webmanifest",
    JSON.stringify(
      {
        name: "Kuro — PC Game Launcher",
        short_name: "Kuro",
        description: "Free all-in-one PC game launcher with auto-clips, GPU replay and FPS boost.",
        start_url: basePath,
        scope: basePath,
        display: "standalone",
        background_color: "#1f1f1f",
        theme_color: "#1f1f1f",
        icons: [
          { src: `${basePath}icon-192.png`, sizes: "192x192", type: "image/png" },
          { src: `${basePath}icon-512.png`, sizes: "512x512", type: "image/png" },
          { src: `${basePath}icon-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      null,
      2
    )
  );

  // Cloudflare Pages headers: long cache for hashed assets, no indexing of *.pages.dev copies
  write(
    "_headers",
    `https://:project.pages.dev/*
  X-Robots-Tag: noindex

https://:version.:project.pages.dev/*
  X-Robots-Tag: noindex

/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  X-Frame-Options: SAMEORIGIN
  Permissions-Policy: camera=(), microphone=(), geolocation=()

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/screenshots/*
  Cache-Control: public, max-age=2592000

/.well-known/traffic-advice
  Content-Type: application/trafficadvice+json

/blog/rss.xml
  Content-Type: application/rss+xml; charset=utf-8
`
  );

  // Cloudflare Pages redirects: one-click installers, counted in Cloudflare analytics as /download/*
  const latest = "https://github.com/Kurolauncher/kuro-launcher/releases/latest/download";
  write(
    "_redirects",
    `/download/windows ${latest}/Kuro-Windows-Setup.exe 302
/download/macos ${latest}/Kuro-macOS.dmg 302
/download/linux ${latest}/Kuro-Linux.AppImage 302
/download https://github.com/Kurolauncher/kuro-launcher/releases/latest 302
/blog/all-games /blog/all-games-one-launcher/ 301
/about / 301
`
  );

  // favicon.ico: browsers and Google request it at the root even with <link rel="icon">.
  // An ICO file can wrap a PNG as-is, so the 32px icon only needs a 22-byte header.
  const png = fs.readFileSync(path.join(distDir, "favicon-32.png"));
  const ico = Buffer.alloc(22);
  ico.writeUInt16LE(0, 0); // reserved
  ico.writeUInt16LE(1, 2); // type: icon
  ico.writeUInt16LE(1, 4); // one image
  ico.writeUInt8(32, 6); // width
  ico.writeUInt8(32, 7); // height
  ico.writeUInt16LE(1, 10); // color planes
  ico.writeUInt16LE(32, 12); // bits per pixel
  ico.writeUInt32LE(png.length, 14);
  ico.writeUInt32LE(22, 18); // image data offset
  fs.writeFileSync(path.join(distDir, "favicon.ico"), Buffer.concat([ico, png]));
  console.log("Generated: favicon.ico");

  // Old iOS and some crawlers ask for the precomposed name only
  fs.copyFileSync(path.join(distDir, "apple-touch-icon.png"), path.join(distDir, "apple-touch-icon-precomposed.png"));

  // Lets Chrome's private prefetch proxy preload the site from Google results
  write(".well-known/traffic-advice", `[{"user_agent":"prefetch-proxy","fraction":1.0}]
`);

  // Styled 404 page (served by both GitHub Pages and Cloudflare Pages)
  write(
    "404.html",
    `<!doctype html>
<html lang="en" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex" />
    <title>404 — Page Not Found | Kuro</title>
    <link rel="icon" type="image/png" href="${basePath}favicon-32.png" />
    <style>
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #1f1f1f; color: #f5f5f5; font-family: system-ui, -apple-system, sans-serif; padding: 24px; }
      .card { max-width: 520px; width: 100%; background: #2a2a2a; border-radius: 28px; padding: 40px 32px; text-align: center; }
      .code { font-family: ui-monospace, monospace; font-size: 13px; color: #6ce0b8; margin-bottom: 12px; }
      h1 { margin: 0 0 12px; font-size: 32px; letter-spacing: -0.04em; }
      p { margin: 0 0 28px; color: #b4b4b4; line-height: 1.6; font-size: 15px; }
      .actions { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; }
      a { text-decoration: none; border-radius: 999px; padding: 12px 22px; font-size: 14px; font-weight: 600; }
      .primary { background: #24aa84; color: #ffffff; }
      .secondary { background: #383838; color: #f5f5f5; }
    </style>
  </head>
  <body>
    <main class="card">
      <div class="code">404 · PAGE NOT FOUND</div>
      <h1>This page doesn't exist</h1>
      <p>The link may be outdated or mistyped. Jump back to Kuro Desktop or browse our guides.</p>
      <div class="actions">
        <a class="primary" href="${basePath}">Kuro Home</a>
        <a class="secondary" href="${basePath}blog/">Read the Blog</a>
      </div>
    </main>
  </body>
</html>
`
  );

  // Clean up temporary SSR bundle
  fs.rmSync(ssrDir, { recursive: true, force: true });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

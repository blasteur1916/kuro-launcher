import { BLOG_ARTICLES, getArticleById, type ArticleId, type BlogArticle } from "./kuroBlog";
import {
  BLOG_TAGS,
  getArticleTags,
  getArticlesForTag,
  getTagById,
  type TagId,
} from "./blogTags";
import { HOME_FAQ } from "./faq";
import { KURO_LINKS } from "./kuroData";

/**
 * Canonical origin. Every build (Cloudflare or the GitHub Pages mirror) points
 * search engines to this domain so the two copies never compete.
 */
export const SITE_ORIGIN: string = (
  import.meta.env.VITE_SITE_ORIGIN || "https://kurolauncher.xyz"
).replace(/\/+$/, "");
/** Path the current build is served under (`/` on Cloudflare, `/kuro-launcher/` on GitHub Pages). */
export const BASE_PATH: string = import.meta.env.BASE_URL || "/kuro-launcher/";

export const SITE_NAME = "Kuro";
export const SOFTWARE_VERSION = "2.0.0";

/** Absolute canonical URL for a root-relative path ("" = home). */
export function absoluteUrl(path = ""): string {
  return `${SITE_ORIGIN}/${path.replace(/^\/+/, "")}`;
}

export type RouteView =
  | { kind: "home" }
  | { kind: "blog" }
  | { kind: "tag"; tag: TagId }
  | { kind: "article"; id: ArticleId };

export function getBasePrefix(): string {
  const base = import.meta.env.BASE_URL || BASE_PATH;
  return base.endsWith("/") ? base : `${base}/`;
}

export function getHomeHref(hash?: string): string {
  const prefix = getBasePrefix();
  return hash ? `${prefix}${hash}` : prefix;
}

export function getBlogHref(): string {
  return `${getBasePrefix()}blog/`;
}

export function getTagHref(tag: TagId): string {
  return `${getBasePrefix()}blog/tag/${tag}/`;
}

export type DownloadOs = "windows" | "macos" | "linux";

/** Direct installer link; /download/* redirects to the latest GitHub release asset (see _redirects). */
export function getDownloadHref(os: DownloadOs): string {
  return `${getBasePrefix()}download/${os}`;
}

export function getArticleHref(id: ArticleId): string {
  return `${getBasePrefix()}blog/${id}/`;
}

export function parseRoutePath(pathname: string): RouteView {
  let rel = pathname;
  const prefix = getBasePrefix();
  if (rel.startsWith(prefix)) {
    rel = rel.slice(prefix.length);
  } else if (rel.startsWith(BASE_PATH)) {
    rel = rel.slice(BASE_PATH.length);
  } else if (rel.startsWith("/")) {
    rel = rel.slice(1);
  }
  rel = rel.replace(/\/+$/, "").replace(/^index\.html$/, "");

  if (!rel) return { kind: "home" };
  if (rel === "blog") return { kind: "blog" };
  if (rel.startsWith("blog/tag/")) {
    const tag = getTagById(rel.slice("blog/tag/".length) as TagId);
    return tag ? { kind: "tag", tag: tag.id } : { kind: "blog" };
  }
  if (rel.startsWith("blog/")) {
    const slug = rel.slice("blog/".length);
    const match = BLOG_ARTICLES.find((a) => a.id === slug);
    if (match) return { kind: "article", id: match.id };
    return { kind: "blog" };
  }
  return { kind: "home" };
}

export interface PageSeo {
  routePath: string;
  title: string;
  description: string;
  canonical: string;
  ogType: "website" | "article";
  ogImage: string;
  ogImageAlt: string;
  ogImageWidth?: number;
  ogImageHeight?: number;
  keywords: string[];
  article?: {
    publishedTime: string;
    modifiedTime: string;
    section: string;
    tags: string[];
  };
  jsonLd: Record<string, unknown>;
}

const COVER_IMAGE = {
  url: absoluteUrl("kuro-cover.png"),
  alt: "Kuro Desktop, the free all-in-one PC game launcher",
  width: 1024,
  height: 576,
};

const ORG_ID = absoluteUrl("#organization");
const WEBSITE_ID = absoluteUrl("#website");
const SOFTWARE_ID = absoluteUrl("#software");
const BLOG_ID = absoluteUrl("blog/#blog");

const ORGANIZATION = {
  "@type": "Organization",
  "@id": ORG_ID,
  name: SITE_NAME,
  alternateName: ["Kuro Launcher", "Kuro Desktop"],
  url: absoluteUrl(),
  logo: {
    "@type": "ImageObject",
    url: absoluteUrl("kuro-logo.png"),
    width: 1024,
    height: 1024,
  },
  sameAs: [KURO_LINKS.github, KURO_LINKS.discord, KURO_LINKS.kofi],
};

const WEBSITE = {
  "@type": "WebSite",
  "@id": WEBSITE_ID,
  url: absoluteUrl(),
  // Google shows this as the site name; "Kuro" alone collides with Kuro Games
  name: "Kuro Launcher",
  alternateName: ["Kuro", "Kuro Desktop", "kurolauncher.xyz"],
  description:
    "Kuro is a free all-in-one PC game launcher for Windows, macOS and Linux with auto-clips, GPU instant replay and FPS boost.",
  inLanguage: "en",
  publisher: { "@id": ORG_ID },
};

const SOFTWARE_APP = {
  "@type": "SoftwareApplication",
  "@id": SOFTWARE_ID,
  name: "Kuro Desktop",
  alternateName: "Kuro Launcher",
  applicationCategory: "GameApplication",
  applicationSubCategory: "Game launcher",
  operatingSystem: "Windows 10, Windows 11, macOS, Linux",
  softwareVersion: SOFTWARE_VERSION,
  isAccessibleForFree: true,
  license: "https://polyformproject.org/licenses/noncommercial/1.0.0/",
  description:
    "Free, lightweight PC game launcher built with Tauri v2 (Rust) for Windows, macOS and Linux: every store in one library, Medal-style auto-clips, zero-copy GPU instant replay, Kuro Boost, playtime stats and Discord Rich Presence.",
  featureList: [
    "Unified library: Steam, Epic Games, Riot Games, Battle.net, Ubisoft Connect, EA App, GOG, Xbox / Microsoft Store, Rockstar Games Launcher, RecompLauncher, Prism Launcher and local .exe games",
    "Automatic clips: VALORANT kill feed, Counter-Strike 2, Dota 2 and League of Legends multi-kills",
    "Zero-copy GPU instant replay (NVENC, AMF, Quick Sync)",
    "Kuro Boost: dedicated GPU, high-performance power plan, background apps held back",
    "Playtime stats, activity heatmap and monthly Wrapped",
    "Discord Rich Presence and live Steam friends",
    "Signed silent auto-updates",
  ],
  keywords:
    "game launcher, all-in-one game launcher, free game launcher, PC game library, auto clips, instant replay, FPS boost, Steam, Epic Games, VALORANT, Linux game launcher",
  url: absoluteUrl(),
  downloadUrl: KURO_LINKS.release,
  installUrl: KURO_LINKS.release,
  image: COVER_IMAGE.url,
  screenshot: [
    absoluteUrl("screenshots/kuro-hero.png"),
    absoluteUrl("screenshots/kuro-library.png"),
    absoluteUrl("screenshots/kuro-replay.png"),
    absoluteUrl("screenshots/kuro-boost.png"),
  ],
  offers: {
    "@type": "Offer",
    price: "0",
    priceCurrency: "USD",
    availability: "https://schema.org/InStock",
  },
  author: { "@id": ORG_ID },
  publisher: { "@id": ORG_ID },
};

const HOME_KEYWORDS = [
  "game launcher",
  "all-in-one game launcher",
  "free PC game launcher",
  "Steam Epic launcher",
  "auto clips",
  "instant replay",
  "FPS boost",
  "Linux game launcher",
  "Playnite alternative",
  "GOG Galaxy alternative",
  "Medal alternative",
];

type Crumb = { name: string; url: string };

function breadcrumb(id: string, crumbs: Crumb[]) {
  return {
    "@type": "BreadcrumbList",
    "@id": id,
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: c.url,
    })),
  };
}

function articleImage(article: BlogArticle): { url: string; alt: string } {
  if (article.mediaType === "screenshot" && article.screenshotSrc) {
    // Social networks handle PNG best: point og:image at the PNG twin of the WebP shown on page
    const file = article.screenshotSrc
      .slice(article.screenshotSrc.indexOf("screenshots/"))
      .replace(/\.webp$/, ".png");
    return { url: absoluteUrl(file), alt: article.title };
  }
  return { url: COVER_IMAGE.url, alt: COVER_IMAGE.alt };
}

function wordCount(markdown: string): number {
  return markdown
    .replace(/[`*#>|_-]/g, " ")
    .split(/\s+/)
    .filter(Boolean).length;
}

function trimDescription(text: string): string {
  return text.length > 158 ? `${text.slice(0, 155).replace(/\s+\S*$/, "")}...` : text;
}

export function latestArticleDate(): string {
  return BLOG_ARTICLES.map((a) => a.dateIso).sort().reverse()[0] ?? "2026-12-10";
}

function articleSummaryNode(a: BlogArticle) {
  return {
    "@type": "BlogPosting",
    "@id": `${absoluteUrl(`blog/${a.id}/`)}#article`,
    headline: a.title,
    url: absoluteUrl(`blog/${a.id}/`),
    datePublished: a.dateIso,
  };
}

export function getPageSeo(route: RouteView): PageSeo {
  if (route.kind === "home") {
    const canonical = absoluteUrl();
    return {
      routePath: "/",
      title: "Kuro Launcher: Free All-in-One PC Game Launcher & Auto-Clips",
      description:
        "Every game from Steam, Epic, Riot, Battle.net, Xbox, GOG, EA & Ubisoft in one free launcher for Windows, macOS & Linux, with auto-clips, GPU replay & FPS boost.",
      canonical,
      ogType: "website",
      ogImage: COVER_IMAGE.url,
      ogImageAlt: COVER_IMAGE.alt,
      ogImageWidth: COVER_IMAGE.width,
      ogImageHeight: COVER_IMAGE.height,
      keywords: HOME_KEYWORDS,
      jsonLd: {
        "@context": "https://schema.org",
        "@graph": [
          ORGANIZATION,
          WEBSITE,
          SOFTWARE_APP,
          {
            "@type": ["WebPage", "FAQPage"],
            "@id": `${canonical}#webpage`,
            url: canonical,
            name: "Kuro Launcher: Free All-in-One PC Game Launcher & Auto-Clips",
            isPartOf: { "@id": WEBSITE_ID },
            about: { "@id": SOFTWARE_ID },
            primaryImageOfPage: { "@type": "ImageObject", url: COVER_IMAGE.url },
            inLanguage: "en",
            mainEntity: HOME_FAQ.map((f) => ({
              "@type": "Question",
              name: f.question,
              acceptedAnswer: { "@type": "Answer", text: f.answer },
            })),
          },
        ],
      },
    };
  }

  if (route.kind === "blog") {
    const canonical = absoluteUrl("blog/");
    return {
      routePath: "/blog/",
      title: "Kuro Blog — Game Launcher Guides, Auto-Clips & FPS Tips",
      description:
        "Guides for Kuro: VALORANT and CS2 auto-clips, zero-copy GPU replay, what really boosts FPS on a gaming laptop, every launcher supported, Linux and macOS.",
      canonical,
      ogType: "website",
      ogImage: COVER_IMAGE.url,
      ogImageAlt: COVER_IMAGE.alt,
      ogImageWidth: COVER_IMAGE.width,
      ogImageHeight: COVER_IMAGE.height,
      keywords: ["Kuro blog", "game launcher guide", ...BLOG_TAGS.map((t) => t.label)],
      jsonLd: {
        "@context": "https://schema.org",
        "@graph": [
          ORGANIZATION,
          WEBSITE,
          {
            "@type": "Blog",
            "@id": BLOG_ID,
            name: "Kuro Blog",
            url: canonical,
            description: "Guides and engineering notes for the Kuro PC game launcher.",
            publisher: { "@id": ORG_ID },
            inLanguage: "en",
            blogPost: BLOG_ARTICLES.map(articleSummaryNode),
          },
          {
            "@type": "CollectionPage",
            "@id": `${canonical}#webpage`,
            url: canonical,
            name: "Kuro Blog",
            isPartOf: { "@id": WEBSITE_ID },
            mainEntity: { "@id": BLOG_ID },
            breadcrumb: { "@id": `${canonical}#breadcrumb` },
            inLanguage: "en",
          },
          breadcrumb(`${canonical}#breadcrumb`, [
            { name: "Home", url: absoluteUrl() },
            { name: "Blog", url: canonical },
          ]),
        ],
      },
    };
  }

  if (route.kind === "tag") {
    const tag = getTagById(route.tag) ?? BLOG_TAGS[0];
    const canonical = absoluteUrl(`blog/tag/${tag.id}/`);
    const articles = getArticlesForTag(tag.id).map((id) => getArticleById(id));
    return {
      routePath: `/blog/tag/${tag.id}/`,
      title: `${tag.heading} | Kuro Blog`,
      description: trimDescription(tag.description),
      canonical,
      ogType: "website",
      ogImage: COVER_IMAGE.url,
      ogImageAlt: COVER_IMAGE.alt,
      ogImageWidth: COVER_IMAGE.width,
      ogImageHeight: COVER_IMAGE.height,
      keywords: [tag.label, `${tag.label} Kuro`, "game launcher"],
      jsonLd: {
        "@context": "https://schema.org",
        "@graph": [
          ORGANIZATION,
          WEBSITE,
          {
            "@type": "CollectionPage",
            "@id": `${canonical}#webpage`,
            url: canonical,
            name: tag.heading,
            description: tag.description,
            isPartOf: { "@id": WEBSITE_ID },
            breadcrumb: { "@id": `${canonical}#breadcrumb` },
            inLanguage: "en",
            mainEntity: {
              "@type": "ItemList",
              numberOfItems: articles.length,
              itemListElement: articles.map((a, i) => ({
                "@type": "ListItem",
                position: i + 1,
                url: absoluteUrl(`blog/${a.id}/`),
                name: a.title,
              })),
            },
          },
          breadcrumb(`${canonical}#breadcrumb`, [
            { name: "Home", url: absoluteUrl() },
            { name: "Blog", url: absoluteUrl("blog/") },
            { name: tag.label, url: canonical },
          ]),
        ],
      },
    };
  }

  const article = getArticleById(route.id);
  const canonical = absoluteUrl(`blog/${article.id}/`);
  const image = articleImage(article);
  const tags = getArticleTags(article.id);
  const section = article.categoryLabel.split("·")[0].trim();

  return {
    routePath: `/blog/${article.id}/`,
    title: `${article.title} | Kuro`,
    description: trimDescription(article.summary),
    canonical,
    ogType: "article",
    ogImage: image.url,
    ogImageAlt: image.alt,
    ...(image.url === COVER_IMAGE.url
      ? { ogImageWidth: COVER_IMAGE.width, ogImageHeight: COVER_IMAGE.height }
      : {}),
    keywords: tags.map((t) => t.label),
    article: {
      publishedTime: article.dateIso,
      modifiedTime: article.dateIso,
      section,
      tags: tags.map((t) => t.label),
    },
    jsonLd: {
      "@context": "https://schema.org",
      "@graph": [
        ORGANIZATION,
        WEBSITE,
        {
          "@type": "BlogPosting",
          "@id": `${canonical}#article`,
          headline: article.title,
          description: article.summary,
          image: { "@type": "ImageObject", url: image.url },
          datePublished: article.dateIso,
          dateModified: article.dateIso,
          inLanguage: "en",
          articleSection: section,
          keywords: tags.map((t) => t.label).join(", "),
          wordCount: wordCount(article.markdown),
          author: { "@id": ORG_ID },
          publisher: { "@id": ORG_ID },
          isPartOf: { "@id": BLOG_ID },
          about: { "@id": SOFTWARE_ID },
          mainEntityOfPage: { "@id": `${canonical}#webpage` },
        },
        {
          "@type": "WebPage",
          "@id": `${canonical}#webpage`,
          url: canonical,
          name: article.title,
          isPartOf: { "@id": WEBSITE_ID },
          breadcrumb: { "@id": `${canonical}#breadcrumb` },
          inLanguage: "en",
        },
        breadcrumb(`${canonical}#breadcrumb`, [
          { name: "Home", url: absoluteUrl() },
          { name: "Blog", url: absoluteUrl("blog/") },
          { name: article.title, url: canonical },
        ]),
      ],
    },
  };
}


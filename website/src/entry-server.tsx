import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import App from "./App";
import { BLOG_ARTICLES } from "./data/kuroBlog";
import { BLOG_TAGS, getArticleTags, getArticlesForTag } from "./data/blogTags";
import { HOME_FAQ } from "./data/faq";
import {
  BASE_PATH,
  SITE_NAME,
  SITE_ORIGIN,
  absoluteUrl,
  getPageSeo,
  latestArticleDate,
  type PageSeo,
} from "./data/seo";

export interface PrerenderRoute {
  outFile: string;
  pathname: string;
  lastmod: string;
  priority: string;
  changefreq: "daily" | "weekly" | "monthly";
  seo: PageSeo;
}

export function render(pathname: string): string {
  return renderToString(
    <StrictMode>
      <App initialPath={pathname} />
    </StrictMode>
  );
}

export function getPrerenderRoutes(): PrerenderRoute[] {
  const latest = latestArticleDate();
  const routes: PrerenderRoute[] = [
    {
      outFile: "index.html",
      pathname: BASE_PATH,
      lastmod: latest,
      priority: "1.0",
      changefreq: "weekly",
      seo: getPageSeo({ kind: "home" }),
    },
    {
      outFile: "blog/index.html",
      pathname: `${BASE_PATH}blog/`,
      lastmod: latest,
      priority: "0.8",
      changefreq: "weekly",
      seo: getPageSeo({ kind: "blog" }),
    },
  ];

  for (const article of BLOG_ARTICLES) {
    routes.push({
      outFile: `blog/${article.id}/index.html`,
      pathname: `${BASE_PATH}blog/${article.id}/`,
      lastmod: article.dateIso,
      priority: "0.7",
      changefreq: "monthly",
      seo: getPageSeo({ kind: "article", id: article.id }),
    });
  }

  for (const tag of BLOG_TAGS) {
    const dates = getArticlesForTag(tag.id)
      .map((id) => BLOG_ARTICLES.find((a) => a.id === id)?.dateIso ?? latest)
      .sort();
    routes.push({
      outFile: `blog/tag/${tag.id}/index.html`,
      pathname: `${BASE_PATH}blog/tag/${tag.id}/`,
      lastmod: dates[dates.length - 1] ?? latest,
      priority: "0.5",
      changefreq: "weekly",
      seo: getPageSeo({ kind: "tag", tag: tag.id }),
    });
  }

  return routes;
}

/** Data for the RSS feed and llms.txt, generated next to the pages. */
export function getFeedData() {
  return {
    siteName: SITE_NAME,
    origin: SITE_ORIGIN,
    home: absoluteUrl(),
    blog: absoluteUrl("blog/"),
    articles: [...BLOG_ARTICLES]
      .sort((a, b) => b.dateIso.localeCompare(a.dateIso))
      .map((a) => ({
        title: a.title,
        url: absoluteUrl(`blog/${a.id}/`),
        dateIso: a.dateIso,
        summary: a.summary,
        tags: getArticleTags(a.id).map((t) => t.label),
      })),
    tags: BLOG_TAGS.map((t) => ({
      label: t.label,
      url: absoluteUrl(`blog/tag/${t.id}/`),
      description: t.description,
    })),
    faq: HOME_FAQ,
  };
}

export const SITEMAP_ORIGIN = SITE_ORIGIN;

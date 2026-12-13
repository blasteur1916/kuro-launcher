import { useEffect } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { BLOG_ARTICLES, getArticleById, type ArticleId } from "../data/kuroBlog";
import type { PaletteConfig } from "../data/kuroData";
import { getArticleTags, getRelatedArticleIds, type TagId } from "../data/blogTags";
import { getArticleHref, getBlogHref, getHomeHref, getTagHref } from "../data/seo";
import { MarkdownRenderer } from "./MarkdownRenderer";
import { ArticleCover } from "./ArticleCover";

interface ArticlePageProps {
  articleId: ArticleId;
  from: "home" | "blog";
  palette: PaletteConfig;
  onBack: () => void;
  onOpenBlog: () => void;
  onSelectTag: (tag: TagId) => void;
  onSelectArticle: (id: ArticleId) => void;
}

export function ArticlePage({
  articleId,
  from,
  palette,
  onBack,
  onOpenBlog,
  onSelectTag,
  onSelectArticle,
}: ArticlePageProps) {
  const article = getArticleById(articleId);
  const idx = BLOG_ARTICLES.findIndex((a) => a.id === article.id);
  const nextArticle =
    idx >= 0 && idx < BLOG_ARTICLES.length - 1 ? BLOG_ARTICLES[idx + 1] : BLOG_ARTICLES[0];
  const tags = getArticleTags(article.id);
  const related = getRelatedArticleIds(article.id).map((id) => getArticleById(id));

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [articleId]);

  return (
    <main className="w-full max-w-[780px] mx-auto px-5 sm:px-8 pt-10 sm:pt-14 pb-24">
      {/* Top Back Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-10">
        <a
          href={from === "blog" ? getBlogHref() : getHomeHref("#ecosystem")}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            onBack();
          }}
          className="kuro-press inline-flex items-center gap-2 px-4 py-2 rounded-full bg-[#2c2c2c] hover:bg-[#383838] text-sm font-medium text-[#f5f5f5]"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>{from === "blog" ? "Back to blog" : "Back"}</span>
        </a>

        {from !== "blog" && (
          <a
            href={getBlogHref()}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              onOpenBlog();
            }}
            className="text-sm font-medium hover:opacity-75 transition-opacity"
            style={{ color: palette.accentHex }}
          >
            All articles →
          </a>
        )}
      </div>

      {/* Article Header */}
      <article>
        <header className="space-y-4 mb-8">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span
              className="inline-flex items-center rounded-full bg-[#2a2a2a] px-3 py-1 font-semibold"
              style={{ color: palette.accentHex }}
            >
              {article.categoryLabel}
            </span>
            <time dateTime={article.dateIso} className="text-[#9e9e9e] font-medium">
              {article.date}
            </time>
            <span className="text-[#6e6e6e]">·</span>
            <span className="font-mono text-[#9e9e9e]">{article.readTime}</span>
          </div>

          <h1
            className="font-semibold text-[32px] sm:text-[46px] leading-[1.04] tracking-[-0.045em] text-[#f5f5f5]"
            style={{ textWrap: "balance" }}
          >
            {article.title}
          </h1>

          <p className="text-[17px] sm:text-[18px] leading-[1.6] text-[#c8c8c8]">
            {article.summary}
          </p>

          <ul aria-label="Topics" className="flex flex-wrap gap-2 pt-1">
            {tags.map((t) => (
              <li key={t.id}>
                <a
                  href={getTagHref(t.id)}
                  rel="tag"
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                    e.preventDefault();
                    onSelectTag(t.id);
                  }}
                  className="inline-flex px-3 py-1 rounded-full bg-[#2a2a2a] hover:bg-[#363636] text-[12.5px] font-medium text-[#d4d4d4] hover:text-white transition-colors"
                >
                  #{t.label}
                </a>
              </li>
            ))}
          </ul>
        </header>

        {/* Identical cover as the clicked card */}
        <div className="mb-10">
          <ArticleCover articleId={article.id} size="hero" palette={palette} />
        </div>

        {/* Markdown Body */}
        <MarkdownRenderer content={article.markdown} palette={palette} />

        {related.length > 0 && (
          <aside aria-labelledby="related-heading" className="mt-14">
            <h2
              id="related-heading"
              className="text-[20px] font-semibold tracking-[-0.03em] text-[#f5f5f5] mb-4"
            >
              Related articles
            </h2>
            <ul className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {related.map((r) => (
                <li key={r.id}>
                  <a
                    href={getArticleHref(r.id)}
                    onClick={(e) => {
                      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                      e.preventDefault();
                      onSelectArticle(r.id);
                    }}
                    className="flex h-full flex-col justify-between gap-4 rounded-[18px] bg-[#262626] hover:bg-[#303030] p-4 transition-colors"
                  >
                    <span className="text-[15px] font-semibold leading-[1.25] tracking-[-0.02em] text-[#f0f0f0]">
                      {r.title}
                    </span>
                    <time dateTime={r.dateIso} className="text-[12px] text-[#9e9e9e]">
                      {r.date}
                    </time>
                  </a>
                </li>
              ))}
            </ul>
          </aside>
        )}

        {/* Bottom Back + Next Article */}
        <footer className="mt-14 pt-8 border-t border-white/[0.08] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <a
            href={from === "blog" ? getBlogHref() : getHomeHref("#ecosystem")}
            onClick={(e) => {
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              onBack();
            }}
            className="kuro-press inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#2c2c2c] hover:bg-[#383838] text-sm font-semibold text-[#f5f5f5]"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{from === "blog" ? "Back to blog" : "Back to home"}</span>
          </a>

          {nextArticle && nextArticle.id !== article.id && (
            <a
              href={getArticleHref(nextArticle.id)}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
                e.preventDefault();
                onSelectArticle(nextArticle.id);
              }}
              className="kuro-press inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full bg-[#262626] hover:bg-[#323232] text-sm font-medium text-[#e4e4e4]"
            >
              <span className="truncate max-w-[260px]">
                Next: {nextArticle.title}
              </span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </a>
          )}
        </footer>
      </article>
    </main>
  );
}

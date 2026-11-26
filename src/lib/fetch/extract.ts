/**
 * Main-content extraction from fetched HTML.
 *
 * Uses Mozilla Readability with a lightweight DOM (linkedom), then falls back
 * to a conservative tag-stripping pass when Readability cannot identify an
 * article. Text is capped at 20,000 characters per the PRD.
 */

import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";

export const MAX_EXTRACTED_CHARS = 20_000;

export interface ExtractedPage {
  title: string;
  text: string;
  excerpt: string;
  byline?: string;
  siteName?: string;
  publishedAt?: string;
}

export function normalizeWhitespace(value: string): string {
  return value
    .replace(/\u00a0/g, " ")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function normalizeDate(raw: string | undefined): string | undefined {
  if (raw === undefined || raw.trim().length === 0) {
    return undefined;
  }
  const parsed = new Date(raw.trim());
  if (Number.isNaN(parsed.getTime())) {
    return raw.trim();
  }
  return parsed.toISOString();
}

function metaContent(
  document: Document,
  selectors: string[],
): string | undefined {
  for (const selector of selectors) {
    const element = document.querySelector(selector);
    const content =
      element?.getAttribute("content") ?? element?.getAttribute("datetime");
    if (content !== null && content !== undefined && content.trim().length > 0) {
      return content.trim();
    }
  }
  return undefined;
}

function findJsonLdDate(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findJsonLdDate(item);
      if (found !== undefined) {
        return found;
      }
    }
    return undefined;
  }

  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const date = record["datePublished"] ?? record["dateCreated"];
    if (typeof date === "string" && date.trim().length > 0) {
      return date.trim();
    }
    for (const nested of Object.values(record)) {
      const found = findJsonLdDate(nested);
      if (found !== undefined) {
        return found;
      }
    }
  }

  return undefined;
}

function extractPublishedAt(document: Document): string | undefined {
  const fromMeta = metaContent(document, [
    'meta[property="article:published_time"]',
    'meta[name="article:published_time"]',
    'meta[itemprop="datePublished"]',
    'meta[name="date"]',
    'meta[name="pubdate"]',
    "time[datetime]",
  ]);

  if (fromMeta !== undefined) {
    return normalizeDate(fromMeta);
  }

  for (const script of document.querySelectorAll(
    'script[type="application/ld+json"]',
  )) {
    const raw = script.textContent;
    if (raw === null || raw.trim().length === 0) {
      continue;
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      const date = findJsonLdDate(parsed);
      if (date !== undefined) {
        return normalizeDate(date);
      }
    } catch {
      // Ignore malformed JSON-LD blocks.
    }
  }

  return undefined;
}

function fallbackText(document: Document): string {
  for (const element of document.querySelectorAll(
    "script,style,noscript,svg,nav,footer,header,aside,form",
  )) {
    element.remove();
  }
  return document.body?.textContent ?? document.documentElement?.textContent ?? "";
}

export function extractMainContent(
  html: string,
  url?: string,
): ExtractedPage {
  const { document } = parseHTML(html);

  if (url !== undefined && document.head !== null) {
    const base = document.createElement("base");
    base.setAttribute("href", url);
    document.head.appendChild(base);
  }

  const publishedAt = extractPublishedAt(document);
  const metaTitle = metaContent(document, [
    'meta[property="og:title"]',
    'meta[name="twitter:title"]',
  ]);
  const siteName = metaContent(document, [
    'meta[property="og:site_name"]',
    'meta[name="application-name"]',
  ]);

  const headingTitle = normalizeWhitespace(
    document.querySelector("h1")?.textContent ?? "",
  );
  let title = headingTitle.length > 0 ? headingTitle : metaTitle ?? document.title ?? "";
  let text = "";
  let excerpt = "";
  let byline: string | undefined;

  try {
    // linkedom implements the DOM surface Readability uses; the cast is only
    // needed because the two type packages describe different Document types.
    const reader = new Readability(document as unknown as Document, {
      charThreshold: 100,
    });
    const article = reader.parse();
    if (article !== null) {
      const articleTitle =
        typeof article.title === "string" ? article.title.trim() : "";
      if (title.length === 0 && articleTitle.length > 0) {
        title = articleTitle;
      }
      text =
        typeof article.textContent === "string" ? article.textContent : "";
      excerpt = typeof article.excerpt === "string" ? article.excerpt : "";
      const articleByline =
        typeof article.byline === "string" ? article.byline.trim() : "";
      byline = articleByline.length > 0 ? articleByline : undefined;
    }
  } catch {
    // Fall back to tag stripping below.
  }

  if (text.trim().length === 0) {
    text = fallbackText(document as unknown as Document);
  }

  const normalizedText = normalizeWhitespace(text).slice(0, MAX_EXTRACTED_CHARS);
  const normalizedExcerpt = normalizeWhitespace(excerpt).slice(0, 500);

  return {
    title: normalizeWhitespace(title).slice(0, 500),
    text: normalizedText,
    excerpt: normalizedExcerpt,
    ...(byline !== undefined ? { byline } : {}),
    ...(siteName !== undefined ? { siteName } : {}),
    ...(publishedAt !== undefined ? { publishedAt } : {}),
  };
}

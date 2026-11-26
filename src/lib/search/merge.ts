import { getDomain } from "tldts";
import type { SearchResult } from "./types";

export interface MergedSearchResult extends SearchResult {
  canonicalUrl: string;
  domain: string;
  rrfScore: number;
  providers: string[];
}

const TRACKING_PARAMS = new Set([
  "fbclid",
  "gclid",
  "dclid",
  "msclkid",
  "mc_cid",
  "mc_eid",
  "igshid",
  "ref_src",
  "ref_url",
]);

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith("utm_") || TRACKING_PARAMS.has(lower);
}

/**
 * Returns a canonical URL used for deduplication: lowercased host, no `www.`,
 * no fragment, no tracking parameters, sorted query parameters, and no
 * trailing slash on non-root paths.
 */
export function canonicalizeUrl(rawUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return null;
  }

  url.protocol = url.protocol.toLowerCase();
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  url.hash = "";

  for (const name of [...url.searchParams.keys()]) {
    if (isTrackingParam(name)) {
      url.searchParams.delete(name);
    }
  }

  url.searchParams.sort();

  if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }

  return url.toString();
}

/**
 * Returns the registrable domain (eTLD+1) for a URL or hostname. IP addresses
 * and single-label hosts are returned unchanged.
 */
export function getRegistrableDomain(urlOrHost: string): string {
  let host = urlOrHost.trim().toLowerCase();

  try {
    host = new URL(urlOrHost).hostname.toLowerCase();
  } catch {
    // Input is already a hostname.
  }

  host = host.replace(/^www\./, "");
  return getDomain(host, { allowPrivateDomains: true }) ?? host;
}

/**
 * Merges result lists with reciprocal rank fusion, deduplicates by canonical
 * URL, and keeps the first non-empty title and snippet for each URL.
 */
export function mergeSearchResults(
  lists: SearchResult[][],
  k = 60,
): MergedSearchResult[] {
  const merged = new Map<
    string,
    {
      result: SearchResult;
      score: number;
      providers: Set<string>;
    }
  >();

  for (const list of lists) {
    const seen = new Set<string>();

    for (const item of list) {
      const canonicalUrl = canonicalizeUrl(item.url);
      if (canonicalUrl === null || seen.has(canonicalUrl)) {
        continue;
      }
      seen.add(canonicalUrl);

      const contribution = 1 / (k + Math.max(item.rank, 1));
      const existing = merged.get(canonicalUrl);

      if (existing === undefined) {
        merged.set(canonicalUrl, {
          result: { ...item, url: canonicalUrl },
          score: contribution,
          providers: new Set([item.provider]),
        });
        continue;
      }

      existing.score += contribution;
      existing.providers.add(item.provider);

      if (existing.result.title.length === 0 && item.title.length > 0) {
        existing.result.title = item.title;
      }
      if (existing.result.snippet.length === 0 && item.snippet.length > 0) {
        existing.result.snippet = item.snippet;
      }
      if (
        existing.result.publishedAt === undefined &&
        item.publishedAt !== undefined
      ) {
        existing.result.publishedAt = item.publishedAt;
      }
    }
  }

  return [...merged.entries()]
    .map(([canonicalUrl, entry]) => ({
      ...entry.result,
      canonicalUrl,
      domain: getRegistrableDomain(canonicalUrl),
      rrfScore: entry.score,
      providers: [...entry.providers],
    }))
    .sort((a, b) => b.rrfScore - a.rrfScore);
}

export interface DiverseSelectionOptions {
  maxResults?: number;
  maxPerDomain?: number;
}

/**
 * Selects the top results with at most `maxPerDomain` results per registrable
 * domain. Defaults match the pipeline: six sources, one per domain.
 */
export function selectDiverseResults(
  results: MergedSearchResult[],
  options: DiverseSelectionOptions = {},
): MergedSearchResult[] {
  const maxResults = options.maxResults ?? 6;
  const maxPerDomain = options.maxPerDomain ?? 1;
  const domainCounts = new Map<string, number>();
  const selected: MergedSearchResult[] = [];

  for (const result of results) {
    const count = domainCounts.get(result.domain) ?? 0;
    if (count >= maxPerDomain) {
      continue;
    }
    domainCounts.set(result.domain, count + 1);
    selected.push(result);
    if (selected.length >= maxResults) {
      break;
    }
  }

  return selected;
}

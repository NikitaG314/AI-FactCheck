/**
 * Retrieval: search all providers for every query, merge with reciprocal rank
 * fusion, select diverse domains, then fetch pages and select passages.
 *
 * Fetch failures are non-fatal: the provider snippet is used with
 * `fullText: false`. A replay miss is fatal so replay mode never falls back to
 * live network access.
 */

import { PipelineError } from "@/lib/errors";
import { extractMainContent } from "@/lib/fetch/extract";
import {
  selectPassages,
  type Passage,
} from "@/lib/fetch/passages";
import { replayPage, type ReplayStore } from "@/lib/replay";
import { safeFetch } from "@/lib/security/ssrf";
import {
  mergeSearchResults,
  searchAll,
  selectDiverseResults,
  type MergedSearchResult,
  type SearchProvider,
  type SearchResult,
} from "@/lib/search";
import { resolveSourceTier } from "@/lib/sources/tiers";
import type { StepTrace } from "@/lib/trace";
import { mapWithConcurrency } from "./concurrency";
import type { Claim, Source } from "./types";

export interface FetchedPage {
  title: string;
  text: string;
  publishedAt?: string;
  isPdf?: boolean;
}

interface PageLoad {
  title: string;
  publishedAt?: string;
  fullText: boolean;
  passages: Passage[];
}

export interface RetrieveSourcesArgs {
  claim: Claim;
  queries: string[];
  searchProviders: SearchProvider[];
  store?: ReplayStore;
  fetchPage?: (url: string) => Promise<FetchedPage>;
  maxSources?: number;
  maxPerDomain?: number;
  fetchConcurrency?: number;
  signal?: AbortSignal;
  now?: () => Date;
}

export interface RetrieveSourcesResult {
  sources: Source[];
  traces: StepTrace[];
}

async function defaultFetchPage(url: string): Promise<FetchedPage> {
  const response = await safeFetch(url);
  if (response.isPdf || typeof response.body !== "string") {
    return { title: "", text: "", isPdf: true };
  }
  const page = extractMainContent(response.body, url);
  return {
    title: page.title,
    text: page.text,
    publishedAt: page.publishedAt,
  };
}

function snippetPassages(snippet: string, claimText: string): Passage[] {
  const selected = selectPassages(snippet, claimText);
  if (selected.length > 0) {
    return selected;
  }

  const trimmed = snippet.replace(/\s+/g, " ").trim().slice(0, 1_000);
  return trimmed.length > 0
    ? [{ text: trimmed, score: 0, index: 0 }]
    : [];
}

async function loadSource(
  result: MergedSearchResult,
  args: RetrieveSourcesArgs,
): Promise<Source> {
  const fetchPage = args.fetchPage ?? defaultFetchPage;

  const live = async (): Promise<PageLoad> => {
    const page = await fetchPage(result.url);

    if (page.isPdf === true || page.text.trim().length === 0) {
      return {
        title: page.title,
        publishedAt: page.publishedAt,
        fullText: false,
        passages: snippetPassages(result.snippet, args.claim.text),
      };
    }

    const passages = selectPassages(page.text, args.claim.text);
    if (passages.length === 0) {
      return {
        title: page.title,
        publishedAt: page.publishedAt,
        fullText: false,
        passages: snippetPassages(result.snippet, args.claim.text),
      };
    }

    return {
      title: page.title,
      publishedAt: page.publishedAt,
      fullText: true,
      passages,
    };
  };

  let loaded: PageLoad;
  try {
    loaded = args.store
      ? await replayPage(
          args.store,
          {
            url: result.url,
            claim: args.claim.text,
            maxChars: 4_000,
          },
          live,
        )
      : await live();
  } catch (err) {
    if (err instanceof PipelineError && err.code === "REPLAY_MISS") {
      throw err;
    }
    loaded = {
      title: result.title,
      publishedAt: result.publishedAt,
      fullText: false,
      passages: snippetPassages(result.snippet, args.claim.text),
    };
  }

  const publishedAt = loaded.publishedAt ?? result.publishedAt;
  const now = args.now ?? (() => new Date());

  return {
    url: result.url,
    domain: result.domain,
    tier: resolveSourceTier(result.url),
    title: loaded.title.trim().length > 0 ? loaded.title : result.title,
    snippet: result.snippet,
    ...(publishedAt !== undefined ? { publishedAt } : {}),
    provider:
      result.providers.length > 0 ? result.providers.join(",") : "unknown",
    fullText: loaded.fullText,
    retrievedAt: now().toISOString(),
    passages: loaded.passages,
  };
}

export async function retrieveSources(
  args: RetrieveSourcesArgs,
): Promise<RetrieveSourcesResult> {
  const maxSources = args.maxSources ?? 6;
  const maxPerDomain = args.maxPerDomain ?? 1;

  const searchStartedAt = new Date().toISOString();
  const searchStart = performance.now();

  const settled = await Promise.allSettled(
    args.queries.map((query) =>
      searchAll(query, args.searchProviders, { signal: args.signal }),
    ),
  );

  const lists: SearchResult[][] = [];
  let failedQueries = 0;

  for (const outcome of settled) {
    if (outcome.status === "fulfilled") {
      lists.push(outcome.value);
    } else {
      failedQueries += 1;
    }
  }

  if (lists.length === 0) {
    throw new PipelineError({
      step: "search",
      code: "SEARCH_UNAVAILABLE",
      message: `All ${args.queries.length} search queries failed`,
      retryable: true,
    });
  }

  const merged = mergeSearchResults(lists);
  const selected = selectDiverseResults(merged, {
    maxResults: maxSources,
    maxPerDomain,
  });

  const searchTrace: StepTrace = {
    step: "search",
    startedAt: searchStartedAt,
    endedAt: new Date().toISOString(),
    durationMs: Math.round(performance.now() - searchStart),
    meta: {
      queries: args.queries.length,
      failedQueries,
      mergedResults: merged.length,
      selected: selected.length,
    },
  };

  const fetchStartedAt = new Date().toISOString();
  const fetchStart = performance.now();

  const sources = await mapWithConcurrency(
    selected,
    args.fetchConcurrency ?? 3,
    (result) => loadSource(result, args),
  );

  const fetchTrace: StepTrace = {
    step: "fetch_pages",
    startedAt: fetchStartedAt,
    endedAt: new Date().toISOString(),
    durationMs: Math.round(performance.now() - fetchStart),
    meta: {
      attempted: selected.length,
      fullText: sources.filter((source) => source.fullText).length,
      snippetFallback: sources.filter((source) => !source.fullText).length,
    },
  };

  return { sources, traces: [searchTrace, fetchTrace] };
}

import { PipelineError } from "@/lib/errors";
import { ExaProvider } from "./exa";
import { SerperProvider } from "./serper";
import { TavilyProvider } from "./tavily";
import type { SearchOptions, SearchProvider, SearchResult } from "./types";

export type { SearchOptions, SearchProvider, SearchResult } from "./types";
export {
  canonicalizeUrl,
  getRegistrableDomain,
  mergeSearchResults,
  selectDiverseResults,
  type DiverseSelectionOptions,
  type MergedSearchResult,
} from "./merge";
export { ExaProvider } from "./exa";
export { SerperProvider } from "./serper";
export { TavilyProvider } from "./tavily";

/**
 * Builds the list of configured search providers. Providers without an API key
 * are omitted, so the pipeline degrades gracefully when only some are set.
 */
export function createSearchProviders(
  env: Record<string, string | undefined> = process.env,
): SearchProvider[] {
  const providers: SearchProvider[] = [];

  const tavily = new TavilyProvider(env["TAVILY_API_KEY"]);
  if (tavily.isConfigured) {
    providers.push(tavily);
  }

  const serper = new SerperProvider(env["SERPER_API_KEY"]);
  if (serper.isConfigured) {
    providers.push(serper);
  }

  const exa = new ExaProvider(env["EXA_API_KEY"]);
  if (exa.isConfigured) {
    providers.push(exa);
  }

  return providers;
}

/**
 * Runs all providers in parallel for one query. A provider failure is
 * non-fatal; the error is only surfaced when every provider fails.
 */
export async function searchAll(
  query: string,
  providers: SearchProvider[],
  options: SearchOptions = {},
): Promise<SearchResult[]> {
  if (providers.length === 0) {
    throw new PipelineError({
      step: "search",
      code: "SEARCH_UNAVAILABLE",
      message: "No search providers are configured",
      retryable: false,
    });
  }

  const settled = await Promise.allSettled(
    providers.map((provider) => provider.search(query, options)),
  );

  const results: SearchResult[] = [];
  let fulfilled = 0;
  let lastError: unknown;

  for (const outcome of settled) {
    if (outcome.status === "fulfilled") {
      fulfilled += 1;
      results.push(...outcome.value);
    } else {
      lastError = outcome.reason;
    }
  }

  if (fulfilled === 0) {
    throw new PipelineError({
      step: "search",
      code: "SEARCH_UNAVAILABLE",
      message: `All search providers failed: ${
        lastError instanceof Error ? lastError.message : String(lastError)
      }`,
      retryable: true,
      cause: lastError,
    });
  }

  return results;
}

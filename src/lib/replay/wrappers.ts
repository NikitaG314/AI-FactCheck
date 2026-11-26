import type {
  GenerateObjectArgs,
  GenerateObjectResult,
  LLMProvider,
} from "@/lib/llm/types";
import type { SearchOptions, SearchProvider, SearchResult } from "@/lib/search/types";
import { hashData } from "./canonical";
import type { PageReplayRequest } from "./types";
import type { ReplayStore } from "./store";

/**
 * Wraps an LLM provider so every structured call goes through the replay
 * store. Images are represented by a hash, never by their bytes.
 */
export function wrapLLMProvider(
  provider: LLMProvider,
  store: ReplayStore,
): LLMProvider {
  return {
    name: provider.name,
    supportsVision: provider.supportsVision,
    generateObject<T>(
      args: GenerateObjectArgs<T>,
    ): Promise<GenerateObjectResult<T>> {
      const request = {
        provider: provider.name,
        model: args.model,
        schemaName: args.schemaName ?? "anonymous",
        system: args.prompt.system ?? null,
        prompt: args.prompt.prompt,
        images: (args.prompt.images ?? []).map((image) => ({
          mimeType: image.mimeType,
          sha256: hashData(image.data),
        })),
      };

      return store.run<GenerateObjectResult<T>>("llm", request, () =>
        provider.generateObject(args),
      );
    },
  };
}

/**
 * Wraps a search provider so every query goes through the replay store.
 */
export function wrapSearchProvider(
  provider: SearchProvider,
  store: ReplayStore,
): SearchProvider {
  return {
    name: provider.name,
    search(
      query: string,
      options: SearchOptions = {},
    ): Promise<SearchResult[]> {
      const request = {
        provider: provider.name,
        query,
        maxResults: options.maxResults ?? null,
      };

      return store.run<SearchResult[]>("search", request, () =>
        provider.search(query, options),
      );
    },
  };
}

/**
 * Wraps a page fetch plus passage selection. The recorded response should
 * contain only the passages sent to the classifier, not the full page.
 */
export function replayPage<T>(
  store: ReplayStore,
  request: PageReplayRequest,
  live: () => Promise<T>,
): Promise<T> {
  return store.run<T>("page_fetch", request, live);
}

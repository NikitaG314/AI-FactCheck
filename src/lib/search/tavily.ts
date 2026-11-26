import { z } from "zod/v4";
import { PipelineError } from "@/lib/errors";
import { postJson, safeHttpUrl } from "./http";
import type { SearchOptions, SearchProvider, SearchResult } from "./types";

const TavilyResponse = z.object({
  results: z.array(
    z.object({
      title: z.string().optional(),
      url: z.string(),
      content: z.string().optional(),
      published_date: z.string().optional(),
    }),
  ),
});

export class TavilyProvider implements SearchProvider {
  readonly name = "tavily";
  private readonly apiKey: string | undefined;

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? process.env["TAVILY_API_KEY"];
  }

  get isConfigured(): boolean {
    return typeof this.apiKey === "string" && this.apiKey.length > 0;
  }

  async search(
    query: string,
    options: SearchOptions = {},
  ): Promise<SearchResult[]> {
    if (!this.isConfigured) {
      throw new PipelineError({
        step: "search",
        code: "SEARCH_UNAVAILABLE",
        message: "TAVILY_API_KEY is not configured",
        retryable: false,
      });
    }

    const response = await postJson(
      "https://api.tavily.com/search",
      {
        api_key: this.apiKey,
        query,
        search_depth: "basic",
        max_results: options.maxResults ?? 5,
        include_answer: false,
        include_raw_content: false,
      },
      {},
      TavilyResponse,
      { signal: options.signal },
    );

    const results: SearchResult[] = [];
    for (const [index, item] of response.results.entries()) {
      const url = safeHttpUrl(item.url);
      if (url === null) {
        continue;
      }
      results.push({
        title: item.title?.trim() ?? "",
        url,
        snippet: item.content?.trim() ?? "",
        publishedAt: item.published_date,
        provider: this.name,
        rank: index + 1,
      });
    }
    return results;
  }
}

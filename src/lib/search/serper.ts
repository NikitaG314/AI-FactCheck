import { z } from "zod/v4";
import { PipelineError } from "@/lib/errors";
import { postJson, safeHttpUrl } from "./http";
import type { SearchOptions, SearchProvider, SearchResult } from "./types";

const SerperResponse = z.object({
  organic: z
    .array(
      z.object({
        title: z.string().optional(),
        link: z.string(),
        snippet: z.string().optional(),
        date: z.string().optional(),
      }),
    )
    .optional(),
});

export class SerperProvider implements SearchProvider {
  readonly name = "serper";
  private readonly apiKey: string | undefined;

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? process.env["SERPER_API_KEY"];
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
        message: "SERPER_API_KEY is not configured",
        retryable: false,
      });
    }

    const response = await postJson(
      "https://google.serper.dev/search",
      {
        q: query,
        num: options.maxResults ?? 5,
      },
      { "x-api-key": this.apiKey ?? "" },
      SerperResponse,
      { signal: options.signal },
    );

    const results: SearchResult[] = [];
    for (const [index, item] of (response.organic ?? []).entries()) {
      const url = safeHttpUrl(item.link);
      if (url === null) {
        continue;
      }
      results.push({
        title: item.title?.trim() ?? "",
        url,
        snippet: item.snippet?.trim() ?? "",
        publishedAt: item.date,
        provider: this.name,
        rank: index + 1,
      });
    }
    return results;
  }
}

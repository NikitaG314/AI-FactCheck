import { z } from "zod/v4";
import { PipelineError } from "@/lib/errors";
import { postJson, safeHttpUrl } from "./http";
import type { SearchOptions, SearchProvider, SearchResult } from "./types";

const ExaResponse = z.object({
  results: z.array(
    z.object({
      title: z.string().optional(),
      url: z.string(),
      text: z.string().optional(),
      publishedDate: z.string().optional(),
    }),
  ),
});

export class ExaProvider implements SearchProvider {
  readonly name = "exa";
  private readonly apiKey: string | undefined;

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? process.env["EXA_API_KEY"];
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
        message: "EXA_API_KEY is not configured",
        retryable: false,
      });
    }

    const response = await postJson(
      "https://api.exa.ai/search",
      {
        query,
        numResults: options.maxResults ?? 5,
        contents: { text: { maxCharacters: 1000 } },
      },
      { "x-api-key": this.apiKey ?? "" },
      ExaResponse,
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
        snippet: item.text?.trim() ?? "",
        publishedAt: item.publishedDate,
        provider: this.name,
        rank: index + 1,
      });
    }
    return results;
  }
}

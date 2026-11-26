import { afterEach, describe, expect, it, vi } from "vitest";
import { ExaProvider } from "./exa";
import { createSearchProviders, searchAll } from "./index";
import { SerperProvider } from "./serper";
import { TavilyProvider } from "./tavily";
import type { SearchProvider, SearchResult } from "./types";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("TavilyProvider", () => {
  it("maps results and sends the API key in the body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        results: [
          {
            title: "Official data",
            url: "https://example.gov/data",
            content: "The statistic is 42 percent.",
            published_date: "2026-01-01",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const provider = new TavilyProvider("tavily-key");
    const results = await provider.search("statistic", { maxResults: 3 });

    expect(results).toEqual([
      {
        title: "Official data",
        url: "https://example.gov/data",
        snippet: "The statistic is 42 percent.",
        publishedAt: "2026-01-01",
        provider: "tavily",
        rank: 1,
      },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toBe("https://api.tavily.com/search");
    const init = call?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toMatchObject({
      api_key: "tavily-key",
      query: "statistic",
      max_results: 3,
    });
  });

  it("throws SEARCH_UNAVAILABLE without an API key", async () => {
    const provider = new TavilyProvider("");
    await expect(provider.search("q")).rejects.toMatchObject({
      code: "SEARCH_UNAVAILABLE",
    });
  });

  it("throws SEARCH_UNAVAILABLE on a non-2xx response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({}, 503)));
    const provider = new TavilyProvider("key");
    await expect(provider.search("q")).rejects.toMatchObject({
      code: "SEARCH_UNAVAILABLE",
    });
  });
});

describe("SerperProvider", () => {
  it("maps organic results", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        organic: [
          {
            title: "News report",
            link: "https://example.com/news",
            snippet: "A report.",
            date: "Jan 2, 2026",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const results = await new SerperProvider("serper-key").search("news");

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      title: "News report",
      url: "https://example.com/news",
      provider: "serper",
      rank: 1,
    });
  });
});

describe("ExaProvider", () => {
  it("maps results and includes text as the snippet", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        results: [
          {
            title: "Research paper",
            url: "https://example.edu/paper",
            text: "The study found a significant effect.",
            publishedDate: "2025-11-01",
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const results = await new ExaProvider("exa-key").search("study");

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      title: "Research paper",
      url: "https://example.edu/paper",
      snippet: "The study found a significant effect.",
      provider: "exa",
      rank: 1,
    });
  });
});

describe("createSearchProviders", () => {
  it("includes only providers with configured keys", () => {
    const providers = createSearchProviders({
      TAVILY_API_KEY: "a",
      SERPER_API_KEY: "",
      EXA_API_KEY: "c",
    });
    expect(providers.map((provider) => provider.name)).toEqual([
      "tavily",
      "exa",
    ]);
  });
});

describe("searchAll", () => {
  const result: SearchResult = {
    title: "Result",
    url: "https://example.com/",
    snippet: "Snippet",
    provider: "ok",
    rank: 1,
  };

  it("returns results when one provider fails", async () => {
    const good: SearchProvider = {
      name: "good",
      async search() {
        return [result];
      },
    };
    const bad: SearchProvider = {
      name: "bad",
      async search() {
        throw new Error("provider down");
      },
    };

    const results = await searchAll("q", [good, bad]);
    expect(results).toEqual([result]);
  });

  it("throws SEARCH_UNAVAILABLE when every provider fails", async () => {
    const bad: SearchProvider = {
      name: "bad",
      async search() {
        throw new Error("provider down");
      },
    };

    await expect(searchAll("q", [bad])).rejects.toMatchObject({
      code: "SEARCH_UNAVAILABLE",
    });
  });

  it("throws when no providers are configured", async () => {
    await expect(searchAll("q", [])).rejects.toMatchObject({
      code: "SEARCH_UNAVAILABLE",
    });
  });
});

import { describe, expect, it } from "vitest";
import {
  canonicalizeUrl,
  getRegistrableDomain,
  mergeSearchResults,
  selectDiverseResults,
} from "./merge";
import type { SearchResult } from "./types";

function result(
  url: string,
  provider: string,
  rank: number,
  overrides: Partial<SearchResult> = {},
): SearchResult {
  return {
    title: `Title ${rank}`,
    url,
    snippet: `Snippet ${rank}`,
    provider,
    rank,
    ...overrides,
  };
}

describe("canonicalizeUrl", () => {
  it("removes www, fragments, tracking parameters, and trailing slashes", () => {
    expect(
      canonicalizeUrl(
        "https://www.Example.com/path/?utm_source=x&b=2&a=1#section",
      ),
    ).toBe("https://example.com/path?a=1&b=2");
  });

  it("keeps the root path", () => {
    expect(canonicalizeUrl("https://example.com/")).toBe(
      "https://example.com/",
    );
  });

  it("rejects non-http URLs", () => {
    expect(canonicalizeUrl("ftp://example.com/file")).toBeNull();
    expect(canonicalizeUrl("not a url")).toBeNull();
  });
});

describe("getRegistrableDomain", () => {
  it("returns eTLD+1 for common domains", () => {
    expect(getRegistrableDomain("https://news.example.com/a")).toBe(
      "example.com",
    );
    expect(getRegistrableDomain("https://www.bbc.co.uk/news")).toBe("bbc.co.uk");
  });

  it("returns IP addresses unchanged", () => {
    expect(getRegistrableDomain("http://93.184.216.34/x")).toBe(
      "93.184.216.34",
    );
  });
});

describe("mergeSearchResults", () => {
  it("deduplicates by canonical URL and sums reciprocal rank scores", () => {
    const lists = [
      [
        result("https://www.example.com/a?utm_source=one", "tavily", 1),
        result("https://example.com/b", "tavily", 2),
      ],
      [
        result("https://example.com/a", "serper", 1, {
          title: "Serper title",
          snippet: "Serper snippet",
        }),
      ],
    ];

    const merged = mergeSearchResults(lists);

    expect(merged).toHaveLength(2);
    const first = merged[0];
    expect(first?.canonicalUrl).toBe("https://example.com/a");
    expect(first?.providers.sort()).toEqual(["serper", "tavily"]);
    expect(first?.rrfScore).toBeCloseTo(1 / 61 + 1 / 61, 8);
    expect(first?.title).toBe("Title 1");
    expect(first?.snippet).toBe("Snippet 1");
  });

  it("sorts by fused score", () => {
    const merged = mergeSearchResults([
      [result("https://a.example/1", "tavily", 1)],
      [
        result("https://b.example/1", "serper", 1),
        result("https://a.example/1", "serper", 2),
      ],
    ]);

    expect(merged[0]?.canonicalUrl).toBe("https://a.example/1");
  });

  it("ignores duplicate URLs inside a single provider list", () => {
    const merged = mergeSearchResults([
      [
        result("https://example.com/a", "tavily", 1),
        result("https://example.com/a", "tavily", 2),
      ],
    ]);

    expect(merged).toHaveLength(1);
    expect(merged[0]?.rrfScore).toBeCloseTo(1 / 61, 8);
  });
});

describe("selectDiverseResults", () => {
  it("keeps one result per registrable domain and respects the limit", () => {
    const merged = mergeSearchResults([
      [
        result("https://news.example.com/1", "tavily", 1),
        result("https://blog.example.com/2", "tavily", 2),
        result("https://other.example/3", "tavily", 3),
        result("https://third.example/4", "tavily", 4),
      ],
    ]);

    const selected = selectDiverseResults(merged, {
      maxResults: 2,
      maxPerDomain: 1,
    });

    expect(selected).toHaveLength(2);
    expect(selected.map((item) => item.domain)).toEqual([
      "example.com",
      "other.example",
    ]);
  });
});

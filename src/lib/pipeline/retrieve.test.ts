import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ReplayStore } from "@/lib/replay";
import type { SearchProvider, SearchResult } from "@/lib/search";
import { retrieveSources } from "./retrieve";
import type { Claim } from "./types";

const claim: Claim = {
  id: "c1",
  text: "The economy grew by 2.1 percent last quarter.",
  centrality: 3,
  checkable: true,
};

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "factcheck-retrieve-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

function result(url: string, rank: number, provider = "mock"): SearchResult {
  return {
    title: `Title ${rank}`,
    url,
    snippet: "The economy grew by 2.1 percent, according to the snippet.",
    provider,
    rank,
  };
}

function provider(results: SearchResult[]): SearchProvider {
  return {
    name: "mock",
    async search() {
      return results;
    },
  };
}

describe("retrieveSources", () => {
  it("selects up to six diverse-domain sources", async () => {
    const results = [
      result("https://a.example/1", 1),
      result("https://a.example/2", 2),
      result("https://b.example/1", 3),
      result("https://c.example/1", 4),
      result("https://d.example/1", 5),
      result("https://e.example/1", 6),
      result("https://f.example/1", 7),
      result("https://g.example/1", 8),
    ];

    const retrieved = await retrieveSources({
      claim,
      queries: ["q1"],
      searchProviders: [provider(results)],
      fetchPage: async (url) => ({
        title: `Page ${url}`,
        text: "The economy grew by 2.1 percent last quarter, official data show.",
      }),
    });

    expect(retrieved.sources).toHaveLength(6);
    expect(new Set(retrieved.sources.map((source) => source.domain)).size).toBe(
      6,
    );
    expect(retrieved.traces.map((trace) => trace.step)).toEqual([
      "search",
      "fetch_pages",
    ]);
  });

  it("resolves source tiers", async () => {
    const retrieved = await retrieveSources({
      claim,
      queries: ["q1"],
      searchProviders: [
        provider([
          result("https://www.sec.gov/filing", 1),
          result("https://unknown.example/post", 2),
        ]),
      ],
      fetchPage: async () => ({
        title: "Page",
        text: "The economy grew by 2.1 percent last quarter.",
      }),
    });

    expect(retrieved.sources.map((source) => source.tier)).toEqual([1, 4]);
  });

  it("falls back to the snippet when page fetch fails", async () => {
    const retrieved = await retrieveSources({
      claim,
      queries: ["q1"],
      searchProviders: [provider([result("https://example.com/1", 1)])],
      fetchPage: async () => {
        throw new Error("fetch failed");
      },
    });

    expect(retrieved.sources).toHaveLength(1);
    expect(retrieved.sources[0]?.fullText).toBe(false);
    expect(retrieved.sources[0]?.passages.length).toBeGreaterThan(0);
    expect(retrieved.sources[0]?.passages[0]?.text).toContain(
      "The economy grew by 2.1 percent",
    );
    expect(retrieved.traces[1]?.meta?.["snippetFallback"]).toBe(1);
  });

  it("throws SEARCH_UNAVAILABLE when every query fails", async () => {
    const failing: SearchProvider = {
      name: "failing",
      async search() {
        throw new Error("provider down");
      },
    };

    await expect(
      retrieveSources({
        claim,
        queries: ["q1", "q2"],
        searchProviders: [failing],
        fetchPage: async () => ({ title: "", text: "" }),
      }),
    ).rejects.toMatchObject({ code: "SEARCH_UNAVAILABLE" });
  });

  it("propagates a replay miss instead of falling back to the network", async () => {
    const dir = await makeTempDir();
    const store = new ReplayStore({ mode: "replay", dir });
    let fetched = 0;

    await expect(
      retrieveSources({
        claim,
        queries: ["q1"],
        searchProviders: [provider([result("https://example.com/1", 1)])],
        store,
        fetchPage: async () => {
          fetched += 1;
          return { title: "Page", text: "The economy grew by 2.1 percent." };
        },
      }),
    ).rejects.toMatchObject({ code: "REPLAY_MISS" });

    expect(fetched).toBe(0);
  });
});

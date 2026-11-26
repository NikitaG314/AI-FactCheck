import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod/v4";
import type {
  GenerateObjectResult,
  LLMProvider,
} from "@/lib/llm/types";
import type { SearchProvider } from "@/lib/search/types";
import { canonicalJson, requestKey } from "./canonical";
import { ReplayStore } from "./store";
import { replayPage, wrapLLMProvider, wrapSearchProvider } from "./wrappers";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "factcheck-replay-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(
    tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("canonicalJson", () => {
  it("sorts object keys recursively and drops undefined values", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: undefined } })).toBe(
      '{"a":{"d":2},"b":1}',
    );
  });

  it("produces a stable request key", () => {
    const first = requestKey("search", { query: "q", maxResults: 5 });
    const second = requestKey("search", { maxResults: 5, query: "q" });
    expect(first).toBe(second);
    expect(first).toHaveLength(64);
  });
});

describe("ReplayStore", () => {
  it("records a response and replays it without calling live code", async () => {
    const dir = await makeTempDir();
    const recordStore = new ReplayStore({ mode: "record", dir });
    const live = vi.fn(async () => ({ value: 42 }));

    const recorded = await recordStore.run("search", { query: "q" }, live);
    expect(recorded).toEqual({ value: 42 });
    expect(live).toHaveBeenCalledTimes(1);

    const replayStore = new ReplayStore({ mode: "replay", dir });
    const blockedLive = vi.fn(async () => {
      throw new Error("network access is blocked in replay mode");
    });

    const replayed = await replayStore.run("search", { query: "q" }, blockedLive);

    expect(replayed).toEqual(recorded);
    expect(blockedLive).not.toHaveBeenCalled();
  });

  it("throws REPLAY_MISS when a key is missing", async () => {
    const dir = await makeTempDir();
    const replayStore = new ReplayStore({ mode: "replay", dir });
    const live = vi.fn(async () => "live");

    await expect(
      replayStore.run("search", { query: "missing" }, live),
    ).rejects.toMatchObject({ code: "REPLAY_MISS" });
    expect(live).not.toHaveBeenCalled();
  });

  it("keeps LLM calls live with the search_fetch scope", async () => {
    const dir = await makeTempDir();
    const recordStore = new ReplayStore({ mode: "record", dir });

    await recordStore.run("search", { query: "q" }, async () => "recorded");
    await recordStore.run("llm", { prompt: "p" }, async () => "recorded-llm");

    const replayStore = new ReplayStore({
      mode: "replay",
      scope: "search_fetch",
      dir,
    });

    const llmLive = vi.fn(async () => "live-llm");
    const llmResult = await replayStore.run("llm", { prompt: "p" }, llmLive);
    expect(llmResult).toBe("live-llm");
    expect(llmLive).toHaveBeenCalledTimes(1);

    const searchResult = await replayStore.run(
      "search",
      { query: "q" },
      async () => {
        throw new Error("search should be replayed");
      },
    );
    expect(searchResult).toBe("recorded");
  });

  it("does not replay in off mode", async () => {
    const dir = await makeTempDir();
    const store = new ReplayStore({ mode: "off", dir });
    const live = vi.fn(async () => "live");

    expect(await store.run("search", { query: "q" }, live)).toBe("live");
    expect(live).toHaveBeenCalledTimes(1);
  });
});

describe("replay wrappers", () => {
  it("wraps an LLM provider for record and replay", async () => {
    const dir = await makeTempDir();
    const args = {
      model: "test-model",
      schema: z.object({ claim: z.string() }),
      schemaName: "TestClaim",
      prompt: { prompt: "Extract the claim" },
    };

    const provider: LLMProvider = {
      name: "mock",
      supportsVision: false,
      async generateObject<T>(): Promise<GenerateObjectResult<T>> {
        // The test schema always produces this shape; the cast is only needed
        // because the provider interface is generic.
        const data = { claim: "Recorded claim" } as unknown as T;
        return {
          data,
          usage: { tokensIn: 10, tokensOut: 5 },
          costUsd: 0.0001,
          model: "test-model",
        };
      },
    };

    const recorded = await wrapLLMProvider(
      provider,
      new ReplayStore({ mode: "record", dir }),
    ).generateObject(args);

    const blockedProvider: LLMProvider = {
      name: "mock",
      supportsVision: false,
      async generateObject() {
        throw new Error("provider should not be called in replay mode");
      },
    };

    const replayed = await wrapLLMProvider(
      blockedProvider,
      new ReplayStore({ mode: "replay", dir }),
    ).generateObject(args);

    expect(replayed).toEqual(recorded);
  });

  it("wraps a search provider for record and replay", async () => {
    const dir = await makeTempDir();
    const results = [
      {
        title: "Result",
        url: "https://example.com/",
        snippet: "Snippet",
        provider: "mock",
        rank: 1,
      },
    ];

    const provider: SearchProvider = {
      name: "mock",
      async search() {
        return results;
      },
    };

    const recorded = await wrapSearchProvider(
      provider,
      new ReplayStore({ mode: "record", dir }),
    ).search("query", { maxResults: 5 });

    const blockedProvider: SearchProvider = {
      name: "mock",
      async search() {
        throw new Error("provider should not be called in replay mode");
      },
    };

    const replayed = await wrapSearchProvider(
      blockedProvider,
      new ReplayStore({ mode: "replay", dir }),
    ).search("query", { maxResults: 5 });

    expect(replayed).toEqual(recorded);
  });

  it("wraps page fetch plus passage selection", async () => {
    const dir = await makeTempDir();
    const request = {
      url: "https://example.com/story",
      claim: "The economy grew.",
      maxChars: 4_000,
    };

    const recorded = await replayPage(
      new ReplayStore({ mode: "record", dir }),
      request,
      async () => [{ text: "The economy grew.", score: 1, index: 0 }],
    );

    const replayed = await replayPage(
      new ReplayStore({ mode: "replay", dir }),
      request,
      async () => {
        throw new Error("network access is blocked in replay mode");
      },
    );

    expect(replayed).toEqual(recorded);
  });
});

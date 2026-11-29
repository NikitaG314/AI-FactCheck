import { describe, expect, it } from "vitest";
import type { LLMProvider } from "@/lib/llm/types";
import { runCheck } from "@/lib/pipeline/run";
import { createSearchProviders } from "@/lib/search";
import { loadCuratedClaims } from "./curated";
import { ReplayStore } from "./store";

const EXPECTED_LABELS: Record<string, string> = {
  c001: "SUPPORTED",
  c002: "REFUTED",
  c003: "SUPPORTED",
  c004: "REFUTED",
  c005: "INSUFFICIENT",
};

describe("curated replay fixtures", () => {
  it("replays all curated claims deterministically without API keys or network calls", async () => {
    const claims = await loadCuratedClaims("fixtures/replay");
    expect(claims.length).toBeGreaterThanOrEqual(5);

    const store = new ReplayStore({
      mode: "replay",
      scope: "all",
      dir: "fixtures/replay",
    });

    const throwingLlm: LLMProvider = {
      name: "openrouter",
      supportsVision: true,
      async generateObject() {
        throw new Error("Network call attempted during replay");
      },
    };

    const searchProviders = createSearchProviders({ REPLAY_MODE: "replay" });
    expect(searchProviders).toHaveLength(3);

    const throwingFetch = async () => {
      throw new Error("Live fetch attempted during replay");
    };

    for (const item of claims) {
      const first = await runCheck(
        { type: "text", text: item.claim },
        {
          llm: throwingLlm,
          searchProviders,
          fetchPage: throwingFetch,
          store,
          now: () => new Date(item.recordedAt),
          checkId: `replay-1-${item.id}`,
        },
      );

      const second = await runCheck(
        { type: "text", text: item.claim },
        {
          llm: throwingLlm,
          searchProviders,
          fetchPage: throwingFetch,
          store,
          now: () => new Date(item.recordedAt),
          checkId: `replay-2-${item.id}`,
        },
      );

      expect(first.overall).toEqual(second.overall);
      expect(first.overall.label).toBe(EXPECTED_LABELS[item.id]);
    }
  });
});

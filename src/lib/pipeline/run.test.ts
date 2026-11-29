import { describe, expect, it } from "vitest";
import type { GenerateObjectArgs } from "@/lib/llm";
import type { SearchProvider } from "@/lib/search";
import { runCheck, type PipelineEvent } from "./run";
import { createMockLLM } from "./test-helpers";

const WHO_URL = "https://www.who.int/news/economy";
const SEC_URL = "https://www.sec.gov/filing/economy";

const PAGE_TEXT: Record<string, string> = {
  [WHO_URL]:
    "The economy grew by 2.1 percent last quarter, according to official data.",
  [SEC_URL]:
    "Official data confirm growth of 2.1 percent in the last quarter.",
};

function searchProvider(): SearchProvider {
  return {
    name: "mock-search",
    async search() {
      return [
        {
          title: "WHO data",
          url: WHO_URL,
          snippet: "The economy grew by 2.1 percent last quarter.",
          provider: "mock-search",
          rank: 1,
        },
        {
          title: "SEC filing",
          url: SEC_URL,
          snippet: "Official data confirm growth of 2.1 percent.",
          provider: "mock-search",
          rank: 2,
        },
      ];
    },
  };
}

function respond(args: GenerateObjectArgs<unknown>): unknown {
  switch (args.schemaName) {
    case "ExtractedClaims":
      return {
        claims: [
          {
            text: "The economy grew by 2.1 percent in the last quarter.",
            centrality: 3,
            checkable: true,
            notCheckableReason: null,
          },
        ],
      };
    case "ClaimQueries":
      return {
        queries: [
          "economy grew 2.1 percent last quarter",
          "economy did not grow last quarter",
        ],
      };
    case "EvidenceClassification": {
      const prompt = args.prompt.prompt;
      if (prompt.includes("who.int")) {
        return {
          stance: "supports",
          directness: "direct",
          quote: "The economy grew by 2.1 percent last quarter",
          rationale: "The WHO page states the growth figure directly.",
        };
      }
      return {
        stance: "supports",
        directness: "direct",
        quote: "Official data confirm growth of 2.1 percent",
        rationale: "The SEC filing states the growth figure directly.",
      };
    }
    case "ClaimExplanation":
      return {
        explanation:
          "Evidence supports the claim [e1]. A second official source agrees [e2].",
      };
    default:
      throw new Error(`Unexpected schema: ${String(args.schemaName)}`);
  }
}

describe("runCheck", () => {
  it("runs the full pipeline with mocked LLM and search", async () => {
    const llm = createMockLLM({ respond });
    const events: PipelineEvent[] = [];

    const result = await runCheck(
      {
        type: "text",
        text: "The economy grew by 2.1 percent last quarter.",
      },
      {
        llm,
        searchProviders: [searchProvider()],
        fetchPage: async (url) => ({
          title: `Page ${url}`,
          text: PAGE_TEXT[url] ?? "",
        }),
        perCheckBudgetUsd: 1,
        checkId: "check-test",
        now: () => new Date("2026-01-01T00:00:00.000Z"),
        onEvent: (event) => events.push(event),
      },
    );

    expect(result.claims).toHaveLength(1);
    const claimResult = result.claims[0];
    expect(claimResult?.evidence).toHaveLength(2);
    expect(claimResult?.score).toBe(100);
    expect(claimResult?.label).toBe("SUPPORTED");
    expect(claimResult?.confidence).toBe("medium");
    expect(claimResult?.citationRejected).toBe(0);
    expect(claimResult?.explanation).toContain("[e1]");
    expect(claimResult?.explanation).toContain("[e2]");

    expect(result.overall).toEqual({
      score: 100,
      label: "SUPPORTED",
      confidence: "medium",
      partial: false,
    });
    expect(result.trace.checkId).toBe("check-test");
    expect(result.trace.totalCostUsd).toBeGreaterThan(0);
    expect(result.costUsd).toBe(result.trace.totalCostUsd);

    const stepNames = result.trace.steps.map((step) => step.step);
    expect(stepNames).toContain("extract_claims");
    expect(stepNames).toContain("generate_queries");
    expect(stepNames).toContain("search");
    expect(stepNames).toContain("fetch_pages");
    expect(stepNames.filter((name) => name === "classify_evidence")).toHaveLength(
      2,
    );
    expect(stepNames).toContain("verify_citations");
    expect(stepNames).toContain("score");
    expect(stepNames).toContain("explanation");

    expect(events.some((event) => event.type === "claims")).toBe(true);
    expect(
      events.filter((event) => event.type === "claim_result"),
    ).toHaveLength(1);
    expect(events.some((event) => event.type === "done")).toBe(true);
  });

  it("does not run retrieval for not-checkable claims", async () => {
    const llm = createMockLLM({
      respond: () => ({
        claims: [
          {
            text: "The policy is the best in history.",
            centrality: 3,
            checkable: false,
            notCheckableReason: "Opinion",
          },
        ],
      }),
    });

    const result = await runCheck(
      { type: "text", text: "The policy is the best in history." },
      {
        llm,
        searchProviders: [searchProvider()],
        fetchPage: async () => ({ title: "", text: "" }),
        perCheckBudgetUsd: 1,
      },
    );

    expect(result.claims[0]?.label).toBe("INSUFFICIENT");
    expect(result.claims[0]?.evidence).toEqual([]);
    expect(result.overall.label).toBe("INSUFFICIENT");
    expect(result.overall.partial).toBe(false);
    expect(llm.calls).toHaveLength(1);
  });

  it("drops fabricated quotes and returns INSUFFICIENT", async () => {
    const llm = createMockLLM({
      respond: (args) => {
        if (args.schemaName === "EvidenceClassification") {
          return {
            stance: "supports",
            directness: "direct",
            quote: "A fabricated quote that is not on the page.",
            rationale: "Fabricated.",
          };
        }
        return respond(args);
      },
    });

    const result = await runCheck(
      { type: "text", text: "The economy grew by 2.1 percent last quarter." },
      {
        llm,
        searchProviders: [searchProvider()],
        fetchPage: async (url) => ({
          title: "Page",
          text: PAGE_TEXT[url] ?? "",
        }),
        perCheckBudgetUsd: 1,
      },
    );

    const claimResult = result.claims[0];
    expect(claimResult?.evidence).toEqual([]);
    expect(claimResult?.citationRejected).toBe(2);
    expect(claimResult?.score).toBeNull();
    expect(claimResult?.label).toBe("INSUFFICIENT");
    expect(claimResult?.explanation).toBeNull();
  });

  it("aborts when the per-check cost cap is exceeded", async () => {
    const llm = createMockLLM({ respond, costUsd: 0.001 });

    await expect(
      runCheck(
        { type: "text", text: "The economy grew by 2.1 percent last quarter." },
        {
          llm,
          searchProviders: [searchProvider()],
          fetchPage: async (url) => ({
            title: "Page",
            text: PAGE_TEXT[url] ?? "",
          }),
          perCheckBudgetUsd: 0.0015,
        },
      ),
    ).rejects.toMatchObject({ code: "BUDGET_EXHAUSTED" });
  });
});

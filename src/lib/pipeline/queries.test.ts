import { describe, expect, it } from "vitest";
import { generateQueries } from "./queries";
import { StepExecutionError } from "./step";
import { createMockLLM } from "./test-helpers";
import type { Claim } from "./types";

const claim: Claim = {
  id: "c1",
  text: "The economy grew by 2.1 percent last quarter.",
  centrality: 3,
  checkable: true,
};

describe("generateQueries", () => {
  it("returns unique queries and records the trace", async () => {
    const llm = createMockLLM({
      respond: () => ({
        queries: [
          "economy grew 2.1 percent last quarter",
          "economy did not grow last quarter",
          "official GDP data last quarter",
          "Economy grew 2.1 percent last quarter",
        ],
      }),
    });

    const result = await generateQueries(claim, { llm });

    expect(result.data).toEqual([
      "economy grew 2.1 percent last quarter",
      "economy did not grow last quarter",
      "official GDP data last quarter",
    ]);
    expect(result.trace.step).toBe("generate_queries");
    expect(llm.calls[0]?.schemaName).toBe("ClaimQueries");
    expect(llm.calls[0]?.prompt.prompt).toContain(claim.text);
  });

  it("rejects fewer than two unique queries", async () => {
    const llm = createMockLLM({
      respond: () => ({ queries: ["same query", "Same Query"] }),
    });

    await expect(generateQueries(claim, { llm })).rejects.toMatchObject({
      code: "LLM_FAILED",
    });
  });

  it("rejects more than four queries after a schema retry", async () => {
    const llm = createMockLLM({
      respond: () => ({
        queries: ["q one", "q two", "q three", "q four", "q five"],
      }),
    });

    await expect(generateQueries(claim, { llm })).rejects.toBeInstanceOf(
      StepExecutionError,
    );
    expect(llm.calls).toHaveLength(2);
  });
});

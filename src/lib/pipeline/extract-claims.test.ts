import { describe, expect, it } from "vitest";
import { extractClaims } from "./extract-claims";
import { StepExecutionError } from "./step";
import { createMockLLM } from "./test-helpers";

const input = {
  type: "text" as const,
  text: "The economy grew by 2.1 percent last quarter. The minister said this proves the policy works.",
  title: "Economy update",
  publishedAt: "2026-02-01",
};

describe("extractClaims", () => {
  it("returns claims with stable IDs and centrality", async () => {
    const llm = createMockLLM({
      respond: () => ({
        claims: [
          {
            text: "The economy grew by 2.1 percent in the last quarter.",
            centrality: 3,
            checkable: true,
            notCheckableReason: null,
          },
          {
            text: "The policy works.",
            centrality: 1,
            checkable: false,
            notCheckableReason: "Opinion",
          },
        ],
      }),
    });

    const result = await extractClaims(input, { llm });

    expect(result.data).toEqual([
      {
        id: "c1",
        text: "The economy grew by 2.1 percent in the last quarter.",
        centrality: 3,
        checkable: true,
      },
      {
        id: "c2",
        text: "The policy works.",
        centrality: 1,
        checkable: false,
        notCheckableReason: "Opinion",
      },
    ]);
    expect(result.trace.step).toBe("extract_claims");
    expect(result.trace.tokensIn).toBe(10);
    expect(result.trace.costUsd).toBe(0.001);
    expect(llm.calls[0]?.schemaName).toBe("ExtractedClaims");
    expect(llm.calls[0]?.prompt.prompt).toContain("<input_text>");
  });

  it("rejects more than five claims after one schema retry", async () => {
    const llm = createMockLLM({
      respond: () => ({
        claims: Array.from({ length: 6 }, (_, index) => ({
          text: `Claim ${index + 1}`,
          centrality: 1,
          checkable: true,
          notCheckableReason: null,
        })),
      }),
    });

    await expect(extractClaims(input, { llm })).rejects.toBeInstanceOf(
      StepExecutionError,
    );
    expect(llm.calls).toHaveLength(2);
  });

  it("requires a reason when a claim is not checkable", async () => {
    const llm = createMockLLM({
      respond: () => ({
        claims: [
          {
            text: "Opinion claim",
            centrality: 2,
            checkable: false,
            notCheckableReason: null,
          },
        ],
      }),
    });

    await expect(extractClaims(input, { llm })).rejects.toBeInstanceOf(
      StepExecutionError,
    );
  });

  it("allows an empty claim list", async () => {
    const llm = createMockLLM({ respond: () => ({ claims: [] }) });
    const result = await extractClaims(input, { llm });
    expect(result.data).toEqual([]);
  });

  it("rejects empty input before calling the model", async () => {
    const llm = createMockLLM({ respond: () => ({ claims: [] }) });

    await expect(
      extractClaims({ type: "text", text: "   " }, { llm }),
    ).rejects.toMatchObject({ code: "INPUT_INVALID" });
    expect(llm.calls).toHaveLength(0);
  });
});

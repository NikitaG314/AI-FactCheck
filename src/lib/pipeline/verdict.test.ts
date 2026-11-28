import { describe, expect, it } from "vitest";
import type { EvidenceItem } from "./types";
import type { ScoreResult } from "./score";
import { createMockLLM } from "./test-helpers";
import { generateExplanation, validateExplanation } from "./verdict";

const claim = {
  id: "c1",
  text: "The economy grew by 2.1 percent last quarter.",
  centrality: 3 as const,
  checkable: true,
};

const score: ScoreResult = {
  score: 90,
  label: "SUPPORTED",
  confidence: "high",
  totalWeight: 2,
  independentDomains: 2,
  agreement: 1,
  net: 1,
  supportsWeight: 2,
  refutesWeight: 0,
  retained: [],
};

function evidence(id: string, domain: string): EvidenceItem {
  return {
    id,
    claimId: "c1",
    sourceUrl: `https://${domain}/story`,
    domain,
    tier: 1,
    stance: "supports",
    directness: "direct",
    quote: "The economy grew by 2.1 percent.",
    rationale: "Direct statement.",
    provider: "tavily",
    fullText: true,
    retrievedAt: "2026-01-01T00:00:00.000Z",
  };
}

const evidenceItems = [evidence("e1", "a.example"), evidence("e2", "b.example")];

describe("validateExplanation", () => {
  it("accepts comma-separated citation groups like [e1, e2]", () => {
    const result = validateExplanation(
      "Other passages do not provide information about the Eiffel Tower's length [e1, e2].",
      new Set(["e1", "e2"]),
    );
    expect(result.ok).toBe(true);
  });
  const allowed = new Set(["e1", "e2"]);

  it("accepts a short explanation that cites known IDs in every sentence", () => {
    const result = validateExplanation(
      "Evidence supports the claim [e1]. A second source agrees [e2].",
      allowed,
    );
    expect(result.ok).toBe(true);
  });

  it("rejects unknown IDs", () => {
    const result = validateExplanation("Evidence supports the claim [e9].", allowed);
    expect(result).toMatchObject({ ok: false });
  });

  it("rejects a sentence without a citation", () => {
    const result = validateExplanation(
      "Evidence supports the claim [e1]. This sentence has no citation.",
      allowed,
    );
    expect(result).toMatchObject({ ok: false });
  });

  it("rejects explanations over 120 words", () => {
    const result = validateExplanation(
      `${"word ".repeat(121)}[e1].`,
      allowed,
    );
    expect(result).toMatchObject({ ok: false });
  });

  it("rejects explanations with no citations", () => {
    const result = validateExplanation("Evidence supports the claim.", allowed);
    expect(result).toMatchObject({ ok: false });
  });
});

describe("generateExplanation", () => {
  it("returns a validated explanation", async () => {
    const llm = createMockLLM({
      respond: () => ({
        explanation:
          "Evidence supports the claim [e1]. Another source agrees [e2].",
      }),
    });

    const result = await generateExplanation(claim, score, evidenceItems, {
      llm,
    });

    expect(result.data).toContain("[e1]");
    expect(result.trace.step).toBe("explanation");
    expect(llm.calls[0]?.schemaName).toBe("ClaimExplanation");
  });

  it("retries once with the validation error when a sentence has no citation", async () => {
    let call = 0;
    const llm = createMockLLM({
      respond: () => {
        call += 1;
        return call === 1
          ? { explanation: "Evidence supports the claim. A source agrees [e1]." }
          : {
              explanation:
                "Evidence supports the claim [e1]. A source agrees [e2].",
            };
      },
    });

    const result = await generateExplanation(claim, score, evidenceItems, {
      llm,
    });

    expect(llm.calls).toHaveLength(2);
    expect(llm.calls[1]?.prompt.prompt).toContain(
      "Previous attempt failed validation",
    );
    expect(result.data).toContain("[e2]");
  });

  it("falls back to calibrated summary when retry still omits a sentence citation", async () => {
    const llm = createMockLLM({
      respond: () => ({
        explanation:
          "Evidence supports the claim. Another source agrees [e1].",
      }),
    });

    const result = await generateExplanation(claim, score, evidenceItems, {
      llm,
    });

    expect(llm.calls).toHaveLength(2);
    expect(result.data).toContain("Evidence supports the claim");
    expect(result.data).toContain("a.example");
    expect(result.data).toContain("[e1]");
    expect(result.data).toContain("[e2]");
    expect(validateExplanation(result.data, new Set(["e1", "e2"])).ok).toBe(true);
  });

  it("rejects an explanation that references an unknown evidence ID", async () => {
    const llm = createMockLLM({
      respond: () => ({
        explanation: "Evidence supports the claim [e9].",
      }),
    });

    await expect(
      generateExplanation(claim, score, evidenceItems, { llm }),
    ).rejects.toMatchObject({ cause: { code: "LLM_FAILED" } });
  });

  it("rejects when there is no evidence", async () => {
    const llm = createMockLLM({
      respond: () => ({ explanation: "Evidence supports the claim [e1]." }),
    });

    await expect(
      generateExplanation(claim, score, [], { llm }),
    ).rejects.toMatchObject({ code: "LLM_FAILED" });
    expect(llm.calls).toHaveLength(0);
  });
});

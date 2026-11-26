import { describe, expect, it } from "vitest";
import { parseCheckSseEvent } from "./sse-events";

describe("parseCheckSseEvent", () => {
  it("parses a step event", () => {
    expect(
      parseCheckSseEvent(
        "step",
        JSON.stringify({ step: "search", status: "done", ms: 42 }),
      ),
    ).toEqual({
      event: "step",
      data: { step: "search", status: "done", ms: 42 },
    });
  });

  it("parses a claims event", () => {
    const event = parseCheckSseEvent(
      "claims",
      JSON.stringify({
        claims: [
          {
            id: "c1",
            text: "The economy grew.",
            centrality: 3,
            checkable: true,
          },
        ],
      }),
    );

    expect(event?.event).toBe("claims");
  });

  it("parses a claim result with evidence", () => {
    const event = parseCheckSseEvent(
      "claim_result",
      JSON.stringify({
        claimId: "c1",
        score: 100,
        label: "SUPPORTED",
        confidence: "high",
        explanation: "Evidence supports the claim [e1].",
        evidence: [
          {
            id: "e1",
            claimId: "c1",
            sourceUrl: "https://example.com",
            domain: "example.com",
            tier: 2,
            stance: "supports",
            directness: "direct",
            quote: "The economy grew.",
            rationale: "The source states it directly.",
            provider: "mock",
            fullText: true,
            retrievedAt: "2026-03-09T10:00:00.000Z",
          },
        ],
      }),
    );

    expect(event?.event).toBe("claim_result");
  });

  it("parses a done event", () => {
    const event = parseCheckSseEvent(
      "done",
      JSON.stringify({
        slug: "abcdefghijkl",
        overall: {
          score: 100,
          label: "SUPPORTED",
          confidence: "high",
          partial: false,
        },
      }),
    );

    expect(event?.event).toBe("done");
  });

  it("parses an error event", () => {
    const event = parseCheckSseEvent(
      "error",
      JSON.stringify({
        code: "BUDGET_EXHAUSTED",
        message: "No budget",
        retryable: false,
      }),
    );

    expect(event?.event).toBe("error");
  });

  it("rejects malformed JSON and unknown event names", () => {
    expect(parseCheckSseEvent("step", "{not json")).toBeNull();
    expect(parseCheckSseEvent("unknown", "{}")).toBeNull();
    expect(
      parseCheckSseEvent("step", JSON.stringify({ step: "search", status: "bad" })),
    ).toBeNull();
  });
});

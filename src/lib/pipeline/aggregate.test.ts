import { describe, expect, it } from "vitest";
import type {
  ClaimResult,
  Confidence,
  Label,
} from "./types";
import { aggregateOverall, minConfidence } from "./aggregate";

function result(args: {
  centrality: 1 | 2 | 3;
  score: number | null;
  label: Label;
  confidence: Confidence;
  checkable?: boolean;
}): ClaimResult {
  return {
    claim: {
      id: `c${args.centrality}`,
      text: "A claim",
      centrality: args.centrality,
      checkable: args.checkable ?? true,
      ...(args.checkable === false
        ? { notCheckableReason: "Opinion" }
        : {}),
    },
    evidence: [],
    score: args.score,
    label: args.label,
    confidence: args.confidence,
    explanation: null,
    citationRejected: 0,
  };
}

describe("minConfidence", () => {
  it("returns the lowest confidence", () => {
    expect(minConfidence(["high", "medium", "low"])).toBe("low");
    expect(minConfidence(["high", "high"])).toBe("high");
    expect(minConfidence([])).toBe("low");
  });
});

describe("aggregateOverall", () => {
  it("returns INSUFFICIENT when no claim has a score", () => {
    const overall = aggregateOverall([
      result({
        centrality: 3,
        score: null,
        label: "INSUFFICIENT",
        confidence: "low",
      }),
    ]);

    expect(overall).toEqual({
      score: null,
      label: "INSUFFICIENT",
      confidence: "low",
      partial: true,
    });
  });

  it("weights scores by centrality squared", () => {
    const overall = aggregateOverall([
      result({
        centrality: 3,
        score: 90,
        label: "SUPPORTED",
        confidence: "high",
      }),
      result({
        centrality: 1,
        score: 50,
        label: "MIXED",
        confidence: "medium",
      }),
    ]);

    expect(overall.score).toBe(86);
    expect(overall.label).toBe("SUPPORTED");
    expect(overall.confidence).toBe("high");
    expect(overall.partial).toBe(false);
  });

  it("caps the overall score relative to the lowest centrality-3 claim", () => {
    const overall = aggregateOverall([
      result({
        centrality: 3,
        score: 40,
        label: "MIXED",
        confidence: "low",
      }),
      result({
        centrality: 2,
        score: 100,
        label: "SUPPORTED",
        confidence: "high",
      }),
    ]);

    expect(overall.score).toBe(55);
    expect(overall.label).toBe("MIXED");
  });

  it("flags partial when some claims are insufficient", () => {
    const overall = aggregateOverall([
      result({
        centrality: 3,
        score: 100,
        label: "SUPPORTED",
        confidence: "high",
      }),
      result({
        centrality: 1,
        score: null,
        label: "INSUFFICIENT",
        confidence: "low",
      }),
    ]);

    expect(overall.partial).toBe(true);
    expect(overall.score).toBe(100);
  });

  it("excludes not-checkable claims", () => {
    const overall = aggregateOverall([
      result({
        centrality: 3,
        score: 80,
        label: "MOSTLY_SUPPORTED",
        confidence: "medium",
      }),
      result({
        centrality: 3,
        score: null,
        label: "INSUFFICIENT",
        confidence: "low",
        checkable: false,
      }),
    ]);

    expect(overall.score).toBe(80);
    expect(overall.partial).toBe(false);
  });

  it("uses the minimum confidence among centrality-3 claims", () => {
    const overall = aggregateOverall([
      result({
        centrality: 3,
        score: 90,
        label: "SUPPORTED",
        confidence: "high",
      }),
      result({
        centrality: 3,
        score: 70,
        label: "MOSTLY_SUPPORTED",
        confidence: "low",
      }),
      result({
        centrality: 1,
        score: 90,
        label: "SUPPORTED",
        confidence: "high",
      }),
    ]);

    expect(overall.confidence).toBe("low");
  });

  it("falls back to scored claims when no centrality-3 claim has a score", () => {
    const overall = aggregateOverall([
      result({
        centrality: 2,
        score: 80,
        label: "MOSTLY_SUPPORTED",
        confidence: "medium",
      }),
      result({
        centrality: 1,
        score: 70,
        label: "MOSTLY_SUPPORTED",
        confidence: "high",
      }),
    ]);

    expect(overall.confidence).toBe("medium");
  });
});

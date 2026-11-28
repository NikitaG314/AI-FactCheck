import { describe, expect, it } from "vitest";
import { checkRegressionGate } from "./gate";
import { loadDataset, parseDatasetJsonl } from "./loader";
import { collapseLabel, computeEvalMetrics, type EvalPrediction } from "./metrics";

describe("eval dataset loader", () => {
  it("loads valid committed dev and test datasets", async () => {
    const dev = await loadDataset("evals/dataset/dev.jsonl");
    const test = await loadDataset("evals/dataset/test.jsonl");
    expect(dev.length).toBeGreaterThanOrEqual(5);
    expect(test.length).toBeGreaterThanOrEqual(5);
  });

  it("fails loudly on invalid JSON, invalid schema, or duplicate IDs", () => {
    expect(() => parseDatasetJsonl("{bad json")).toThrow(/Invalid JSON/);
    expect(() =>
      parseDatasetJsonl(
        JSON.stringify({ id: "x1", claim: "Too short", gold_label: "SUPPORTED" }),
      ),
    ).toThrow(/Invalid eval record/);
    const dupLine = JSON.stringify({
      id: "x1",
      claim: "A sufficiently long test claim.",
      gold_label: "SUPPORTED",
      subset: "benchmark",
      gold_sources: [],
      date_labeled: "2026-11-28",
      notes: "",
    });
    expect(() => parseDatasetJsonl(`${dupLine}\n${dupLine}`)).toThrow(
      /Duplicate record id/,
    );
  });
});

describe("eval metrics", () => {
  it("collapses 6 pipeline labels to 3 gold classes", () => {
    expect(collapseLabel("SUPPORTED")).toBe("SUPPORTED");
    expect(collapseLabel("MOSTLY_SUPPORTED")).toBe("SUPPORTED");
    expect(collapseLabel("REFUTED")).toBe("REFUTED");
    expect(collapseLabel("MOSTLY_REFUTED")).toBe("REFUTED");
    expect(collapseLabel("MIXED")).toBe("INSUFFICIENT");
    expect(collapseLabel("INSUFFICIENT")).toBe("INSUFFICIENT");
  });

  it("computes accuracy, macroF1, falseSupportRate, and calibration", () => {
    const predictions: EvalPrediction[] = [
      {
        id: "1",
        claim: "Claim 1",
        goldLabel: "SUPPORTED",
        predictedLabel: "SUPPORTED",
        confidence: "high",
        latencyMs: 1000,
        costUsd: 0.001,
        citationsTotal: 2,
        citationsValid: 2,
      },
      {
        id: "2",
        claim: "Claim 2",
        goldLabel: "REFUTED",
        predictedLabel: "MOSTLY_REFUTED",
        confidence: "high",
        latencyMs: 2000,
        costUsd: 0.002,
        citationsTotal: 2,
        citationsValid: 2,
      },
      {
        id: "3",
        claim: "Claim 3",
        goldLabel: "REFUTED",
        predictedLabel: "SUPPORTED",
        confidence: "low",
        latencyMs: 3000,
        costUsd: 0.003,
        citationsTotal: 1,
        citationsValid: 1,
      },
      {
        id: "4",
        claim: "Claim 4",
        goldLabel: "INSUFFICIENT",
        predictedLabel: "INSUFFICIENT",
        confidence: "low",
        latencyMs: 4000,
        costUsd: 0.004,
        citationsTotal: 0,
        citationsValid: 0,
      },
    ];

    const m = computeEvalMetrics(predictions);
    expect(m.total).toBe(4);
    expect(m.accuracy).toBeCloseTo(0.75);
    expect(m.falseSupportRate).toBeCloseTo(0.5);
    expect(m.abstainPrecision).toBeCloseTo(1.0);
    expect(m.citationValidityRate).toBeCloseTo(1.0);
    expect(m.calibration.high.accuracy).toBeCloseTo(1.0);
    expect(m.calibration.low.accuracy).toBeCloseTo(0.5);
    expect(m.p50LatencyMs).toBe(2000);
    expect(m.p95LatencyMs).toBe(4000);
  });
});

describe("eval regression gate", () => {
  it("passes when metrics hold steady and fails on macro-F1 drop or false-support rise", () => {
    expect(
      checkRegressionGate(
        { macroF1: 0.8, falseSupportRate: 0.05 },
        { macroF1: 0.78, falseSupportRate: 0.05 },
      ).passed,
    ).toBe(true);

    expect(
      checkRegressionGate(
        { macroF1: 0.8, falseSupportRate: 0.05 },
        { macroF1: 0.75, falseSupportRate: 0.05 },
      ).passed,
    ).toBe(false);

    expect(
      checkRegressionGate(
        { macroF1: 0.8, falseSupportRate: 0.05 },
        { macroF1: 0.85, falseSupportRate: 0.1 },
      ).passed,
    ).toBe(false);
  });
});

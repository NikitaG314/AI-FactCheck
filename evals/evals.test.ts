import { mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatComparisonTable } from "./compare";
import { checkRegressionGate } from "./gate";
import { loadDataset, parseDatasetJsonl } from "./loader";
import { collapseLabel, computeEvalMetrics, type EvalPrediction } from "./metrics";
import {
  loadLocalEnv,
  parseEvalArgs,
  renderMarkdownReport,
  runEval,
  type EvalReport,
} from "./run";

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

describe("eval runner, reporter, and comparison", () => {
  it("parses CLI flags including replay subset and limit", () => {
    const parsed = parseEvalArgs([
      "--subset",
      "replay",
      "--config",
      "configs/pages-3.json",
      "--limit",
      "3",
      "--replay",
    ]);
    expect(parsed).toEqual({
      subset: "replay",
      configPath: join("evals", "configs", "pages-3.json"),
      limit: 3,
      replay: true,
    });
  });

  it("renders markdown report with calibration and error categories", () => {
    const predictions: EvalPrediction[] = [
      {
        id: "r1",
        claim: "Sample supported claim",
        goldLabel: "SUPPORTED",
        predictedLabel: "SUPPORTED",
        confidence: "high",
        latencyMs: 1200,
        costUsd: 0.001,
        citationsTotal: 2,
        citationsValid: 2,
      },
      {
        id: "r2",
        claim: "Sample errored claim",
        goldLabel: "REFUTED",
        predictedLabel: "INSUFFICIENT",
        confidence: "low",
        latencyMs: 500,
        costUsd: 0,
        citationsTotal: 0,
        citationsValid: 0,
        error: "TIMEOUT",
      },
    ];
    const report: EvalReport = {
      timestamp: "2026-12-07T00:00:00.000Z",
      configName: "baseline",
      subset: "replay",
      gitCommit: "abc1234",
      configHash: "cfg123",
      datasetHash: "ds123",
      metrics: computeEvalMetrics(predictions),
      predictions,
    };

    const md = renderMarkdownReport(report);
    expect(md).toContain("## Calibration by Confidence");
    expect(md).toContain("## Confusion Matrix");
    expect(md).toContain("## Top error categories");
    expect(md).toContain("[err: TIMEOUT]");

    const table = formatComparisonTable([report]);
    expect(table).toContain("| Config | Subset | N | Accuracy | Macro-F1 |");
    expect(table).toContain("| baseline | replay | 2 |");
  });

  it("runs keyless replay eval end-to-end across curated fixtures", async () => {
    const { report, jsonPath, mdPath } = await runEval({
      subset: "replay",
      configPath: "evals/configs/baseline.json",
    });

    try {
      expect(report.predictions).toHaveLength(5);
      expect(report.metrics.accuracy).toBe(1);
      expect(report.metrics.falseSupportRate).toBe(0);
      expect(report.metrics.citationValidityRate).toBe(1);
    } finally {
      await unlink(jsonPath).catch(() => {});
      await unlink(mdPath).catch(() => {});
    }
  });

  it("loads .env.local and .env without overriding existing process env", async () => {
    const dir = await mkdtemp(join(tmpdir(), "factcheck-eval-env-"));
    const kFromEnv = "__EVAL_TEST_FROM_ENV";
    const kOverride = "__EVAL_TEST_OVERRIDE";
    const kPreset = "__EVAL_TEST_PRESET";
    process.env[kPreset] = "from_shell";

    try {
      await writeFile(
        join(dir, ".env"),
        `${kFromEnv}=base\n${kOverride}=from_env\n${kPreset}=from_file\n`,
        "utf8",
      );
      await writeFile(join(dir, ".env.local"), `${kOverride}=from_local\n`, "utf8");

      loadLocalEnv(dir);

      expect(process.env[kFromEnv]).toBe("base");
      expect(process.env[kOverride]).toBe("from_local");
      expect(process.env[kPreset]).toBe("from_shell");
    } finally {
      delete process.env[kFromEnv];
      delete process.env[kOverride];
      delete process.env[kPreset];
      await rm(dir, { recursive: true, force: true });
    }
  });
});

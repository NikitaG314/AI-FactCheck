import type { Confidence, Label } from "@/lib/pipeline/types";
import type { GoldLabel } from "./loader";

export interface EvalPrediction {
  id: string;
  claim: string;
  goldLabel: GoldLabel;
  predictedLabel: Label;
  confidence: Confidence;
  latencyMs: number;
  costUsd: number;
  citationsTotal: number;
  citationsValid: number;
  error?: string;
}

export type ConfusionMatrix = Record<GoldLabel, Record<GoldLabel, number>>;

export interface CalibrationBucket {
  count: number;
  correct: number;
  accuracy: number;
}

export interface EvalMetrics {
  total: number;
  accuracy: number;
  macroF1: number;
  confusionMatrix: ConfusionMatrix;
  falseSupportRate: number;
  abstainPrecision: number;
  citationValidityRate: number;
  p50LatencyMs: number;
  p95LatencyMs: number;
  medianCostUsd: number;
  p95CostUsd: number;
  calibration: Record<Confidence, CalibrationBucket>;
}

const CLASSES: readonly GoldLabel[] = ["SUPPORTED", "REFUTED", "INSUFFICIENT"];

export function collapseLabel(label: Label): GoldLabel {
  switch (label) {
    case "SUPPORTED":
    case "MOSTLY_SUPPORTED":
      return "SUPPORTED";
    case "REFUTED":
    case "MOSTLY_REFUTED":
      return "REFUTED";
    case "MIXED":
    case "INSUFFICIENT":
      return "INSUFFICIENT";
  }
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx] ?? 0;
}

function emptyMatrix(): ConfusionMatrix {
  return {
    SUPPORTED: { SUPPORTED: 0, REFUTED: 0, INSUFFICIENT: 0 },
    REFUTED: { SUPPORTED: 0, REFUTED: 0, INSUFFICIENT: 0 },
    INSUFFICIENT: { SUPPORTED: 0, REFUTED: 0, INSUFFICIENT: 0 },
  };
}

function toBucket(b: { count: number; correct: number }): CalibrationBucket {
  return {
    count: b.count,
    correct: b.correct,
    accuracy: b.count === 0 ? 0 : b.correct / b.count,
  };
}

export function computeEvalMetrics(predictions: readonly EvalPrediction[]): EvalMetrics {
  const total = predictions.length;
  if (total === 0) {
    throw new Error("Cannot compute eval metrics over an empty prediction list");
  }

  const matrix = emptyMatrix();
  let correct = 0;
  let citationsTotal = 0;
  let citationsValid = 0;

  const calCounts = {
    high: { count: 0, correct: 0 },
    medium: { count: 0, correct: 0 },
    low: { count: 0, correct: 0 },
  };

  for (const item of predictions) {
    const pred = collapseLabel(item.predictedLabel);
    matrix[item.goldLabel][pred] += 1;
    const isCorrect = pred === item.goldLabel;
    if (isCorrect) correct += 1;

    calCounts[item.confidence].count += 1;
    if (isCorrect) calCounts[item.confidence].correct += 1;

    citationsTotal += item.citationsTotal;
    citationsValid += item.citationsValid;
  }

  const f1Scores = CLASSES.map((cls) => {
    const tp = matrix[cls][cls];
    const fp = CLASSES.reduce((sum, g) => (g === cls ? sum : sum + matrix[g][cls]), 0);
    const fn = CLASSES.reduce((sum, p) => (p === cls ? sum : sum + matrix[cls][p]), 0);
    const denom = 2 * tp + fp + fn;
    return denom === 0 ? 0 : (2 * tp) / denom;
  });

  const goldRefutedTotal = CLASSES.reduce((sum, p) => sum + matrix.REFUTED[p], 0);
  const falseSupportRate =
    goldRefutedTotal === 0 ? 0 : matrix.REFUTED.SUPPORTED / goldRefutedTotal;

  const predInsufficientTotal = CLASSES.reduce((sum, g) => sum + matrix[g].INSUFFICIENT, 0);
  const abstainPrecision =
    predInsufficientTotal === 0 ? 1 : matrix.INSUFFICIENT.INSUFFICIENT / predInsufficientTotal;

  const latencies = predictions.map((p) => p.latencyMs).sort((a, b) => a - b);
  const costs = predictions.map((p) => p.costUsd).sort((a, b) => a - b);

  return {
    total,
    accuracy: correct / total,
    macroF1: f1Scores.reduce((a, b) => a + b, 0) / CLASSES.length,
    confusionMatrix: matrix,
    falseSupportRate,
    abstainPrecision,
    citationValidityRate: citationsTotal === 0 ? 1 : citationsValid / citationsTotal,
    p50LatencyMs: percentile(latencies, 50),
    p95LatencyMs: percentile(latencies, 95),
    medianCostUsd: percentile(costs, 50),
    p95CostUsd: percentile(costs, 95),
    calibration: {
      high: toBucket(calCounts.high),
      medium: toBucket(calCounts.medium),
      low: toBucket(calCounts.low),
    },
  };
}

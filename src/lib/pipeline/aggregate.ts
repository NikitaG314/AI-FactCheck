/**
 * Aggregates per-claim results into an overall result.
 *
 * Only checkable claims with a score participate. Scores are weighted by
 * centrality squared, then capped relative to the lowest centrality-3 claim.
 */

import type { ClaimResult, Confidence, OverallResult } from "./types";
import { clampScore, labelForScore } from "./score";
import { CONFIDENCE_RANK, OVERALL_CENTRALITY_CAP } from "./scoring-config";

export function minConfidence(values: Confidence[]): Confidence {
  if (values.length === 0) {
    return "low";
  }

  let result: Confidence = "high";
  for (const value of values) {
    if (CONFIDENCE_RANK[value] < CONFIDENCE_RANK[result]) {
      result = value;
    }
  }
  return result;
}

export function aggregateOverall(results: ClaimResult[]): OverallResult {
  const partial = results.some(
    (result) =>
      result.claim.checkable && result.label === "INSUFFICIENT",
  );

  const scored = results.filter(
    (result) => result.claim.checkable && result.score !== null,
  );

  if (scored.length === 0) {
    return {
      score: null,
      label: "INSUFFICIENT",
      confidence: "low",
      partial,
    };
  }

  const weightSum = scored.reduce(
    (sum, result) => sum + result.claim.centrality ** 2,
    0,
  );
  const weightedSum = scored.reduce(
    (sum, result) =>
      sum + (result.score ?? 0) * result.claim.centrality ** 2,
    0,
  );

  let overall = Math.round(weightedSum / weightSum);

  const centralityThree = scored.filter(
    (result) => result.claim.centrality === 3,
  );
  if (centralityThree.length > 0) {
    const lowest = Math.min(
      ...centralityThree.map((result) => result.score ?? 0),
    );
    overall = Math.min(overall, lowest + OVERALL_CENTRALITY_CAP);
  }

  overall = clampScore(overall);

  const confidenceSource =
    centralityThree.length > 0 ? centralityThree : scored;

  return {
    score: overall,
    label: labelForScore(overall),
    confidence: minConfidence(
      confidenceSource.map((result) => result.confidence),
    ),
    partial,
  };
}

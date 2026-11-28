/**
 * Pure scoring function.
 *
 * The LLM never produces the score. This module computes it from classified
 * evidence using the formula in docs/architecture.md:
 *
 *   w = tierWeight * directnessWeight
 *   net = sum(stanceSign * w) / sum(w)
 *   score = round(50 + 50 * net)
 *
 * Neutral items are excluded. Items are made independent by keeping the
 * highest-weight item per registrable domain and collapsing near-duplicate
 * quotes.
 */

import { getRegistrableDomain } from "@/lib/search/merge";
import { TIER_WEIGHTS, type SourceTier } from "@/lib/sources/tiers";
import type { Confidence, Directness, Label, Stance } from "./types";
import {
  CONFIDENCE_THRESHOLDS,
  CONSENSUS_MIN_AGREEMENT,
  CONSENSUS_MIN_DOMAINS,
  CONSENSUS_MIN_TOTAL_WEIGHT,
  DIRECTNESS_WEIGHTS,
  LABEL_THRESHOLDS,
  MIN_INDEPENDENT_DOMAINS,
  MIN_TOTAL_WEIGHT,
  SCORE_CENTER,
  SCORE_SCALE,
} from "./scoring-config";
import { normalizeForCitation } from "./verify-citations";

export interface ScorableEvidence {
  id: string;
  domain: string;
  tier: SourceTier;
  stance: Stance;
  directness: Directness;
  quote: string;
}

export interface RetainedEvidence extends ScorableEvidence {
  weight: number;
  sign: 1 | -1;
}

export interface ScoreResult {
  score: number | null;
  label: Label;
  confidence: Confidence;
  totalWeight: number;
  independentDomains: number;
  agreement: number;
  net: number;
  supportsWeight: number;
  refutesWeight: number;
  retained: RetainedEvidence[];
}

export interface ConfidenceInput {
  totalWeight: number;
  independentDomains: number;
  agreement: number;
  retained: RetainedEvidence[];
}

export function clampScore(score: number): number {
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function labelForScore(score: number): Label {
  const clamped = clampScore(score);
  for (const threshold of LABEL_THRESHOLDS) {
    if (clamped >= threshold.min) {
      return threshold.label;
    }
  }
  return "REFUTED";
}

export function evidenceWeight(item: {
  tier: SourceTier;
  directness: Directness;
}): number {
  return TIER_WEIGHTS[item.tier] * DIRECTNESS_WEIGHTS[item.directness];
}

export function confidenceFor(input: ConfidenceInput): Confidence {
  const high = CONFIDENCE_THRESHOLDS.high;
  const hasTopTierDirect = input.retained.some(
    (item) => item.tier <= 2 && item.directness === "direct",
  );

  if (
    input.totalWeight >= high.minWeight &&
    input.independentDomains >= high.minDomains &&
    input.agreement >= high.minAgreement &&
    (!high.requiresTopTierDirect || hasTopTierDirect)
  ) {
    return "high";
  }

  const medium = CONFIDENCE_THRESHOLDS.medium;
  if (
    input.totalWeight >= medium.minWeight &&
    input.independentDomains >= medium.minDomains &&
    input.agreement >= medium.minAgreement
  ) {
    return "medium";
  }

  return "low";
}

function quoteTokens(quote: string): Set<string> {
  return new Set(
    normalizeForCitation(quote)
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((token) => token.length > 2),
  );
}

function isNearDuplicateQuote(a: string, b: string): boolean {
  const normalizedA = normalizeForCitation(a).toLowerCase();
  const normalizedB = normalizeForCitation(b).toLowerCase();

  if (normalizedA === normalizedB) {
    return true;
  }

  const tokensA = quoteTokens(a);
  const tokensB = quoteTokens(b);
  if (tokensA.size === 0 || tokensB.size === 0) {
    return false;
  }

  let intersection = 0;
  for (const token of tokensA) {
    if (tokensB.has(token)) {
      intersection += 1;
    }
  }

  const union = tokensA.size + tokensB.size - intersection;
  return union > 0 && intersection / union >= 0.9;
}

function collapseSyndicatedDuplicates(
  items: ScorableEvidence[],
): ScorableEvidence[] {
  const kept: ScorableEvidence[] = [];

  for (const item of items) {
    const duplicateIndex = kept.findIndex((existing) =>
      isNearDuplicateQuote(existing.quote, item.quote),
    );

    if (duplicateIndex === -1) {
      kept.push(item);
      continue;
    }

    const existing = kept[duplicateIndex];
    if (
      existing !== undefined &&
      evidenceWeight(item) > evidenceWeight(existing)
    ) {
      kept[duplicateIndex] = item;
    }
  }

  return kept;
}

function keepBestPerDomain(
  items: ScorableEvidence[],
): ScorableEvidence[] {
  const byDomain = new Map<string, ScorableEvidence>();

  for (const item of items) {
    const domain = getRegistrableDomain(item.domain) || item.domain;
    const existing = byDomain.get(domain);
    if (
      existing === undefined ||
      evidenceWeight(item) > evidenceWeight(existing)
    ) {
      byDomain.set(domain, item);
    }
  }

  return [...byDomain.values()];
}

export function scoreClaim(evidence: ScorableEvidence[]): ScoreResult {
  const nonNeutral = evidence.filter((item) => item.stance !== "neutral");
  const deduped = collapseSyndicatedDuplicates(nonNeutral);
  const independent = keepBestPerDomain(deduped);

  const retained: RetainedEvidence[] = independent.map((item) => ({
    ...item,
    weight: evidenceWeight(item),
    sign: item.stance === "supports" ? 1 : -1,
  }));

  const totalWeight = retained.reduce((sum, item) => sum + item.weight, 0);
  const supportsWeight = retained
    .filter((item) => item.stance === "supports")
    .reduce((sum, item) => sum + item.weight, 0);
  const refutesWeight = retained
    .filter((item) => item.stance === "refutes")
    .reduce((sum, item) => sum + item.weight, 0);

  const net =
    totalWeight > 0 ? (supportsWeight - refutesWeight) / totalWeight : 0;
  const agreement =
    totalWeight > 0 ? Math.max(supportsWeight, refutesWeight) / totalWeight : 0;
  const independentDomains = retained.length;

  const hasConsensus =
    independentDomains >= CONSENSUS_MIN_DOMAINS &&
    agreement >= CONSENSUS_MIN_AGREEMENT &&
    totalWeight >= CONSENSUS_MIN_TOTAL_WEIGHT;

  const insufficient =
    independentDomains < MIN_INDEPENDENT_DOMAINS ||
    (totalWeight < MIN_TOTAL_WEIGHT && !hasConsensus);

  const score = insufficient
    ? null
    : clampScore(SCORE_CENTER + SCORE_SCALE * net);
  const label = score === null ? "INSUFFICIENT" : labelForScore(score);
  const confidence = insufficient
    ? "low"
    : confidenceFor({
        totalWeight,
        independentDomains,
        agreement,
        retained,
      });

  return {
    score,
    label,
    confidence,
    totalWeight,
    independentDomains,
    agreement,
    net,
    supportsWeight,
    refutesWeight,
    retained,
  };
}

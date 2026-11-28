/**
 * Scoring constants. All thresholds live here and are tuned only through the
 * eval harness, never by hand-picking on single examples.
 */

import type { Confidence, Directness, Label } from "./types";

export const DIRECTNESS_WEIGHTS: Record<Directness, number> = {
  direct: 1.0,
  indirect: 0.5,
};

export const SCORE_CENTER = 50;
export const SCORE_SCALE = 50;
export const MIN_INDEPENDENT_DOMAINS = 2;
export const MIN_TOTAL_WEIGHT = 1.0;
export const CONSENSUS_MIN_DOMAINS = 3;
export const CONSENSUS_MIN_AGREEMENT = 0.8;
export const CONSENSUS_MIN_TOTAL_WEIGHT = 0.7;

export interface LabelThreshold {
  min: number;
  label: Label;
}

export const LABEL_THRESHOLDS: LabelThreshold[] = [
  { min: 85, label: "SUPPORTED" },
  { min: 65, label: "MOSTLY_SUPPORTED" },
  { min: 36, label: "MIXED" },
  { min: 16, label: "MOSTLY_REFUTED" },
  { min: 0, label: "REFUTED" },
];

export const CONFIDENCE_THRESHOLDS = {
  high: {
    minWeight: 2.5,
    minDomains: 3,
    minAgreement: 0.8,
    requiresTopTierDirect: true,
  },
  medium: {
    minWeight: 1.5,
    minDomains: 2,
    minAgreement: 0.6,
  },
} as const;

export const OVERALL_CENTRALITY_CAP = 15;

export const CONFIDENCE_RANK: Record<Confidence, number> = {
  low: 0,
  medium: 1,
  high: 2,
};

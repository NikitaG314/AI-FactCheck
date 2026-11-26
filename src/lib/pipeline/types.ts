/**
 * Shared pipeline types for text checks.
 */

import type { Passage } from "@/lib/fetch/passages";
import type { SourceTier } from "@/lib/sources/tiers";

export type InputType = "text" | "url" | "image";

export interface NormalizedInput {
  type: InputType;
  text: string;
  sourceUrl?: string;
  title?: string;
  publishedAt?: string;
  meta?: Record<string, unknown>;
}

export interface Claim {
  id: string;
  text: string;
  centrality: 1 | 2 | 3;
  checkable: boolean;
  notCheckableReason?: string;
}

export type Stance = "supports" | "refutes" | "neutral";
export type Directness = "direct" | "indirect";

export interface Source {
  url: string;
  domain: string;
  tier: SourceTier;
  title: string;
  snippet: string;
  publishedAt?: string;
  provider: string;
  fullText: boolean;
  retrievedAt: string;
  passages: Passage[];
}

export interface EvidenceItem {
  id: string;
  claimId: string;
  sourceUrl: string;
  domain: string;
  tier: SourceTier;
  stance: Stance;
  directness: Directness;
  quote: string;
  rationale: string;
  provider: string;
  fullText: boolean;
  retrievedAt: string;
}

export type Label =
  | "SUPPORTED"
  | "MOSTLY_SUPPORTED"
  | "MIXED"
  | "MOSTLY_REFUTED"
  | "REFUTED"
  | "INSUFFICIENT";

export type Confidence = "low" | "medium" | "high";

export interface ClaimResult {
  claim: Claim;
  evidence: EvidenceItem[];
  score: number | null;
  label: Label;
  confidence: Confidence;
  explanation: string | null;
  citationRejected: number;
}

export interface OverallResult {
  score: number | null;
  label: Label;
  confidence: Confidence;
  partial: boolean;
}

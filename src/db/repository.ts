import { asc, eq, inArray } from "drizzle-orm";
import { checks, claims, evidence } from "./schema";
import { createSlug } from "@/lib/security/slug";
import type {
  ClaimResult,
  Confidence,
  Directness,
  EvidenceItem,
  InputType,
  Label,
  OverallResult,
  Stance,
} from "@/lib/pipeline/types";
import type { SourceTier } from "@/lib/sources/tiers";
import type { CheckTrace } from "@/lib/trace";
import type { AppDatabase } from "./types";

export interface CreateCheckInput {
  inputType: InputType;
  inputText: string;
  sourceUrl?: string | null;
}

export interface CreateCheckResult {
  id: string;
  slug: string;
}

export interface CompleteCheckInput {
  checkId: string;
  result: {
    claims: ClaimResult[];
    overall: OverallResult;
    trace: CheckTrace;
    costUsd: number;
    latencyMs: number;
  };
}

export interface StoredCheck {
  id: string;
  slug: string;
  status: "running" | "done" | "failed";
  inputType: string;
  inputText: string;
  sourceUrl: string | null;
  createdAt: string;
  overall: OverallResult;
  costUsd: number | null;
  latencyMs: number | null;
  trace: unknown;
  claims: ClaimResult[];
}

const LABELS: readonly Label[] = [
  "SUPPORTED",
  "MOSTLY_SUPPORTED",
  "MIXED",
  "MOSTLY_REFUTED",
  "REFUTED",
  "INSUFFICIENT",
];

const CONFIDENCES: readonly Confidence[] = ["low", "medium", "high"];
const STANCES: readonly Stance[] = ["supports", "refutes", "neutral"];
const DIRECTNESSES: readonly Directness[] = ["direct", "indirect"];

function asLabel(value: string | null): Label {
  return LABELS.includes(value as Label) ? (value as Label) : "INSUFFICIENT";
}

function asConfidence(value: string | null): Confidence {
  return CONFIDENCES.includes(value as Confidence)
    ? (value as Confidence)
    : "low";
}

function asStance(value: string): Stance {
  return STANCES.includes(value as Stance) ? (value as Stance) : "neutral";
}

function asDirectness(value: string): Directness {
  return DIRECTNESSES.includes(value as Directness)
    ? (value as Directness)
    : "indirect";
}

function asCentrality(value: number): 1 | 2 | 3 {
  return value === 1 || value === 2 || value === 3 ? value : 1;
}

function asTier(value: number): SourceTier {
  return value === 1 || value === 2 || value === 3 ? value : 4;
}

/**
 * Evidence rows have no explicit ordinal in the data model. Store a
 * millisecond offset so reads can restore the order used by the explanation
 * citations (`e1`, `e2`, ...).
 */
function orderTimestamp(value: string, index: number): Date {
  const parsed = new Date(value);
  const base = Number.isNaN(parsed.getTime()) ? Date.now() : parsed.getTime();
  return new Date(base + index);
}

export async function createRunningCheck(
  db: AppDatabase,
  input: CreateCheckInput,
): Promise<CreateCheckResult> {
  const [row] = await db
    .insert(checks)
    .values({
      slug: createSlug(),
      status: "running",
      inputType: input.inputType,
      inputText: input.inputText,
      sourceUrl: input.sourceUrl ?? null,
    })
    .returning({ id: checks.id, slug: checks.slug });

  if (!row) {
    throw new Error("Failed to create check row");
  }

  return row;
}

export async function completeCheck(
  db: AppDatabase,
  input: CompleteCheckInput,
): Promise<void> {
  await db.transaction(async (tx) => {
    await tx
      .update(checks)
      .set({
        status: "done",
        overallScore: input.result.overall.score,
        overallLabel: input.result.overall.label,
        overallConfidence: input.result.overall.confidence,
        partial: input.result.overall.partial,
        costUsd: input.result.costUsd.toFixed(6),
        latencyMs: input.result.latencyMs,
        trace: input.result.trace,
      })
      .where(eq(checks.id, input.checkId));

    for (const [index, claimResult] of input.result.claims.entries()) {
      const [claimRow] = await tx
        .insert(claims)
        .values({
          checkId: input.checkId,
          idx: index,
          text: claimResult.claim.text,
          centrality: claimResult.claim.centrality,
          checkable: claimResult.claim.checkable,
          notCheckableReason: claimResult.claim.notCheckableReason ?? null,
          score: claimResult.score,
          label: claimResult.label,
          confidence: claimResult.confidence,
          explanation: claimResult.explanation,
        })
        .returning({ id: claims.id });

      if (!claimRow) {
        throw new Error("Failed to create claim row");
      }

      if (claimResult.evidence.length > 0) {
        await tx.insert(evidence).values(
          claimResult.evidence.map((item, evidenceIndex) => ({
            claimId: claimRow.id,
            url: item.sourceUrl,
            domain: item.domain,
            tier: item.tier,
            stance: item.stance,
            directness: item.directness,
            quote: item.quote,
            rationale: item.rationale,
            provider: item.provider,
            fullText: item.fullText,
            retrievedAt: orderTimestamp(item.retrievedAt, evidenceIndex),
          })),
        );
      }
    }
  });
}

export async function markCheckFailed(
  db: AppDatabase,
  checkId: string,
  details: {
    trace?: CheckTrace;
    costUsd?: number;
    latencyMs?: number;
  } = {},
): Promise<void> {
  await db
    .update(checks)
    .set({
      status: "failed",
      trace: details.trace ?? null,
      costUsd:
        details.costUsd === undefined
          ? null
          : details.costUsd.toFixed(6),
      latencyMs: details.latencyMs ?? null,
    })
    .where(eq(checks.id, checkId));
}

export async function getCheckBySlug(
  db: AppDatabase,
  slug: string,
): Promise<StoredCheck | null> {
  const [checkRow] = await db
    .select()
    .from(checks)
    .where(eq(checks.slug, slug))
    .limit(1);

  if (!checkRow) {
    return null;
  }

  const claimRows = await db
    .select()
    .from(claims)
    .where(eq(claims.checkId, checkRow.id))
    .orderBy(asc(claims.idx));

  const claimIds = claimRows.map((row) => row.id);
  const evidenceRows =
    claimIds.length === 0
      ? []
      : await db
          .select()
          .from(evidence)
          .where(inArray(evidence.claimId, claimIds))
          .orderBy(asc(evidence.retrievedAt));

  const evidenceByClaim = new Map<string, typeof evidenceRows>();
  for (const row of evidenceRows) {
    const group = evidenceByClaim.get(row.claimId);
    if (group) {
      group.push(row);
    } else {
      evidenceByClaim.set(row.claimId, [row]);
    }
  }

  const storedClaims: ClaimResult[] = claimRows.map((row) => {
    const items: EvidenceItem[] = (evidenceByClaim.get(row.id) ?? []).map(
      (item, index) => ({
        id: `e${index + 1}`,
        claimId: `c${row.idx + 1}`,
        sourceUrl: item.url,
        domain: item.domain,
        tier: asTier(item.tier),
        stance: asStance(item.stance),
        directness: asDirectness(item.directness),
        quote: item.quote,
        rationale: item.rationale,
        provider: item.provider,
        fullText: item.fullText ?? true,
        retrievedAt: item.retrievedAt.toISOString(),
      }),
    );

    return {
      claim: {
        id: `c${row.idx + 1}`,
        text: row.text,
        centrality: asCentrality(row.centrality),
        checkable: row.checkable,
        notCheckableReason: row.notCheckableReason ?? undefined,
      },
      evidence: items,
      score: row.score,
      label: asLabel(row.label),
      confidence: asConfidence(row.confidence),
      explanation: row.explanation,
      citationRejected: 0,
    };
  });

  return {
    id: checkRow.id,
    slug: checkRow.slug,
    status: checkRow.status,
    inputType: checkRow.inputType,
    inputText: checkRow.inputText,
    sourceUrl: checkRow.sourceUrl,
    createdAt: checkRow.createdAt.toISOString(),
    overall: {
      score: checkRow.overallScore,
      label: asLabel(checkRow.overallLabel),
      confidence: asConfidence(checkRow.overallConfidence),
      partial: checkRow.partial ?? false,
    },
    costUsd:
      checkRow.costUsd === null ? null : Number.parseFloat(checkRow.costUsd),
    latencyMs: checkRow.latencyMs,
    trace: checkRow.trace,
    claims: storedClaims,
  };
}

export async function deleteCheckBySlug(
  db: AppDatabase,
  slug: string,
): Promise<boolean> {
  const rows = await db
    .delete(checks)
    .where(eq(checks.slug, slug))
    .returning({ id: checks.id });

  return rows.length > 0;
}

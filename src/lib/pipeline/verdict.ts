/**
 * Explanation generation and validation.
 *
 * The strong role writes at most 120 words. Every sentence must cite at least
 * one evidence ID, and every cited ID must exist. Explanations that break
 * these rules are rejected.
 */

import { z } from "zod/v4";
import {
  generateStructuredObject,
  type LLMProvider,
  type RoleModelMap,
} from "@/lib/llm";
import { PipelineError } from "@/lib/errors";
import type { Claim, EvidenceItem } from "./types";
import type { ScoreResult } from "./score";
import {
  buildClaimExplanationPrompt,
  CLAIM_EXPLANATION_SCHEMA_NAME,
  CLAIM_EXPLANATION_SYSTEM,
} from "./prompts/explanation";
import { executeLlmStep, type LlmStepOutput } from "./step";

const ExplanationSchema = z.object({
  explanation: z.string().trim().min(1).max(2_000),
});

export type ExplanationValidation =
  | { ok: true; explanation: string }
  | { ok: false; reason: string };

export function validateExplanation(
  explanation: string,
  allowedIds: Set<string>,
): ExplanationValidation {
  const trimmed = explanation.trim();
  if (trimmed.length === 0) {
    return { ok: false, reason: "Explanation is empty" };
  }

  const wordCount = trimmed.split(/\s+/).length;
  if (wordCount > 120) {
    return {
      ok: false,
      reason: `Explanation has ${wordCount} words, maximum is 120`,
    };
  }

  const citedIds = [
    ...trimmed.matchAll(/\[(e\d+)\]/g),
  ].map((match) => match[1]);

  if (citedIds.length === 0) {
    return {
      ok: false,
      reason: "Explanation does not cite any evidence ID",
    };
  }

  for (const id of citedIds) {
    if (id === undefined || !allowedIds.has(id)) {
      return {
        ok: false,
        reason: `Explanation references unknown evidence ID "${id ?? ""}"`,
      };
    }
  }

  const sentences = trimmed
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);

  for (const sentence of sentences) {
    if (!/\[e\d+\]/.test(sentence)) {
      return {
        ok: false,
        reason: `Sentence does not cite an evidence ID: "${sentence.slice(0, 80)}"`,
      };
    }
  }

  return { ok: true, explanation: trimmed };
}

export interface GenerateExplanationDeps {
  llm: LLMProvider;
  roleModels?: Partial<RoleModelMap>;
  signal?: AbortSignal;
}

/**
 * Generates and validates an explanation for a scored claim.
 */
export async function generateExplanation(
  claim: Claim,
  score: ScoreResult,
  evidence: EvidenceItem[],
  deps: GenerateExplanationDeps,
): Promise<LlmStepOutput<string>> {
  if (evidence.length === 0) {
    throw new PipelineError({
      step: "explanation",
      code: "LLM_FAILED",
      message: "Cannot generate an explanation without evidence",
      retryable: false,
    });
  }

  const allowedIds = new Set(evidence.map((item) => item.id));

  const output = await executeLlmStep({
    step: "explanation",
    meta: { claimId: claim.id, evidenceCount: evidence.length },
    call: () =>
      generateStructuredObject({
        role: "strong",
        schema: ExplanationSchema,
        schemaName: CLAIM_EXPLANATION_SCHEMA_NAME,
        prompt: {
          system: CLAIM_EXPLANATION_SYSTEM,
          prompt: buildClaimExplanationPrompt({
            claim: claim.text,
            score: score.score,
            label: score.label,
            evidence: evidence.map((item) => ({
              id: item.id,
              domain: item.domain,
              tier: item.tier,
              stance: item.stance,
              directness: item.directness,
              quote: item.quote,
              rationale: item.rationale,
            })),
          }),
        },
        provider: deps.llm,
        roleModels: deps.roleModels,
        signal: deps.signal,
      }),
  });

  const validation = validateExplanation(
    output.data.explanation,
    allowedIds,
  );

  if (!validation.ok) {
    throw new PipelineError({
      step: "explanation",
      code: "LLM_FAILED",
      message: validation.reason,
      retryable: false,
    });
  }

  return { data: validation.explanation, trace: output.trace };
}

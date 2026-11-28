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

const CITATION_GROUP_RE = /\[(e\d+(?:\s*,\s*e\d+)*)\]/g;

function extractCitationIds(text: string): string[] {
  const ids: string[] = [];
  for (const match of text.matchAll(CITATION_GROUP_RE)) {
    const group = match[1];
    if (!group) continue;
    for (const id of group.split(",")) {
      ids.push(id.trim());
    }
  }
  return ids;
}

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

  const citedIds = extractCitationIds(trimmed);

  if (citedIds.length === 0) {
    return {
      ok: false,
      reason: "Explanation does not cite any evidence ID",
    };
  }

  for (const id of citedIds) {
    if (!allowedIds.has(id)) {
      return {
        ok: false,
        reason: `Explanation references unknown evidence ID "${id}"`,
      };
    }
  }

  const sentences = trimmed
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);

  for (const sentence of sentences) {
    if (extractCitationIds(sentence).length === 0) {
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

  const requestExplanation = (suffix: string) =>
    generateStructuredObject({
      role: "strong",
      schema: ExplanationSchema,
      schemaName: CLAIM_EXPLANATION_SCHEMA_NAME,
      prompt: {
        system: CLAIM_EXPLANATION_SYSTEM,
        prompt:
          buildClaimExplanationPrompt({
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
          }) + suffix,
      },
      provider: deps.llm,
      roleModels: deps.roleModels,
      signal: deps.signal,
    });

  const output = await executeLlmStep({
    step: "explanation",
    meta: { claimId: claim.id, evidenceCount: evidence.length },
    call: async () => {
      const first = await requestExplanation("");
      const firstCheck = validateExplanation(first.data.explanation, allowedIds);
      if (firstCheck.ok) {
        return { ...first, data: { explanation: firstCheck.explanation } };
      }

      // The output parsed but broke the citation rules. Retry once with the
      // exact rule that failed, then fail the step if it still breaks them.
      const retry = await requestExplanation(
        `\n\n[Previous attempt failed validation: ${firstCheck.reason}. Every sentence must cite at least one of these evidence IDs: ${[...allowedIds].join(", ")}.]`,
      );
      const retryCheck = validateExplanation(retry.data.explanation, allowedIds);
      if (!retryCheck.ok) {
        throw new PipelineError({
          step: "explanation",
          code: "LLM_FAILED",
          message: retryCheck.reason,
          retryable: false,
        });
      }

      return {
        ...retry,
        data: { explanation: retryCheck.explanation },
        retries: first.retries + retry.retries + 1,
      };
    },
  });

  return { data: output.data.explanation, trace: output.trace };
}

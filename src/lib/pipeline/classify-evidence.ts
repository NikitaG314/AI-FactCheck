import { z } from "zod/v4";
import {
  generateStructuredObject,
  type LLMProvider,
  type RoleModelMap,
} from "@/lib/llm";
import { formatPassages } from "@/lib/fetch/passages";
import type { StepTrace } from "@/lib/trace";
import type { Claim, Directness, Source, Stance } from "./types";
import {
  buildClassifyEvidencePrompt,
  CLASSIFY_EVIDENCE_SCHEMA_NAME,
  CLASSIFY_EVIDENCE_SYSTEM,
} from "./prompts/classify-evidence";
import { executeLlmStep, type LlmStepOutput } from "./step";

const EvidenceClassificationSchema = z.object({
  stance: z.enum(["supports", "refutes", "neutral"]),
  directness: z.enum(["direct", "indirect"]),
  quote: z.string().max(300),
  rationale: z.string().max(240),
});

export interface EvidenceClassification {
  stance: Stance;
  directness: Directness;
  quote: string;
  rationale: string;
}

export interface ClassifyEvidenceDeps {
  llm: LLMProvider;
  roleModels?: Partial<RoleModelMap>;
  signal?: AbortSignal;
}

/**
 * Classifies one source against one claim. The source passages are sent as
 * delimited untrusted data.
 */
export async function classifyEvidence(
  claim: Claim,
  source: Source,
  deps: ClassifyEvidenceDeps,
): Promise<LlmStepOutput<EvidenceClassification>> {
  if (source.passages.length === 0) {
    const now = new Date().toISOString();
    const trace: StepTrace = {
      step: "classify_evidence",
      startedAt: now,
      endedAt: now,
      durationMs: 0,
      meta: {
        claimId: claim.id,
        sourceUrl: source.url,
        skipped: true,
        reason: "no_passages",
      },
    };
    return {
      data: {
        stance: "neutral",
        directness: "indirect",
        quote: "",
        rationale: "No page content was available to classify.",
      },
      trace,
    };
  }

  const output = await executeLlmStep({
    step: "classify_evidence",
    meta: {
      claimId: claim.id,
      sourceUrl: source.url,
      domain: source.domain,
      fullText: source.fullText,
    },
    call: () =>
      generateStructuredObject({
        role: "fast",
        schema: EvidenceClassificationSchema,
        schemaName: CLASSIFY_EVIDENCE_SCHEMA_NAME,
        prompt: {
          system: CLASSIFY_EVIDENCE_SYSTEM,
          prompt: buildClassifyEvidencePrompt({
            claim: claim.text,
            sourceUrl: source.url,
            domain: source.domain,
            passages: formatPassages(source.passages),
          }),
        },
        provider: deps.llm,
        roleModels: deps.roleModels,
        signal: deps.signal,
      }),
  });

  return { data: output.data, trace: output.trace };
}

import { z } from "zod/v4";
import {
  generateStructuredObject,
  type LLMProvider,
  type RoleModelMap,
} from "@/lib/llm";
import { PipelineError } from "@/lib/errors";
import type { Claim, NormalizedInput } from "./types";
import {
  buildExtractClaimsPrompt,
  EXTRACT_CLAIMS_SCHEMA_NAME,
  EXTRACT_CLAIMS_SYSTEM,
} from "./prompts/extract-claims";
import { executeLlmStep, type LlmStepOutput } from "./step";

const ExtractedClaimSchema = z
  .object({
    text: z.string().trim().min(1).max(500),
    centrality: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    checkable: z.boolean(),
    notCheckableReason: z.string().trim().max(240).nullable(),
  })
  .superRefine((value, ctx) => {
    if (
      !value.checkable &&
      (value.notCheckableReason === null ||
        value.notCheckableReason.length === 0)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["notCheckableReason"],
        message: "notCheckableReason is required when checkable is false",
      });
    }
  });

const ExtractedClaimsSchema = z.object({
  claims: z.array(ExtractedClaimSchema).max(5),
});

export interface ExtractClaimsDeps {
  llm: LLMProvider;
  roleModels?: Partial<RoleModelMap>;
  signal?: AbortSignal;
  today?: Date;
}

/**
 * Extracts at most five atomic claims from normalized input and assigns
 * stable claim IDs (`c1`, `c2`, ...) in code.
 */
export async function extractClaims(
  input: NormalizedInput,
  deps: ExtractClaimsDeps,
): Promise<LlmStepOutput<Claim[]>> {
  if (input.text.trim().length === 0) {
    throw new PipelineError({
      step: "extract_claims",
      code: "INPUT_INVALID",
      message: "Input text is empty",
      retryable: false,
    });
  }

  const today = deps.today ?? new Date();

  const output = await executeLlmStep({
    step: "extract_claims",
    meta: {
      inputType: input.type,
      inputChars: input.text.length,
    },
    call: () =>
      generateStructuredObject({
        role: "fast",
        schema: ExtractedClaimsSchema,
        schemaName: EXTRACT_CLAIMS_SCHEMA_NAME,
        prompt: {
          system: EXTRACT_CLAIMS_SYSTEM,
          prompt: buildExtractClaimsPrompt({
            text: input.text,
            todayIso: today.toISOString().slice(0, 10),
            publishedAt: input.publishedAt,
            title: input.title,
          }),
        },
        provider: deps.llm,
        roleModels: deps.roleModels,
        signal: deps.signal,
      }),
  });

  const claims: Claim[] = output.data.claims.map((claim, index) => ({
    id: `c${index + 1}`,
    text: claim.text.replace(/\s+/g, " ").trim(),
    centrality: claim.centrality,
    checkable: claim.checkable,
    ...(typeof claim.notCheckableReason === "string" &&
    claim.notCheckableReason.length > 0
      ? { notCheckableReason: claim.notCheckableReason }
      : {}),
  }));

  return { data: claims, trace: output.trace };
}

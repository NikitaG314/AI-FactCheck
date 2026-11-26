import { z } from "zod/v4";
import {
  generateStructuredObject,
  type LLMProvider,
  type RoleModelMap,
} from "@/lib/llm";
import { PipelineError } from "@/lib/errors";
import type { Claim } from "./types";
import {
  buildClaimQueriesPrompt,
  CLAIM_QUERIES_SCHEMA_NAME,
  CLAIM_QUERIES_SYSTEM,
} from "./prompts/queries";
import { executeLlmStep, type LlmStepOutput } from "./step";

const QueriesSchema = z.object({
  queries: z.array(z.string().trim().min(3).max(200)).min(2).max(4),
});

export interface GenerateQueriesDeps {
  llm: LLMProvider;
  roleModels?: Partial<RoleModelMap>;
  signal?: AbortSignal;
}

/**
 * Generates 2-4 search queries for a claim: neutral, adversarial, and
 * primary-source oriented.
 */
export async function generateQueries(
  claim: Claim,
  deps: GenerateQueriesDeps,
): Promise<LlmStepOutput<string[]>> {
  const output = await executeLlmStep({
    step: "generate_queries",
    meta: { claimId: claim.id },
    call: () =>
      generateStructuredObject({
        role: "fast",
        schema: QueriesSchema,
        schemaName: CLAIM_QUERIES_SCHEMA_NAME,
        prompt: {
          system: CLAIM_QUERIES_SYSTEM,
          prompt: buildClaimQueriesPrompt(claim.text),
        },
        provider: deps.llm,
        roleModels: deps.roleModels,
        signal: deps.signal,
      }),
  });

  const seen = new Set<string>();
  const queries: string[] = [];

  for (const query of output.data.queries) {
    const normalized = query.replace(/\s+/g, " ").trim();
    const key = normalized.toLowerCase();
    if (normalized.length > 0 && !seen.has(key)) {
      seen.add(key);
      queries.push(normalized);
    }
  }

  if (queries.length < 2) {
    throw new PipelineError({
      step: "generate_queries",
      code: "LLM_FAILED",
      message: "Query generation returned fewer than two unique queries",
      retryable: false,
    });
  }

  return { data: queries.slice(0, 4), trace: output.trace };
}

import { APICallError, NoObjectGeneratedError, TypeValidationError } from "ai";
import type { z } from "zod/v4";
import { PipelineError, ProviderNotImplementedError } from "@/lib/errors";
import { getLLMProvider, getRoleModels, type RoleModelMap } from "./config";
import type {
  GenerateObjectResult,
  LLMProvider,
  LLMRole,
  PromptParts,
} from "./types";

export type {
  GenerateObjectArgs,
  GenerateObjectResult,
  ImageInput,
  LLMProvider,
  LLMRole,
  PromptParts,
  Usage,
} from "./types";
export { getLLMProvider, getRoleModels, type RoleModelMap } from "./config";
export { estimateCostUsd } from "./pricing";

export interface CallLLMOptions<T> {
  role: LLMRole;
  schema: z.ZodType<T>;
  schemaName?: string;
  prompt: PromptParts;
  signal?: AbortSignal;
  provider?: LLMProvider;
  roleModels?: Partial<RoleModelMap>;
  timeoutMs?: number;
}

export interface CallLLMOutput<T> extends GenerateObjectResult<T> {
  provider: string;
  retries: number;
}

function isSchemaError(err: unknown): boolean {
  return (
    NoObjectGeneratedError.isInstance(err) ||
    TypeValidationError.isInstance(err) ||
    (err instanceof Error && err.name === "ZodError")
  );
}

/**
 * True when the next model in the fallback list should be tried: rate limits,
 * server errors, timeouts, and models the gateway refuses to serve for this
 * account (403/404, for example a provider blocked by a data policy).
 */
function shouldTryNextModel(err: unknown): boolean {
  if (err instanceof Error && err.name === "AbortError") {
    return true;
  }
  if (APICallError.isInstance(err)) {
    const status = err.statusCode;
    if (
      status === 402 ||
      status === 403 ||
      status === 404 ||
      status === 429 ||
      (status !== undefined && status >= 500)
    ) {
      return true;
    }
  }
  if (err instanceof Error) {
    const msg = err.message.toLowerCase();
    if (
      msg.includes("402") ||
      msg.includes("in-flight") ||
      msg.includes("available credits") ||
      msg.includes("403") ||
      msg.includes("404") ||
      msg.includes("429") ||
      msg.includes("rate limit") ||
      msg.includes("timeout") ||
      msg.includes("timed out") ||
      msg.includes("500") ||
      msg.includes("502") ||
      msg.includes("503") ||
      msg.includes("504")
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Generates a structured object using the configured LLM provider and role.
 *
 * Behavior per architecture.md section 3:
 * 1. Calls the first model in the role's ordered list.
 * 2. On schema validation failure: retries once with the validation error appended.
 * 3. On 5xx, 429, 403, 404, or timeout: moves to the next model in the list.
 * 4. If all models are exhausted: throws PipelineError with code LLM_FAILED.
 */
export async function generateStructuredObject<T>(
  options: CallLLMOptions<T>,
): Promise<CallLLMOutput<T>> {
  const provider = options.provider ?? getLLMProvider();
  const models = getRoleModels(options.roleModels)[options.role];

  if (models.length === 0) {
    throw new PipelineError({
      step: "llm",
      code: "LLM_FAILED",
      message: `No models configured for role "${options.role}"`,
      retryable: false,
    });
  }

  let totalRetries = 0;
  let lastError: unknown;

  for (const model of models) {
    const timeoutSignal = options.timeoutMs
      ? AbortSignal.timeout(options.timeoutMs)
      : undefined;
    const signal =
      options.signal && timeoutSignal
        ? AbortSignal.any([options.signal, timeoutSignal])
        : options.signal ?? timeoutSignal;

    try {
      const res = await provider.generateObject({
        model,
        schema: options.schema,
        schemaName: options.schemaName,
        prompt: options.prompt,
        signal,
      });

      return {
        ...res,
        provider: provider.name,
        retries: totalRetries,
      };
    } catch (err) {
      if (err instanceof ProviderNotImplementedError) {
        throw err;
      }

      lastError = err;

      // Schema validation failure: retry once on the same model with error context
      if (isSchemaError(err)) {
        totalRetries += 1;
        const errMessage = err instanceof Error ? err.message : String(err);
        const retryPrompt: PromptParts = {
          ...options.prompt,
          prompt: `${options.prompt.prompt}\n\n[Previous attempt failed schema validation with error: ${errMessage}. Fix the output to strictly match the required JSON schema.]`,
        };

        try {
          const retryRes = await provider.generateObject({
            model,
            schema: options.schema,
            schemaName: options.schemaName,
            prompt: retryPrompt,
            signal,
          });

          return {
            ...retryRes,
            provider: provider.name,
            retries: totalRetries,
          };
        } catch (retryErr) {
          if (retryErr instanceof ProviderNotImplementedError) {
            throw retryErr;
          }
          lastError = retryErr;
          if (!shouldTryNextModel(retryErr)) {
            throw new PipelineError({
              step: "llm",
              code: "LLM_FAILED",
              message: `Schema validation failed after retry on model "${model}": ${
                retryErr instanceof Error ? retryErr.message : String(retryErr)
              }`,
              retryable: false,
              cause: retryErr,
            });
          }
          // Transient error on retry -> fall through to next model
          totalRetries += 1;
          continue;
        }
      }

      // Transient error (429, 5xx, timeout): move to next model in fallback list
      if (shouldTryNextModel(err)) {
        totalRetries += 1;
        continue;
      }

      // Non-retryable error
      throw new PipelineError({
        step: "llm",
        code: "LLM_FAILED",
        message: `LLM call failed on model "${model}": ${
          err instanceof Error ? err.message : String(err)
        }`,
        retryable: false,
        cause: err,
      });
    }
  }

  throw new PipelineError({
    step: "llm",
    code: "LLM_FAILED",
    message: `All models exhausted for role "${options.role}": ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
    retryable: true,
    cause: lastError,
  });
}

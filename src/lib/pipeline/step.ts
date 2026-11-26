import type { CallLLMOutput } from "@/lib/llm";
import type { StepTrace } from "@/lib/trace";
import { createFailedStepTrace } from "@/lib/trace";

export interface LlmStepOutput<T> {
  data: T;
  trace: StepTrace;
}

/**
 * Error wrapper that carries the failed step trace so the orchestrator can
 * record it before rethrowing the original cause.
 */
export class StepExecutionError extends Error {
  readonly stepTrace: StepTrace;

  constructor(stepTrace: StepTrace, cause: unknown) {
    super(
      `Step "${stepTrace.step}" failed: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    );
    this.name = "StepExecutionError";
    this.stepTrace = stepTrace;
    this.cause = cause;
  }
}

export async function executeLlmStep<T>(args: {
  step: string;
  meta?: Record<string, unknown>;
  call: () => Promise<CallLLMOutput<T>>;
}): Promise<LlmStepOutput<T>> {
  const startedAt = new Date().toISOString();
  const start = performance.now();

  try {
    const output = await args.call();
    return {
      data: output.data,
      trace: {
        step: args.step,
        startedAt,
        endedAt: new Date().toISOString(),
        durationMs: Math.round(performance.now() - start),
        provider: output.provider,
        model: output.model,
        tokensIn: output.usage.tokensIn,
        tokensOut: output.usage.tokensOut,
        costUsd: output.costUsd ?? 0,
        retries: output.retries,
        meta: args.meta,
      },
    };
  } catch (err) {
    const stepTrace = createFailedStepTrace(
      args.step,
      startedAt,
      err instanceof Error ? err.message : String(err),
      args.meta,
    );
    throw new StepExecutionError(stepTrace, err);
  }
}

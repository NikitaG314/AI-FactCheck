/**
 * Step-level tracing for the fact-check pipeline.
 * Records duration, tokens, cost, provider, model, retries, and errors
 * for each pipeline step. Aggregated into the check's trace field.
 */

export interface StepTrace {
  step: string;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  provider?: string;
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
  costUsd?: number;
  retries?: number;
  error?: string;
  meta?: Record<string, unknown>;
}

export interface CheckTrace {
  checkId: string;
  steps: StepTrace[];
  totalDurationMs: number;
  totalCostUsd: number;
  totalTokensIn: number;
  totalTokensOut: number;
}

export function createCheckTrace(checkId: string): CheckTrace {
  return {
    checkId,
    steps: [],
    totalDurationMs: 0,
    totalCostUsd: 0,
    totalTokensIn: 0,
    totalTokensOut: 0,
  };
}

export function addStepTrace(trace: CheckTrace, step: StepTrace): void {
  trace.steps.push(step);
  trace.totalDurationMs += step.durationMs;
  trace.totalCostUsd += step.costUsd ?? 0;
  trace.totalTokensIn += step.tokensIn ?? 0;
  trace.totalTokensOut += step.tokensOut ?? 0;
}

/**
 * Records a failed step trace. For use in catch blocks where we want
 * to record the failure before rethrowing.
 */
export function createFailedStepTrace(
  stepName: string,
  startedAt: string,
  error: string,
  meta?: Record<string, unknown>,
): StepTrace {
  const endedAt = new Date().toISOString();
  const start = new Date(startedAt).getTime();
  const end = new Date(endedAt).getTime();
  return {
    step: stepName,
    startedAt,
    endedAt,
    durationMs: end - start,
    error,
    meta,
  };
}

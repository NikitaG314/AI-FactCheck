import { PipelineError } from "@/lib/errors";
import type { PipelineEvent } from "@/lib/pipeline/run";

export interface SseMessage {
  event: string;
  data: unknown;
}

export interface ErrorPayload {
  code: string;
  message: string;
  retryable: boolean;
}

export function formatSseEvent(event: string, data: unknown): string {
  return `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

/**
 * Maps pipeline events to the public SSE contract. The pipeline's own `done`
 * event is dropped because the API replaces it with one that includes the
 * persisted permalink slug.
 */
export function mapPipelineEventToSse(event: PipelineEvent): SseMessage | null {
  switch (event.type) {
    case "step":
      return {
        event: "step",
        data:
          event.ms === undefined
            ? { step: event.step, status: event.status }
            : { step: event.step, status: event.status, ms: event.ms },
      };
    case "claims":
      return {
        event: "claims",
        data: {
          claims: event.claims.map((claim) => ({
            id: claim.id,
            text: claim.text,
            centrality: claim.centrality,
            checkable: claim.checkable,
          })),
        },
      };
    case "claim_result":
      return {
        event: "claim_result",
        data: {
          claimId: event.claimId,
          score: event.result.score,
          label: event.result.label,
          confidence: event.result.confidence,
          explanation: event.result.explanation,
          evidence: event.result.evidence,
        },
      };
    case "done":
      return null;
  }
}

const SAFE_LLM_PREFIXES = [
  "No models configured",
];

function sanitizePipelineErrorMessage(err: PipelineError): string {
  if (err.code !== "LLM_FAILED") {
    return err.message;
  }
  const isSafeConfigHint =
    err.message.includes("is required when LLM_PROVIDER=") ||
    SAFE_LLM_PREFIXES.some((prefix) => err.message.startsWith(prefix));
  if (isSafeConfigHint) {
    return err.message;
  }
  return "Language model request failed. Check server configuration or try again.";
}

export function toErrorPayload(err: unknown): ErrorPayload {
  if (err instanceof PipelineError) {
    return {
      code: err.code,
      message: sanitizePipelineErrorMessage(err),
      retryable: err.retryable,
    };
  }

  return {
    code: "INTERNAL",
    message: "An unexpected error occurred",
    retryable: false,
  };
}

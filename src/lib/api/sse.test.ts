import { describe, expect, it } from "vitest";
import { PipelineError } from "@/lib/errors";
import type { PipelineEvent } from "@/lib/pipeline/run";
import type { ClaimResult } from "@/lib/pipeline/types";
import {
  formatSseEvent,
  mapPipelineEventToSse,
  toErrorPayload,
} from "./sse";

function claimResult(): ClaimResult {
  return {
    claim: {
      id: "c1",
      text: "The economy grew.",
      centrality: 3,
      checkable: true,
    },
    evidence: [],
    score: 100,
    label: "SUPPORTED",
    confidence: "high",
    explanation: "Evidence supports the claim [e1].",
    citationRejected: 0,
  };
}

describe("formatSseEvent", () => {
  it("formats an SSE frame with an event name and JSON data", () => {
    expect(formatSseEvent("step", { step: "search", status: "start" })).toBe(
      'event: step\ndata: {"step":"search","status":"start"}\n\n',
    );
  });
});

describe("mapPipelineEventToSse", () => {
  it("maps step events and includes ms when present", () => {
    expect(
      mapPipelineEventToSse({
        type: "step",
        step: "search",
        status: "done",
        ms: 120,
      }),
    ).toEqual({
      event: "step",
      data: { step: "search", status: "done", ms: 120 },
    });
  });

  it("maps claims without internal fields", () => {
    const message = mapPipelineEventToSse({
      type: "claims",
      claims: [
        {
          id: "c1",
          text: "The economy grew.",
          centrality: 3,
          checkable: true,
          notCheckableReason: "internal",
        },
      ],
    });

    expect(message).toEqual({
      event: "claims",
      data: {
        claims: [
          {
            id: "c1",
            text: "The economy grew.",
            centrality: 3,
            checkable: true,
          },
        ],
      },
    });
  });

  it("maps claim results to the public contract", () => {
    const result = claimResult();
    const message = mapPipelineEventToSse({
      type: "claim_result",
      claimId: "c1",
      result,
    });

    expect(message?.event).toBe("claim_result");
    expect(message?.data).toEqual({
      claimId: "c1",
      score: 100,
      label: "SUPPORTED",
      confidence: "high",
      explanation: "Evidence supports the claim [e1].",
      evidence: [],
    });
  });

  it("drops the pipeline done event", () => {
    const event: PipelineEvent = {
      type: "done",
      overall: {
        score: 100,
        label: "SUPPORTED",
        confidence: "high",
        partial: false,
      },
      costUsd: 0.01,
      latencyMs: 1000,
    };
    expect(mapPipelineEventToSse(event)).toBeNull();
  });
});

describe("toErrorPayload", () => {
  it("preserves typed pipeline errors", () => {
    const payload = toErrorPayload(
      new PipelineError({
        step: "budget",
        code: "BUDGET_EXHAUSTED",
        message: "Daily budget exhausted",
        retryable: false,
      }),
    );

    expect(payload).toEqual({
      code: "BUDGET_EXHAUSTED",
      message: "Daily budget exhausted",
      retryable: false,
    });
  });

  it("maps unknown errors to INTERNAL without leaking details", () => {
    expect(toErrorPayload(new Error("secret detail"))).toEqual({
      code: "INTERNAL",
      message: "An unexpected error occurred",
      retryable: false,
    });
  });

  it("redacts raw upstream LLM SDK errors while keeping missing-key hints", () => {
    expect(
      toErrorPayload(
        new PipelineError({
          step: "llm",
          code: "LLM_FAILED",
          message: 'LLM call failed on model "m1": Bearer sk-leaked response body',
          retryable: false,
        }),
      ),
    ).toEqual({
      code: "LLM_FAILED",
      message:
        "Language model request failed. Check server configuration or try again.",
      retryable: false,
    });

    expect(
      toErrorPayload(
        new PipelineError({
          step: "llm",
          code: "LLM_FAILED",
          message: "OPENROUTER_API_KEY is required when LLM_PROVIDER=openrouter",
          retryable: false,
        }),
      ).message,
    ).toBe("OPENROUTER_API_KEY is required when LLM_PROVIDER=openrouter");
  });
});

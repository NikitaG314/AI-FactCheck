import { describe, it, expect } from "vitest";
import {
  createCheckTrace,
  addStepTrace,
  createFailedStepTrace,
  type StepTrace,
} from "./trace";

describe("trace", () => {
  it("creates an empty check trace with zero totals", () => {
    const trace = createCheckTrace("test-check-id");
    expect(trace.checkId).toBe("test-check-id");
    expect(trace.steps).toHaveLength(0);
    expect(trace.totalDurationMs).toBe(0);
    expect(trace.totalCostUsd).toBe(0);
    expect(trace.totalTokensIn).toBe(0);
    expect(trace.totalTokensOut).toBe(0);
  });

  it("accumulates step traces correctly", () => {
    const trace = createCheckTrace("test-id");

    const step1: StepTrace = {
      step: "extract-claims",
      startedAt: "2024-01-01T00:00:00.000Z",
      endedAt: "2024-01-01T00:00:01.500Z",
      durationMs: 1500,
      provider: "openrouter",
      model: "google/gemini-2.0-flash-001",
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
    };

    const step2: StepTrace = {
      step: "classify-evidence",
      startedAt: "2024-01-01T00:00:02.000Z",
      endedAt: "2024-01-01T00:00:03.200Z",
      durationMs: 1200,
      provider: "openrouter",
      model: "google/gemini-2.0-flash-001",
      tokensIn: 200,
      tokensOut: 80,
      costUsd: 0.002,
    };

    addStepTrace(trace, step1);
    addStepTrace(trace, step2);

    expect(trace.steps).toHaveLength(2);
    expect(trace.totalDurationMs).toBe(2700);
    expect(trace.totalCostUsd).toBeCloseTo(0.003);
    expect(trace.totalTokensIn).toBe(300);
    expect(trace.totalTokensOut).toBe(130);
  });

  it("handles steps without cost or tokens", () => {
    const trace = createCheckTrace("test-id");

    const step: StepTrace = {
      step: "fetch-page",
      startedAt: "2024-01-01T00:00:00.000Z",
      endedAt: "2024-01-01T00:00:00.800Z",
      durationMs: 800,
    };

    addStepTrace(trace, step);

    expect(trace.totalDurationMs).toBe(800);
    expect(trace.totalCostUsd).toBe(0);
    expect(trace.totalTokensIn).toBe(0);
    expect(trace.totalTokensOut).toBe(0);
  });

  it("creates a failed step trace with correct duration", () => {
    const startedAt = "2024-01-01T00:00:00.000Z";
    const step = createFailedStepTrace(
      "search",
      startedAt,
      "SEARCH_UNAVAILABLE: all providers failed",
      { providers: ["tavily", "serper", "exa"] },
    );

    expect(step.step).toBe("search");
    expect(step.error).toBe("SEARCH_UNAVAILABLE: all providers failed");
    expect(step.meta).toEqual({ providers: ["tavily", "serper", "exa"] });
    expect(step.durationMs).toBeGreaterThanOrEqual(0);
  });

  it("records error in step trace", () => {
    const trace = createCheckTrace("test-id");

    const step: StepTrace = {
      step: "classify",
      startedAt: "2024-01-01T00:00:00.000Z",
      endedAt: "2024-01-01T00:00:02.000Z",
      durationMs: 2000,
      error: "LLM_FAILED",
      retries: 2,
    };

    addStepTrace(trace, step);

    expect(trace.steps[0]?.error).toBe("LLM_FAILED");
    expect(trace.steps[0]?.retries).toBe(2);
  });
});

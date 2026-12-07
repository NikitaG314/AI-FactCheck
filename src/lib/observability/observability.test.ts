import { describe, expect, it } from "vitest";
import { createCheckTrace, addStepTrace } from "@/lib/trace";
import { logEvent, sanitizeLogFields } from "./logger";
import { MetricsRegistry, toPrometheusText } from "./metrics";

describe("structured logger", () => {
  it("redacts secrets and raw input fields while keeping token counters", () => {
    const sanitized = sanitizeLogFields({
      checkId: "chk-1",
      apiKey: "sk-secret",
      openrouter_api_key: "sk-or-123",
      inputText: "Full user text",
      tokensIn: 120,
      tokensOut: 40,
    });

    expect(sanitized["checkId"]).toBe("chk-1");
    expect(sanitized["apiKey"]).toBe("[REDACTED]");
    expect(sanitized["openrouter_api_key"]).toBe("[REDACTED]");
    expect(sanitized["inputText"]).toBe("[REDACTED]");
    expect(sanitized["tokensIn"]).toBe(120);
    expect(sanitized["tokensOut"]).toBe(40);
  });

  it("truncates long strings and emits valid single-line JSON", () => {
    let emitted = "";
    const record = logEvent(
      "info",
      "check.done",
      { checkId: "chk-2", message: "a".repeat(350) },
      (_level, line) => {
        emitted = line;
      },
    );

    const parsed = JSON.parse(emitted) as Record<string, unknown>;
    expect(parsed["level"]).toBe("info");
    expect(parsed["event"]).toBe("check.done");
    expect(parsed["checkId"]).toBe("chk-2");
    expect(String(record["message"])).toContain("...[truncated 350 chars]");

    const scrubbed = sanitizeLogFields({
      message: "Upstream error Bearer secret-tok and key sk-or-1234567890",
    });
    expect(scrubbed["message"]).not.toContain("secret-tok");
    expect(scrubbed["message"]).not.toContain("sk-or-1234567890");
    expect(String(scrubbed["message"])).toContain("[REDACTED_SECRET]");
  });
});

describe("metrics registry", () => {
  it("aggregates check counts, latency percentiles, step metrics, and model usage", () => {
    const registry = new MetricsRegistry();
    registry.recordRejected("BUSY");
    registry.recordRejected("BUSY");
    registry.recordRejected("BUDGET_EXHAUSTED");

    const t1 = createCheckTrace("c1");
    addStepTrace(t1, {
      step: "extract_claims",
      startedAt: "2026-12-07T00:00:00.000Z",
      endedAt: "2026-12-07T00:00:00.200Z",
      durationMs: 200,
      model: "google/gemini-2.5-flash-lite",
      tokensIn: 100,
      tokensOut: 50,
      costUsd: 0.001,
      retries: 1,
    });

    const t2 = createCheckTrace("c2");
    addStepTrace(t2, {
      step: "extract_claims",
      startedAt: "2026-12-07T00:00:01.000Z",
      endedAt: "2026-12-07T00:00:01.400Z",
      durationMs: 400,
      model: "google/gemini-2.5-flash-lite",
      tokensIn: 200,
      tokensOut: 60,
      costUsd: 0.002,
    });

    registry.recordCheckSuccess({
      latencyMs: 1000,
      costUsd: 0.001,
      trace: t1,
      citationsRejected: 2,
    });
    registry.recordCheckSuccess({
      latencyMs: 3000,
      costUsd: 0.002,
      trace: t2,
      citationsRejected: 1,
    });
    registry.recordCheckFailure({ code: "LLM_FAILED", latencyMs: 500 });

    const snap = registry.snapshot(1);
    expect(snap.activeChecks).toBe(1);
    expect(snap.checks.total).toBe(3);
    expect(snap.checks.succeeded).toBe(2);
    expect(snap.checks.failed).toBe(1);
    expect(snap.checks.rejected).toBe(3);
    expect(snap.checks.rejectedByCode["BUSY"]).toBe(2);
    expect(snap.latencyMs.p50).toBe(1000);
    expect(snap.latencyMs.p95).toBe(3000);
    expect(snap.tokens).toEqual({ in: 300, out: 110 });
    expect(snap.costUsd.total).toBeCloseTo(0.003, 6);
    expect(snap.citationsRejectedTotal).toBe(3);
    expect(snap.llmRetriesTotal).toBe(1);
    expect(snap.steps["extract_claims"]?.avgMs).toBe(300);
    expect(snap.models["google/gemini-2.5-flash-lite"]?.calls).toBe(2);

    const prom = toPrometheusText(snap);
    expect(prom).toContain('factcheck_checks_total{status="succeeded"} 2');
    expect(prom).toContain("factcheck_citations_rejected_total 3");
    expect(prom).toContain('factcheck_step_duration_ms_avg{step="extract_claims"} 300');
  });
});

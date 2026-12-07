/**
 * In-process operational metrics collector and Prometheus text formatter.
 * Aggregates check counts, rejection codes, rolling latency percentiles,
 * token/cost totals, step timings, and model usage.
 */

import type { CheckTrace } from "@/lib/trace";

export interface LatencyStats {
  count: number;
  avg: number;
  p50: number;
  p95: number;
  max: number;
}

export interface StepMetric {
  count: number;
  errors: number;
  avgMs: number;
  p95Ms: number;
  costUsd: number;
}

export interface ModelMetric {
  calls: number;
  errors: number;
  retries: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
}

export interface MetricsSnapshot {
  uptimeSec: number;
  activeChecks: number;
  checks: {
    total: number;
    succeeded: number;
    failed: number;
    rejected: number;
    rejectedByCode: Record<string, number>;
  };
  latencyMs: LatencyStats;
  tokens: {
    in: number;
    out: number;
  };
  costUsd: {
    total: number;
    avgPerCheck: number;
  };
  citationsRejectedTotal: number;
  llmRetriesTotal: number;
  steps: Record<string, StepMetric>;
  models: Record<string, ModelMetric>;
}

const MAX_WINDOW = 256;

function pushRolling(list: number[], value: number): void {
  if (list.length >= MAX_WINDOW) {
    list.shift();
  }
  list.push(value);
}

function computeLatencyStats(values: readonly number[]): LatencyStats {
  if (values.length === 0) {
    return { count: 0, avg: 0, p50: 0, p95: 0, max: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const sum = sorted.reduce((acc, v) => acc + v, 0);
  const pick = (p: number): number => {
    const idx = Math.min(
      sorted.length - 1,
      Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
    );
    return sorted[idx] ?? 0;
  };
  return {
    count: sorted.length,
    avg: Math.round(sum / sorted.length),
    p50: pick(50),
    p95: pick(95),
    max: sorted[sorted.length - 1] ?? 0,
  };
}

interface InternalStepState {
  count: number;
  errors: number;
  durations: number[];
  costUsd: number;
}

export class MetricsRegistry {
  private readonly startedAt = Date.now();
  private checksTotal = 0;
  private checksSucceeded = 0;
  private checksFailed = 0;
  private checksRejected = 0;
  private readonly rejectedByCode: Record<string, number> = {};
  private readonly latencies: number[] = [];
  private totalTokensIn = 0;
  private totalTokensOut = 0;
  private totalCostUsd = 0;
  private citationsRejectedTotal = 0;
  private llmRetriesTotal = 0;
  private readonly steps = new Map<string, InternalStepState>();
  private readonly models = new Map<string, ModelMetric>();

  recordRejected(code: string): void {
    this.checksRejected += 1;
    this.rejectedByCode[code] = (this.rejectedByCode[code] ?? 0) + 1;
  }

  recordCheckSuccess(args: {
    latencyMs: number;
    costUsd: number;
    trace: CheckTrace;
    citationsRejected: number;
  }): void {
    this.checksTotal += 1;
    this.checksSucceeded += 1;
    pushRolling(this.latencies, args.latencyMs);
    this.totalCostUsd += args.costUsd;
    this.totalTokensIn += args.trace.totalTokensIn;
    this.totalTokensOut += args.trace.totalTokensOut;
    this.citationsRejectedTotal += args.citationsRejected;
    this.ingestTrace(args.trace);
  }

  recordCheckFailure(args: {
    code: string;
    latencyMs?: number;
    trace?: CheckTrace;
  }): void {
    this.checksTotal += 1;
    this.checksFailed += 1;
    this.rejectedByCode[args.code] = (this.rejectedByCode[args.code] ?? 0) + 1;
    if (args.latencyMs !== undefined) {
      pushRolling(this.latencies, args.latencyMs);
    }
    if (args.trace) {
      this.totalCostUsd += args.trace.totalCostUsd;
      this.totalTokensIn += args.trace.totalTokensIn;
      this.totalTokensOut += args.trace.totalTokensOut;
      this.ingestTrace(args.trace);
    }
  }

  private ingestTrace(trace: CheckTrace): void {
    for (const step of trace.steps) {
      const existingStep = this.steps.get(step.step) ?? {
        count: 0,
        errors: 0,
        durations: [],
        costUsd: 0,
      };
      existingStep.count += 1;
      if (step.error) {
        existingStep.errors += 1;
      }
      pushRolling(existingStep.durations, step.durationMs);
      existingStep.costUsd += step.costUsd ?? 0;
      this.steps.set(step.step, existingStep);

      const retries = step.retries ?? 0;
      this.llmRetriesTotal += retries;

      if (step.model) {
        const existingModel = this.models.get(step.model) ?? {
          calls: 0,
          errors: 0,
          retries: 0,
          tokensIn: 0,
          tokensOut: 0,
          costUsd: 0,
        };
        existingModel.calls += 1;
        if (step.error) {
          existingModel.errors += 1;
        }
        existingModel.retries += retries;
        existingModel.tokensIn += step.tokensIn ?? 0;
        existingModel.tokensOut += step.tokensOut ?? 0;
        existingModel.costUsd += step.costUsd ?? 0;
        this.models.set(step.model, existingModel);
      }
    }
  }

  snapshot(activeChecks = 0): MetricsSnapshot {
    const stepSummary: Record<string, StepMetric> = {};
    for (const [name, state] of this.steps.entries()) {
      const stats = computeLatencyStats(state.durations);
      stepSummary[name] = {
        count: state.count,
        errors: state.errors,
        avgMs: stats.avg,
        p95Ms: stats.p95,
        costUsd: Number(state.costUsd.toFixed(6)),
      };
    }

    const modelSummary: Record<string, ModelMetric> = {};
    for (const [model, state] of this.models.entries()) {
      modelSummary[model] = {
        ...state,
        costUsd: Number(state.costUsd.toFixed(6)),
      };
    }

    return {
      uptimeSec: Math.round((Date.now() - this.startedAt) / 1000),
      activeChecks,
      checks: {
        total: this.checksTotal,
        succeeded: this.checksSucceeded,
        failed: this.checksFailed,
        rejected: this.checksRejected,
        rejectedByCode: { ...this.rejectedByCode },
      },
      latencyMs: computeLatencyStats(this.latencies),
      tokens: {
        in: this.totalTokensIn,
        out: this.totalTokensOut,
      },
      costUsd: {
        total: Number(this.totalCostUsd.toFixed(6)),
        avgPerCheck:
          this.checksTotal === 0
            ? 0
            : Number((this.totalCostUsd / this.checksTotal).toFixed(6)),
      },
      citationsRejectedTotal: this.citationsRejectedTotal,
      llmRetriesTotal: this.llmRetriesTotal,
      steps: stepSummary,
      models: modelSummary,
    };
  }
}

export function toPrometheusText(s: MetricsSnapshot): string {
  const lines = [
    "# HELP factcheck_active_checks Currently executing fact-check pipelines.",
    "# TYPE factcheck_active_checks gauge",
    `factcheck_active_checks ${s.activeChecks}`,
    "# HELP factcheck_checks_total Completed checks by status.",
    "# TYPE factcheck_checks_total counter",
    `factcheck_checks_total{status="succeeded"} ${s.checks.succeeded}`,
    `factcheck_checks_total{status="failed"} ${s.checks.failed}`,
    `factcheck_checks_total{status="rejected"} ${s.checks.rejected}`,
    "# HELP factcheck_check_duration_ms Check latency summary in milliseconds.",
    "# TYPE factcheck_check_duration_ms gauge",
    `factcheck_check_duration_ms{stat="avg"} ${s.latencyMs.avg}`,
    `factcheck_check_duration_ms{stat="p50"} ${s.latencyMs.p50}`,
    `factcheck_check_duration_ms{stat="p95"} ${s.latencyMs.p95}`,
    "# HELP factcheck_tokens_total Total LLM tokens processed.",
    "# TYPE factcheck_tokens_total counter",
    `factcheck_tokens_total{direction="in"} ${s.tokens.in}`,
    `factcheck_tokens_total{direction="out"} ${s.tokens.out}`,
    "# HELP factcheck_cost_usd_total Cumulative estimated LLM spend in USD.",
    "# TYPE factcheck_cost_usd_total counter",
    `factcheck_cost_usd_total ${s.costUsd.total}`,
    "# HELP factcheck_citations_rejected_total Non-verbatim quotes dropped by verifier.",
    "# TYPE factcheck_citations_rejected_total counter",
    `factcheck_citations_rejected_total ${s.citationsRejectedTotal}`,
    "# HELP factcheck_llm_retries_total LLM retry and model failover attempts.",
    "# TYPE factcheck_llm_retries_total counter",
    `factcheck_llm_retries_total ${s.llmRetriesTotal}`,
  ];

  for (const [step, metric] of Object.entries(s.steps)) {
    const safeStep = step.replaceAll('"', "");
    lines.push(
      `factcheck_step_duration_ms_avg{step="${safeStep}"} ${metric.avgMs}`,
    );
  }

  return `${lines.join("\n")}\n`;
}

let singleton: MetricsRegistry | undefined;

export function getMetricsRegistry(): MetricsRegistry {
  if (!singleton) {
    singleton = new MetricsRegistry();
  }
  return singleton;
}

/**
 * Pipeline orchestration for text checks.
 *
 * Steps: extract claims -> per claim (queries -> search -> fetch -> classify
 * -> verify citations -> score -> explanation) -> aggregate overall result.
 * Claims and sources run with bounded concurrency. Every step records trace
 * data, and the per-check cost cap aborts the run when exceeded.
 */

import { randomUUID } from "node:crypto";
import { PipelineError } from "@/lib/errors";
import type { LLMProvider, RoleModelMap } from "@/lib/llm";
import { logEvent } from "@/lib/observability/logger";
import {
  wrapLLMProvider,
  wrapSearchProvider,
  type ReplayStore,
} from "@/lib/replay";
import type { SearchProvider } from "@/lib/search";
import {
  addStepTrace,
  createCheckTrace,
  createFailedStepTrace,
  type CheckTrace,
  type StepTrace,
} from "@/lib/trace";
import { aggregateOverall } from "./aggregate";
import { classifyEvidence } from "./classify-evidence";
import { mapWithConcurrency } from "./concurrency";
import { extractClaims } from "./extract-claims";
import { generateQueries } from "./queries";
import { retrieveSources, type FetchedPage } from "./retrieve";
import { scoreClaim } from "./score";
import { StepExecutionError } from "./step";
import type {
  Claim,
  ClaimResult,
  EvidenceItem,
  NormalizedInput,
  OverallResult,
  Source,
} from "./types";
import { generateExplanation } from "./verdict";
import { verifyCitations } from "./verify-citations";

export type PipelineEvent =
  | {
      type: "step";
      step: string;
      status: "start" | "done";
      ms?: number;
    }
  | { type: "claims"; claims: Claim[] }
  | { type: "claim_result"; claimId: string; result: ClaimResult }
  | {
      type: "done";
      overall: OverallResult;
      costUsd: number;
      latencyMs: number;
    };

export interface RunCheckDeps {
  llm: LLMProvider;
  searchProviders: SearchProvider[];
  store?: ReplayStore;
  checkId?: string;
  perCheckBudgetUsd?: number;
  claimConcurrency?: number;
  sourceConcurrency?: number;
  maxSources?: number;
  fetchPage?: (url: string) => Promise<FetchedPage>;
  roleModels?: Partial<RoleModelMap>;
  signal?: AbortSignal;
  now?: () => Date;
  onEvent?: (event: PipelineEvent) => void;
}

export interface RunCheckResult {
  claims: ClaimResult[];
  overall: OverallResult;
  trace: CheckTrace;
  costUsd: number;
  latencyMs: number;
}

interface ClaimContext {
  llm: LLMProvider;
  searchProviders: SearchProvider[];
  store?: ReplayStore;
  roleModels?: Partial<RoleModelMap>;
  signal?: AbortSignal;
  now: () => Date;
  trace: CheckTrace;
  budgetUsd: number;
  maxSources?: number;
  fetchPage?: (url: string) => Promise<FetchedPage>;
  sourceConcurrency: number;
  emit: (event: PipelineEvent) => void;
}

function defaultPerCheckBudget(): number {
  const raw = process.env["PER_CHECK_BUDGET_USD"];
  const parsed = raw === undefined ? Number.NaN : Number.parseFloat(raw);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0.25;
}

function recordStep(
  trace: CheckTrace,
  step: StepTrace,
  budgetUsd: number,
): void {
  addStepTrace(trace, step);
  logEvent(step.error ? "warn" : "info", "pipeline.step", {
    checkId: trace.checkId,
    step: step.step,
    durationMs: step.durationMs,
    provider: step.provider,
    model: step.model,
    tokensIn: step.tokensIn,
    tokensOut: step.tokensOut,
    costUsd: step.costUsd,
    retries: step.retries,
    error: step.error,
  });
  if (trace.totalCostUsd > budgetUsd) {
    throw new PipelineError({
      step: "budget",
      code: "BUDGET_EXHAUSTED",
      message: `Per-check cost cap of $${budgetUsd.toFixed(4)} exceeded (spent $${trace.totalCostUsd.toFixed(4)})`,
      retryable: false,
    });
  }
}

function addErrorTrace(
  trace: CheckTrace,
  err: unknown,
  budgetUsd: number,
): void {
  if (err instanceof StepExecutionError) {
    recordStep(trace, err.stepTrace, budgetUsd);
  }
}

function unwrapStepError(err: unknown): unknown {
  return err instanceof StepExecutionError ? err.cause : err;
}

function buildEvidence(
  claim: Claim,
  classifications: Array<{
    source: Source;
    classification: {
      stance: EvidenceItem["stance"];
      directness: EvidenceItem["directness"];
      quote: string;
      rationale: string;
    };
  }>,
): EvidenceItem[] {
  return classifications.map(({ source, classification }, index) => ({
    id: `e${index + 1}`,
    claimId: claim.id,
    sourceUrl: source.url,
    domain: source.domain,
    tier: source.tier,
    stance: classification.stance,
    directness: classification.directness,
    quote: classification.quote,
    rationale: classification.rationale,
    provider: source.provider,
    fullText: source.fullText,
    retrievedAt: source.retrievedAt,
  }));
}

async function runClaim(
  claim: Claim,
  ctx: ClaimContext,
): Promise<ClaimResult> {
  if (!claim.checkable) {
    const result: ClaimResult = {
      claim,
      evidence: [],
      score: null,
      label: "INSUFFICIENT",
      confidence: "low",
      explanation: null,
      citationRejected: 0,
    };
    ctx.emit({ type: "claim_result", claimId: claim.id, result });
    return result;
  }

  ctx.emit({ type: "step", step: "generate_queries", status: "start" });
  let queries: string[];
  try {
    const generated = await generateQueries(claim, {
      llm: ctx.llm,
      roleModels: ctx.roleModels,
      signal: ctx.signal,
    });
    recordStep(ctx.trace, generated.trace, ctx.budgetUsd);
    queries = generated.data;
    ctx.emit({
      type: "step",
      step: "generate_queries",
      status: "done",
      ms: generated.trace.durationMs,
    });
  } catch (err) {
    addErrorTrace(ctx.trace, err, ctx.budgetUsd);
    throw unwrapStepError(err);
  }

  ctx.emit({ type: "step", step: "search", status: "start" });
  const retrieveStartedAt = new Date().toISOString();
  let sources: Source[];
  try {
    const retrieved = await retrieveSources({
      claim,
      queries,
      searchProviders: ctx.searchProviders,
      store: ctx.store,
      fetchPage: ctx.fetchPage,
      maxSources: ctx.maxSources,
      signal: ctx.signal,
      now: ctx.now,
    });
    for (const stepTrace of retrieved.traces) {
      recordStep(ctx.trace, stepTrace, ctx.budgetUsd);
    }
    sources = retrieved.sources;
    ctx.emit({ type: "step", step: "search", status: "done" });
  } catch (err) {
    recordStep(
      ctx.trace,
      createFailedStepTrace(
        "search",
        retrieveStartedAt,
        err instanceof Error ? err.message : String(err),
      ),
      ctx.budgetUsd,
    );
    throw err;
  }

  ctx.emit({ type: "step", step: "classify_evidence", status: "start" });
  const classifyStartedAt = new Date().toISOString();
  let evidence: EvidenceItem[];
  try {
    const classifications = await mapWithConcurrency(
      sources,
      ctx.sourceConcurrency,
      async (source) => {
        const classified = await classifyEvidence(claim, source, {
          llm: ctx.llm,
          roleModels: ctx.roleModels,
          signal: ctx.signal,
        });
        recordStep(ctx.trace, classified.trace, ctx.budgetUsd);
        return { source, classification: classified.data };
      },
    );
    evidence = buildEvidence(claim, classifications);
    ctx.emit({ type: "step", step: "classify_evidence", status: "done" });
  } catch (err) {
    recordStep(
      ctx.trace,
      createFailedStepTrace(
        "classify_evidence",
        classifyStartedAt,
        err instanceof Error ? err.message : String(err),
      ),
      ctx.budgetUsd,
    );
    throw unwrapStepError(err);
  }

  const verifyStartedAt = new Date().toISOString();
  const verifyStart = performance.now();
  const sourceTextByUrl = new Map(
    sources.map((source) => [
      source.url,
      source.passages.map((passage) => passage.text).join("\n\n"),
    ]),
  );
  const verification = verifyCitations(evidence, sourceTextByUrl);
  const retained = verification.kept.map((item, index) => ({
    ...item,
    id: `e${index + 1}`,
  }));

  recordStep(
    ctx.trace,
    {
      step: "verify_citations",
      startedAt: verifyStartedAt,
      endedAt: new Date().toISOString(),
      durationMs: Math.round(performance.now() - verifyStart),
      meta: {
        total: evidence.length,
        kept: retained.length,
        rejected: verification.rejected,
      },
    },
    ctx.budgetUsd,
  );

  const scoreStartedAt = new Date().toISOString();
  const scoreStart = performance.now();
  const scoreResult = scoreClaim(retained);
  recordStep(
    ctx.trace,
    {
      step: "score",
      startedAt: scoreStartedAt,
      endedAt: new Date().toISOString(),
      durationMs: Math.round(performance.now() - scoreStart),
      meta: {
        score: scoreResult.score,
        label: scoreResult.label,
        confidence: scoreResult.confidence,
        totalWeight: scoreResult.totalWeight,
        independentDomains: scoreResult.independentDomains,
        agreement: scoreResult.agreement,
      },
    },
    ctx.budgetUsd,
  );

  let explanation: string | null = null;
  if (retained.length > 0) {
    ctx.emit({ type: "step", step: "explanation", status: "start" });
    try {
      const generated = await generateExplanation(
        claim,
        scoreResult,
        retained,
        {
          llm: ctx.llm,
          roleModels: ctx.roleModels,
          signal: ctx.signal,
        },
      );
      recordStep(ctx.trace, generated.trace, ctx.budgetUsd);
      explanation = generated.data;
      ctx.emit({
        type: "step",
        step: "explanation",
        status: "done",
        ms: generated.trace.durationMs,
      });
    } catch (err) {
      addErrorTrace(ctx.trace, err, ctx.budgetUsd);
      throw unwrapStepError(err);
    }
  }

  const result: ClaimResult = {
    claim,
    evidence: retained,
    score: scoreResult.score,
    label: scoreResult.label,
    confidence: scoreResult.confidence,
    explanation,
    citationRejected: verification.rejected,
  };

  ctx.emit({ type: "claim_result", claimId: claim.id, result });
  return result;
}

export async function runCheck(
  input: NormalizedInput,
  deps: RunCheckDeps,
): Promise<RunCheckResult> {
  const started = performance.now();
  const trace = createCheckTrace(deps.checkId ?? randomUUID());
  const budgetUsd = deps.perCheckBudgetUsd ?? defaultPerCheckBudget();
  const now = deps.now ?? (() => new Date());
  const emit = deps.onEvent ?? (() => undefined);

  const store = deps.store;
  const llm = store ? wrapLLMProvider(deps.llm, store) : deps.llm;
  const searchProviders = store
    ? deps.searchProviders.map((provider) =>
        wrapSearchProvider(provider, store),
      )
    : deps.searchProviders;

  emit({ type: "step", step: "extract_claims", status: "start" });
  let claims: Claim[];
  try {
    const extracted = await extractClaims(input, {
      llm,
      roleModels: deps.roleModels,
      signal: deps.signal,
      today: now(),
    });
    recordStep(trace, extracted.trace, budgetUsd);
    claims = extracted.data;
    emit({
      type: "step",
      step: "extract_claims",
      status: "done",
      ms: extracted.trace.durationMs,
    });
  } catch (err) {
    addErrorTrace(trace, err, budgetUsd);
    throw unwrapStepError(err);
  }

  emit({ type: "claims", claims });

  const ctx: ClaimContext = {
    llm,
    searchProviders,
    store: deps.store,
    roleModels: deps.roleModels,
    signal: deps.signal,
    now,
    trace,
    budgetUsd,
    maxSources: deps.maxSources,
    fetchPage: deps.fetchPage,
    sourceConcurrency: deps.sourceConcurrency ?? 2,
    emit,
  };

  const results = await mapWithConcurrency(
    claims,
    deps.claimConcurrency ?? 2,
    (claim) => runClaim(claim, ctx),
  );

  const overall = aggregateOverall(results);
  const latencyMs = Math.round(performance.now() - started);

  logEvent("info", "pipeline.done", {
    checkId: trace.checkId,
    claimsCount: results.length,
    overallLabel: overall.label,
    overallScore: overall.score,
    latencyMs,
    costUsd: Number(trace.totalCostUsd.toFixed(6)),
    totalTokensIn: trace.totalTokensIn,
    totalTokensOut: trace.totalTokensOut,
  });

  emit({
    type: "done",
    overall,
    costUsd: trace.totalCostUsd,
    latencyMs,
  });

  return {
    claims: results,
    overall,
    trace,
    costUsd: trace.totalCostUsd,
    latencyMs,
  };
}

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/db/client";
import {
  completeCheck,
  createRunningCheck,
  markCheckFailed,
} from "@/db/repository";
import { env } from "@/lib/env";
import { getLLMProvider } from "@/lib/llm";
import { runCheck, type PipelineEvent } from "@/lib/pipeline/run";
import { ingestInput } from "@/lib/pipeline/ingest";
import type { NormalizedInput } from "@/lib/pipeline/types";
import { getReplayStore } from "@/lib/replay";
import {
  findCuratedClaim,
  loadCuratedClaims,
} from "@/lib/replay/curated";
import { createSearchProviders } from "@/lib/search";
import {
  createPostgresBudgetStore,
  reconcileDailySpend,
  reserveDailyBudget,
  utcDayKey,
} from "@/lib/security/budget";
import { getCheckGate } from "@/lib/security/concurrency";
import {
  isJsonContentType,
  isSameOriginRequest,
  readJsonBodyWithLimit,
} from "@/lib/security/http-request";
import { logEvent } from "@/lib/observability/logger";
import { getMetricsRegistry } from "@/lib/observability/metrics";
import type { CheckTrace } from "@/lib/trace";
import { parseCheckRequest, type LlmProviderName } from "@/lib/api/check-request";
import {
  formatSseEvent,
  mapPipelineEventToSse,
  toErrorPayload,
} from "@/lib/api/sse";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SSE_HEADERS = {
  "Content-Type": "text/event-stream; charset=utf-8",
  "Cache-Control": "no-cache, no-transform",
  Connection: "keep-alive",
  "X-Accel-Buffering": "no",
};

function errorResponse(
  code: string,
  message: string,
  retryable: boolean,
  status: number,
): NextResponse {
  getMetricsRegistry().recordRejected(code);
  logEvent("warn", "check.rejected", { code, status, retryable });
  return NextResponse.json({ code, message, retryable }, { status });
}

export async function POST(request: NextRequest): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return errorResponse(
      "FORBIDDEN",
      "Cross-origin requests are not allowed",
      false,
      403,
    );
  }

  if (!isJsonContentType(request)) {
    return errorResponse(
      "INPUT_INVALID",
      "Content-Type must be application/json",
      false,
      415,
    );
  }

  const rawBody = await readJsonBodyWithLimit(request);
  if (!rawBody.ok) {
    return errorResponse(
      rawBody.code,
      rawBody.message,
      false,
      rawBody.status,
    );
  }

  const parsed = parseCheckRequest(rawBody.data);
  if (!parsed.ok) {
    return errorResponse("INPUT_INVALID", parsed.message, false, 400);
  }

  const replayStore = getReplayStore();
  if (env.REPLAY_MODE === "replay") {
    if ("url" in parsed.data) {
      return errorResponse(
        "INPUT_INVALID",
        "Replay mode only accepts claims from the curated list. Live web access is disabled.",
        false,
        400,
      );
    }
    const curated = await loadCuratedClaims(env.REPLAY_DIR);
    if (!findCuratedClaim(curated, parsed.data.text)) {
      return errorResponse(
        "INPUT_INVALID",
        "Replay mode only accepts claims from the curated list. Live web access is disabled.",
        false,
        400,
      );
    }
  }

  const gate = getCheckGate();
  const release = gate.tryAcquire();
  if (!release) {
    return errorResponse(
      "BUSY",
      "Too many checks are running. Try again in a moment.",
      true,
      429,
    );
  }

  let input: NormalizedInput;
  try {
    input = await ingestInput(parsed.data, { signal: request.signal });
  } catch (err) {
    release();
    const payload = toErrorPayload(err);
    const status = payload.code === "FETCH_BLOCKED" ? 422 : 400;
    return errorResponse(payload.code, payload.message, payload.retryable, status);
  }

  const budgetStore = createPostgresBudgetStore(db);
  const day = utcDayKey();
  const reserveTarget =
    env.REPLAY_MODE === "replay" ? 0 : env.PER_CHECK_BUDGET_USD;
  let reservedUsd = 0;
  try {
    reservedUsd = await reserveDailyBudget(
      budgetStore,
      env.DAILY_BUDGET_USD,
      reserveTarget,
      day,
    );
  } catch (err) {
    release();
    const payload = toErrorPayload(err);
    return errorResponse(payload.code, payload.message, payload.retryable, 402);
  }

  let budgetSettled = false;
  const settleBudgetOnce = async (actualCostUsd: number): Promise<void> => {
    if (budgetSettled) {
      return;
    }
    budgetSettled = true;
    try {
      await reconcileDailySpend(budgetStore, reservedUsd, actualCostUsd, day);
    } catch {
      // Best effort: reconciliation failure must not mask the primary response.
    }
  };

  let created: { id: string; slug: string };
  try {
    created = await createRunningCheck(db, {
      inputType: input.type,
      inputText: input.text,
      sourceUrl: input.sourceUrl ?? null,
    });
  } catch {
    await settleBudgetOnce(0);
    release();
    return errorResponse(
      "INTERNAL",
      "Failed to store the check. Is the database running?",
      true,
      500,
    );
  }

  let released = false;
  const releaseOnce = (): void => {
    if (!released) {
      released = true;
      release();
    }
  };

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const encoder = new TextEncoder();
      let trace: CheckTrace | undefined;
      let costUsd: number | undefined;
      let latencyMs: number | undefined;

      const send = (event: string, data: unknown): void => {
        try {
          controller.enqueue(encoder.encode(formatSseEvent(event, data)));
        } catch {
          // The client disconnected; the pipeline continues to completion so
          // the result is still persisted.
        }
      };

      try {
        const DIRECT_PROVIDER_DEFAULT_MODELS: Partial<
          Record<LlmProviderName, string>
        > = {
          anthropic: "claude-3-5-haiku-latest",
          openai: "gpt-5.4-mini",
          groq: "openai/gpt-oss-20b",
        };
        const isReplay = replayStore.mode === "replay";
        const llmOverride = isReplay ? undefined : parsed.data.llmProvider;
        const modelOverride = isReplay ? undefined : parsed.data.llmModel;
        const effectiveModel =
          modelOverride ??
          (llmOverride ? DIRECT_PROVIDER_DEFAULT_MODELS[llmOverride] : undefined);
        const roleModels = effectiveModel
          ? {
              fast: [effectiveModel],
              strong: [effectiveModel],
              vision: [effectiveModel],
            }
          : undefined;

        logEvent("info", "check.start", {
          checkId: created.id,
          inputType: input.type,
          inputLength: input.text.length,
          replayMode: replayStore.mode,
        });

        const result = await runCheck(input, {
          llm: getLLMProvider(llmOverride),
          searchProviders: createSearchProviders(),
          store: replayStore.mode === "off" ? undefined : replayStore,
          checkId: created.id,
          perCheckBudgetUsd: env.PER_CHECK_BUDGET_USD,
          roleModels,
          signal: request.signal,
          onEvent: (event: PipelineEvent) => {
            const mapped = mapPipelineEventToSse(event);
            if (mapped) {
              send(mapped.event, mapped.data);
            }
          },
        });

        trace = result.trace;
        costUsd = result.costUsd;
        latencyMs = result.latencyMs;

        const citationsRejected = result.claims.reduce(
          (sum, claim) => sum + claim.citationRejected,
          0,
        );
        getMetricsRegistry().recordCheckSuccess({
          latencyMs,
          costUsd,
          trace,
          citationsRejected,
        });

        await completeCheck(db, {
          checkId: created.id,
          result,
        });

        await settleBudgetOnce(result.costUsd);

        logEvent("info", "check.done", {
          checkId: created.id,
          slug: created.slug,
          overallLabel: result.overall.label,
          latencyMs,
          costUsd,
          citationsRejected,
        });

        send("done", {
          slug: created.slug,
          overall: result.overall,
        });
      } catch (err) {
        const payload = toErrorPayload(err);
        getMetricsRegistry().recordCheckFailure({
          code: payload.code,
          latencyMs,
          trace,
        });
        logEvent("error", "check.failed", {
          checkId: created.id,
          code: payload.code,
          message: payload.message,
          retryable: payload.retryable,
        });
        try {
          await markCheckFailed(db, created.id, { trace, costUsd, latencyMs });
        } catch {
          // Best effort: the client still receives the error event.
        }
        send("error", payload);
      } finally {
        await settleBudgetOnce(costUsd ?? 0);
        releaseOnce();
        try {
          controller.close();
        } catch {
          // Already closed.
        }
      }
    },
    cancel() {
      void settleBudgetOnce(0);
      releaseOnce();
    },
  });

  return new Response(stream, { headers: SSE_HEADERS });
}

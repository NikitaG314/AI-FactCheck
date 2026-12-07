import { NextResponse, type NextRequest } from "next/server";
import { env } from "@/lib/env";
import {
  getMetricsRegistry,
  toPrometheusText,
} from "@/lib/observability/metrics";
import {
  createPostgresBudgetStore,
  utcDayKey,
} from "@/lib/security/budget";
import { getCheckGate } from "@/lib/security/concurrency";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest): Promise<Response> {
  const snapshot = getMetricsRegistry().snapshot(getCheckGate().activeCount);
  const format = request.nextUrl.searchParams.get("format");
  const accept = request.headers.get("accept") ?? "";

  if (format === "prometheus" || accept.includes("text/plain")) {
    return new Response(toPrometheusText(snapshot), {
      status: 200,
      headers: {
        "Content-Type": "text/plain; version=0.0.4; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  let dailyBudget: { day: string; spentUsd: number | null; limitUsd: number } = {
    day: utcDayKey(),
    spentUsd: null,
    limitUsd: env.DAILY_BUDGET_USD,
  };

  try {
    const { db } = await import("@/db/client");
    const spentUsd = await createPostgresBudgetStore(db).getSpentUsd(
      dailyBudget.day,
    );
    dailyBudget = { ...dailyBudget, spentUsd };
  } catch {
    // Database may be unavailable; still return in-memory metrics snapshot.
  }

  return NextResponse.json(
    {
      ...snapshot,
      dailyBudget,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

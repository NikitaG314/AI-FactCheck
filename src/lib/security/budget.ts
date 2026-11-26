/**
 * Daily budget ledger.
 *
 * The spend is stored in Postgres (`budget_ledger`) keyed by UTC day. The
 * guard functions are pure enough to test with a fake store; the Postgres
 * adapter is a thin wrapper around Drizzle.
 */

import { eq, sql } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { PipelineError } from "@/lib/errors";
import { budgetLedger } from "@/db/schema";
import type * as schema from "@/db/schema";

export type AppDatabase = PostgresJsDatabase<typeof schema>;

export interface BudgetStore {
  getSpentUsd(day: string): Promise<number>;
  addSpentUsd(day: string, amountUsd: number): Promise<void>;
}

export function utcDayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function assertWithinDailyBudget(
  spentUsd: number,
  dailyBudgetUsd: number,
): void {
  if (spentUsd >= dailyBudgetUsd) {
    throw new PipelineError({
      step: "budget",
      code: "BUDGET_EXHAUSTED",
      message: `Daily budget of $${dailyBudgetUsd.toFixed(2)} is exhausted (spent $${spentUsd.toFixed(2)})`,
      retryable: false,
    });
  }
}

export async function assertDailyBudget(
  store: BudgetStore,
  dailyBudgetUsd: number,
  day: string = utcDayKey(),
): Promise<number> {
  const spent = await store.getSpentUsd(day);
  assertWithinDailyBudget(spent, dailyBudgetUsd);
  return spent;
}

export async function recordDailySpend(
  store: BudgetStore,
  amountUsd: number,
  day: string = utcDayKey(),
): Promise<void> {
  if (amountUsd > 0) {
    await store.addSpentUsd(day, amountUsd);
  }
}

export function createPostgresBudgetStore(db: AppDatabase): BudgetStore {
  return {
    async getSpentUsd(day: string): Promise<number> {
      const rows = await db
        .select({ spent: budgetLedger.spentUsd })
        .from(budgetLedger)
        .where(eq(budgetLedger.day, day))
        .limit(1);

      const value = rows[0]?.spent;
      return value === undefined ? 0 : Number.parseFloat(value);
    },

    async addSpentUsd(day: string, amountUsd: number): Promise<void> {
      const amount = amountUsd.toFixed(6);
      await db
        .insert(budgetLedger)
        .values({ day, spentUsd: amount })
        .onConflictDoUpdate({
          target: budgetLedger.day,
          set: { spentUsd: sql`${budgetLedger.spentUsd} + ${amount}` },
        });
    },
  };
}

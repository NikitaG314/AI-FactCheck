/**
 * Daily budget ledger.
 *
 * The spend is stored in Postgres (`budget_ledger`) keyed by UTC day. The
 * guard functions are pure enough to test with a fake store; the Postgres
 * adapter is a thin wrapper around Drizzle.
 */

import { and, eq, sql } from "drizzle-orm";
import { PipelineError } from "@/lib/errors";
import { budgetLedger } from "@/db/schema";
import type { AppDatabase } from "@/db/types";

export interface BudgetStore {
  getSpentUsd(day: string): Promise<number>;
  addSpentUsd(day: string, amountUsd: number): Promise<void>;
  reserveUsd?(
    day: string,
    reserveAmountUsd: number,
    dailyLimitUsd: number,
  ): Promise<{ reserved: boolean; spentUsd: number }>;
  adjustSpentUsd?(day: string, deltaUsd: number): Promise<void>;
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

/**
 * Atomically reserves up to `reserveAmountUsd` against `dailyBudgetUsd` before
 * running a check, preventing concurrent requests from exceeding the daily cap.
 */
export async function reserveDailyBudget(
  store: BudgetStore,
  dailyBudgetUsd: number,
  reserveAmountUsd: number,
  day: string = utcDayKey(),
): Promise<number> {
  if (dailyBudgetUsd <= 0) {
    assertWithinDailyBudget(0, dailyBudgetUsd);
  }
  const effectiveReserve = Math.min(
    Math.max(0, reserveAmountUsd),
    dailyBudgetUsd,
  );

  if (store.reserveUsd) {
    const result = await store.reserveUsd(day, effectiveReserve, dailyBudgetUsd);
    if (!result.reserved) {
      throw new PipelineError({
        step: "budget",
        code: "BUDGET_EXHAUSTED",
        message: `Daily budget of $${dailyBudgetUsd.toFixed(2)} is exhausted (spent $${result.spentUsd.toFixed(2)})`,
        retryable: false,
      });
    }
    return effectiveReserve;
  }

  await assertDailyBudget(store, dailyBudgetUsd, day);
  if (effectiveReserve > 0) {
    await store.addSpentUsd(day, effectiveReserve);
  }
  return effectiveReserve;
}

/**
 * Reconciles a pre-check reservation with the actual incurred cost.
 */
export async function reconcileDailySpend(
  store: BudgetStore,
  reservedUsd: number,
  actualUsd: number,
  day: string = utcDayKey(),
): Promise<void> {
  const safeActual = Number.isFinite(actualUsd) && actualUsd > 0 ? actualUsd : 0;
  const delta = safeActual - Math.max(0, reservedUsd);
  if (Math.abs(delta) < 1e-9) {
    return;
  }
  if (store.adjustSpentUsd) {
    await store.adjustSpentUsd(day, delta);
    return;
  }
  if (delta > 0) {
    await store.addSpentUsd(day, delta);
  }
}

export function createPostgresBudgetStore(db: AppDatabase): BudgetStore {
  async function getSpentUsd(day: string): Promise<number> {
    const rows = await db
      .select({ spent: budgetLedger.spentUsd })
      .from(budgetLedger)
      .where(eq(budgetLedger.day, day))
      .limit(1);

    const value = rows[0]?.spent;
    return value === undefined ? 0 : Number.parseFloat(value);
  }

  return {
    getSpentUsd,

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

    async reserveUsd(
      day: string,
      reserveAmountUsd: number,
      dailyLimitUsd: number,
    ): Promise<{ reserved: boolean; spentUsd: number }> {
      await db
        .insert(budgetLedger)
        .values({ day, spentUsd: "0" })
        .onConflictDoNothing({ target: budgetLedger.day });

      const amount = reserveAmountUsd.toFixed(6);
      const limit = dailyLimitUsd.toFixed(6);
      const updated = await db
        .update(budgetLedger)
        .set({ spentUsd: sql`${budgetLedger.spentUsd} + ${amount}` })
        .where(
          and(
            eq(budgetLedger.day, day),
            sql`${budgetLedger.spentUsd} + ${amount} <= ${limit}`,
          ),
        )
        .returning({ spent: budgetLedger.spentUsd });

      const row = updated[0];
      if (!row) {
        return { reserved: false, spentUsd: await getSpentUsd(day) };
      }
      return { reserved: true, spentUsd: Number.parseFloat(row.spent) };
    },

    async adjustSpentUsd(day: string, deltaUsd: number): Promise<void> {
      const delta = deltaUsd.toFixed(6);
      await db
        .update(budgetLedger)
        .set({ spentUsd: sql`GREATEST(0, ${budgetLedger.spentUsd} + ${delta})` })
        .where(eq(budgetLedger.day, day));
    },
  };
}

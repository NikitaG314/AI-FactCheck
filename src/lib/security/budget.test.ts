import { describe, expect, it } from "vitest";
import { PipelineError } from "@/lib/errors";
import {
  assertDailyBudget,
  assertWithinDailyBudget,
  reconcileDailySpend,
  recordDailySpend,
  reserveDailyBudget,
  utcDayKey,
  type BudgetStore,
} from "./budget";

function memoryStore(initial: Record<string, number> = {}): BudgetStore & {
  spent: Record<string, number>;
} {
  const spent = { ...initial };
  return {
    spent,
    async getSpentUsd(day: string): Promise<number> {
      return spent[day] ?? 0;
    },
    async addSpentUsd(day: string, amountUsd: number): Promise<void> {
      spent[day] = (spent[day] ?? 0) + amountUsd;
    },
    async reserveUsd(
      day: string,
      reserveAmountUsd: number,
      dailyLimitUsd: number,
    ): Promise<{ reserved: boolean; spentUsd: number }> {
      const current = spent[day] ?? 0;
      if (current + reserveAmountUsd > dailyLimitUsd) {
        return { reserved: false, spentUsd: current };
      }
      spent[day] = current + reserveAmountUsd;
      return { reserved: true, spentUsd: spent[day] };
    },
    async adjustSpentUsd(day: string, deltaUsd: number): Promise<void> {
      spent[day] = Math.max(0, (spent[day] ?? 0) + deltaUsd);
    },
  };
}

describe("utcDayKey", () => {
  it("formats the UTC calendar day", () => {
    expect(utcDayKey(new Date("2026-03-09T23:59:59.000Z"))).toBe("2026-03-09");
    expect(utcDayKey(new Date("2026-03-10T00:00:00.000Z"))).toBe("2026-03-10");
  });
});

describe("assertWithinDailyBudget", () => {
  it("allows spend below the limit", () => {
    expect(() => assertWithinDailyBudget(1.99, 2)).not.toThrow();
  });

  it("throws BUDGET_EXHAUSTED at or above the limit", () => {
    try {
      assertWithinDailyBudget(2, 2);
      throw new Error("expected a PipelineError");
    } catch (err) {
      expect(err).toBeInstanceOf(PipelineError);
      const pipelineError = err as PipelineError;
      expect(pipelineError.code).toBe("BUDGET_EXHAUSTED");
      expect(pipelineError.retryable).toBe(false);
    }
  });
});

describe("assertDailyBudget", () => {
  it("reads the requested UTC day and returns the spent amount", async () => {
    const store = memoryStore({ "2026-03-09": 0.5 });
    await expect(assertDailyBudget(store, 2, "2026-03-09")).resolves.toBe(0.5);
  });

  it("rejects when the stored spend is at the limit", async () => {
    const store = memoryStore({ "2026-03-09": 2 });
    await expect(assertDailyBudget(store, 2, "2026-03-09")).rejects.toMatchObject({
      code: "BUDGET_EXHAUSTED",
    });
  });
});

describe("recordDailySpend", () => {
  it("adds positive spend to the ledger", async () => {
    const store = memoryStore();
    await recordDailySpend(store, 0.25, "2026-03-09");
    expect(store.spent["2026-03-09"]).toBe(0.25);
  });

  it("ignores zero and negative amounts", async () => {
    const store = memoryStore();
    await recordDailySpend(store, 0, "2026-03-09");
    await recordDailySpend(store, -1, "2026-03-09");
    expect(store.spent["2026-03-09"]).toBeUndefined();
  });
});

describe("reserveDailyBudget and reconcileDailySpend", () => {
  it("prevents concurrent reservations from exceeding the daily cap and settles actual cost", async () => {
    const store = memoryStore({ "2026-12-07": 0.3 });
    const [r1, r2, r3] = await Promise.allSettled([
      reserveDailyBudget(store, 0.75, 0.25, "2026-12-07"),
      reserveDailyBudget(store, 0.75, 0.25, "2026-12-07"),
      reserveDailyBudget(store, 0.75, 0.25, "2026-12-07"),
    ]);

    const fulfilled = [r1, r2, r3].filter((r) => r.status === "fulfilled");
    const rejected = [r1, r2, r3].filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(2);
    expect(store.spent["2026-12-07"]).toBeCloseTo(0.55);

    await reconcileDailySpend(store, 0.25, 0.01, "2026-12-07");
    expect(store.spent["2026-12-07"]).toBeCloseTo(0.31);
  });

  it("refunds full reservation on failure", async () => {
    const store = memoryStore();
    const reserved = await reserveDailyBudget(store, 1.0, 0.25, "2026-12-07");
    expect(reserved).toBe(0.25);
    await reconcileDailySpend(store, reserved, 0, "2026-12-07");
    expect(store.spent["2026-12-07"]).toBe(0);
  });
});

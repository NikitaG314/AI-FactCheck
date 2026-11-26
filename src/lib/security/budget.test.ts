import { describe, expect, it } from "vitest";
import { PipelineError } from "@/lib/errors";
import {
  assertDailyBudget,
  assertWithinDailyBudget,
  recordDailySpend,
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

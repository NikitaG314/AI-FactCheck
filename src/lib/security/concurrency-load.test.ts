import { describe, expect, it } from "vitest";
import {
  assertDailyBudget,
  recordDailySpend,
  type BudgetStore,
} from "./budget";
import { ConcurrencyGate } from "./concurrency";

describe("concurrency and budget under 10 simultaneous submissions", () => {
  it("allows at most 3 concurrent checks, rejects the other 7 as BUSY, and tracks budget consistently", async () => {
    const gate = new ConcurrencyGate(3);
    let spent = 0;
    const budgetStore: BudgetStore = {
      async getSpentUsd() {
        return spent;
      },
      async addSpentUsd(_day: string, amountUsd: number) {
        spent += amountUsd;
      },
    };

    const submissions = Array.from({ length: 10 }, async (_, idx) => {
      const release = gate.tryAcquire();
      if (!release) {
        return { status: "BUSY" as const, idx };
      }

      const start = performance.now();
      try {
        await assertDailyBudget(budgetStore, 2.0, "2026-11-28");
        await new Promise((r) => setTimeout(r, 25));
        await recordDailySpend(budgetStore, 0.003, "2026-11-28");
        return {
          status: "DONE" as const,
          idx,
          latencyMs: Math.round(performance.now() - start),
        };
      } finally {
        release();
      }
    });

    const results = await Promise.all(submissions);
    const done = results.filter((r) => r.status === "DONE");
    const busy = results.filter((r) => r.status === "BUSY");

    expect(done).toHaveLength(3);
    expect(busy).toHaveLength(7);
    expect(spent).toBeCloseTo(0.009, 6);
    expect(gate.activeCount).toBe(0);
    for (const item of done) {
      expect(item.latencyMs).toBeGreaterThanOrEqual(20);
    }
  });
});

import { describe, it, expect } from "vitest";
import { estimateCostUsd, getKnownModelPricing } from "./pricing";

describe("pricing", () => {
  it("estimates cost for known models", () => {
    // google/gemini-2.5-flash-lite: $0.10 / 1M in, $0.40 / 1M out
    const cost = estimateCostUsd("google/gemini-2.5-flash-lite", 1_000_000, 500_000);
    expect(cost).toBeCloseTo(0.3, 6);
  });

  it("returns 0 for :free models and the free router", () => {
    expect(
      estimateCostUsd("meta-llama/llama-3.3-70b-instruct:free", 10_000, 5_000),
    ).toBe(0);
    expect(estimateCostUsd("openrouter/free", 10_000, 5_000)).toBe(0);
  });

  it("uses fallback pricing for unknown models", () => {
    const cost = estimateCostUsd("some/unknown-model", 1_000_000, 1_000_000);
    // default fallback: $0.50 in + $1.50 out = $2.00
    expect(cost).toBeCloseTo(2.0, 6);
  });

  it("returns undefined from getKnownModelPricing for unknown models", () => {
    expect(getKnownModelPricing("unknown/model")).toBeUndefined();
    expect(getKnownModelPricing("google/gemini-2.5-flash-lite")).toBeDefined();
  });
});

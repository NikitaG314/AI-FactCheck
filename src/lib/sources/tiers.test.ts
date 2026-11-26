import { describe, expect, it } from "vitest";
import {
  applyLlmPromotion,
  resolveSourceTier,
  TIER_WEIGHTS,
} from "./tiers";

describe("resolveSourceTier", () => {
  it("resolves known domains and their subdomains", () => {
    expect(resolveSourceTier("https://www.who.int/news")).toBe(1);
    expect(resolveSourceTier("https://www.reuters.com/world")).toBe(2);
    expect(resolveSourceTier("https://en.wikipedia.org/wiki/Test")).toBe(3);
  });

  it("applies TLD rules", () => {
    expect(resolveSourceTier("https://www.sec.gov/filing")).toBe(1);
    expect(resolveSourceTier("https://example.gov/page")).toBe(1);
    expect(resolveSourceTier("https://www.gov.uk/page")).toBe(1);
    expect(resolveSourceTier("https://mit.edu/paper")).toBe(1);
    expect(resolveSourceTier("https://www.example.gob.es/page")).toBe(1);
  });

  it("returns T4 for unknown domains", () => {
    expect(resolveSourceTier("https://unknown-blog.example/post")).toBe(4);
    expect(resolveSourceTier("not a domain")).toBe(4);
  });

  it("does not match TLD rules on partial labels", () => {
    expect(resolveSourceTier("https://notgov.com/page")).toBe(4);
  });

  it("exposes weights that match the architecture", () => {
    expect(TIER_WEIGHTS).toEqual({ 1: 1.0, 2: 0.7, 3: 0.4, 4: 0.15 });
  });
});

describe("applyLlmPromotion", () => {
  it("promotes an unknown domain to T3 at most", () => {
    expect(applyLlmPromotion(4, 1)).toBe(3);
    expect(applyLlmPromotion(4, 2)).toBe(3);
    expect(applyLlmPromotion(4, 3)).toBe(3);
    expect(applyLlmPromotion(4, 4)).toBe(4);
  });

  it("never changes a tier assigned by the static map or TLD rules", () => {
    expect(applyLlmPromotion(1, 4)).toBe(1);
    expect(applyLlmPromotion(2, 3)).toBe(2);
    expect(applyLlmPromotion(3, 1)).toBe(3);
  });
});

import { describe, expect, it } from "vitest";
import type { SourceTier } from "@/lib/sources/tiers";
import type { Directness, Stance } from "./types";
import { labelForScore, scoreClaim, type ScorableEvidence } from "./score";

const QUOTE_WORDS = [
  "alpha",
  "bravo",
  "charlie",
  "delta",
  "echo",
  "foxtrot",
  "golf",
  "hotel",
  "india",
  "juliet",
  "kilo",
  "lima",
];

function quoteFor(id: string): string {
  const index = Number.parseInt(id.replace(/\D/g, ""), 10) || 0;
  const word = QUOTE_WORDS[index % QUOTE_WORDS.length] ?? "zulu";
  return `The ${word} evidence statement is unique to this source.`;
}

function evidence(
  id: string,
  domain: string,
  stance: Stance,
  overrides: Partial<ScorableEvidence> = {},
): ScorableEvidence {
  return {
    id,
    domain,
    tier: 1,
    stance,
    directness: "direct",
    quote: quoteFor(id),
    ...overrides,
  };
}

function tiered(
  id: string,
  domain: string,
  stance: Stance,
  tier: SourceTier,
  directness: Directness = "direct",
  quote = quoteFor(id),
): ScorableEvidence {
  return { id, domain, tier, stance, directness, quote };
}

describe("scoreClaim sufficiency", () => {
  it("returns INSUFFICIENT with no evidence", () => {
    const result = scoreClaim([]);
    expect(result.score).toBeNull();
    expect(result.label).toBe("INSUFFICIENT");
    expect(result.confidence).toBe("low");
    expect(result.independentDomains).toBe(0);
    expect(result.totalWeight).toBe(0);
  });

  it("returns INSUFFICIENT with a single source", () => {
    const result = scoreClaim([evidence("e1", "example.com", "supports")]);
    expect(result.score).toBeNull();
    expect(result.label).toBe("INSUFFICIENT");
  });

  it("returns INSUFFICIENT when total weight is below 1.0 without strong consensus", () => {
    const result = scoreClaim([
      tiered("e1", "a.example", "supports", 4),
      tiered("e2", "b.example", "supports", 4),
    ]);
    expect(result.totalWeight).toBeCloseTo(0.3, 8);
    expect(result.score).toBeNull();
    expect(result.label).toBe("INSUFFICIENT");
  });

  it("scores with low confidence when D >= 3, agree >= 0.8, and W >= 0.7", () => {
    const result = scoreClaim([
      tiered("e1", "britannica.com", "refutes", 3),
      tiered("e2", "a.example", "refutes", 4),
      tiered("e3", "b.example", "refutes", 4),
      tiered("e4", "c.example", "refutes", 4),
    ]);
    expect(result.totalWeight).toBeCloseTo(0.85, 8);
    expect(result.score).toBe(0);
    expect(result.label).toBe("REFUTED");
    expect(result.confidence).toBe("low");
  });

  it("remains INSUFFICIENT when W < 1.0 and consensus is mixed", () => {
    const result = scoreClaim([
      tiered("e1", "a.example", "supports", 3),
      tiered("e2", "b.example", "refutes", 3),
      tiered("e3", "c.example", "supports", 4),
    ]);
    expect(result.totalWeight).toBeCloseTo(0.95, 8);
    expect(result.agreement).toBeLessThan(0.8);
    expect(result.score).toBeNull();
    expect(result.label).toBe("INSUFFICIENT");
  });

  it("scores with many low-tier independent sources", () => {
    const evidenceItems = Array.from({ length: 7 }, (_, index) =>
      tiered(`e${index + 1}`, `source${index + 1}.example`, "supports", 4),
    );
    const result = scoreClaim(evidenceItems);

    expect(result.totalWeight).toBeCloseTo(1.05, 8);
    expect(result.score).toBe(100);
    expect(result.label).toBe("SUPPORTED");
    expect(result.confidence).toBe("low");
  });
});

describe("scoreClaim stance and weights", () => {
  it("scores two independent supporting sources", () => {
    const result = scoreClaim([
      evidence("e1", "a.example", "supports"),
      evidence("e2", "b.example", "supports"),
    ]);

    expect(result.totalWeight).toBe(2);
    expect(result.net).toBe(1);
    expect(result.score).toBe(100);
    expect(result.label).toBe("SUPPORTED");
    expect(result.confidence).toBe("medium");
  });

  it("scores two independent refuting sources", () => {
    const result = scoreClaim([
      evidence("e1", "a.example", "refutes"),
      evidence("e2", "b.example", "refutes"),
    ]);

    expect(result.net).toBe(-1);
    expect(result.score).toBe(0);
    expect(result.label).toBe("REFUTED");
  });

  it("returns MIXED with low confidence for conflicting high-tier evidence", () => {
    const result = scoreClaim([
      evidence("e1", "a.example", "supports"),
      evidence("e2", "b.example", "refutes"),
    ]);

    expect(result.score).toBe(50);
    expect(result.label).toBe("MIXED");
    expect(result.agreement).toBe(0.5);
    expect(result.confidence).toBe("low");
  });

  it("applies directness weights", () => {
    const result = scoreClaim([
      tiered("e1", "a.example", "supports", 1, "indirect"),
      tiered("e2", "b.example", "supports", 1, "indirect"),
    ]);

    expect(result.totalWeight).toBe(1);
    expect(result.score).toBe(100);
    expect(result.confidence).toBe("low");
  });

  it("reaches high confidence with three top-tier direct sources", () => {
    const result = scoreClaim([
      evidence("e1", "a.example", "supports"),
      evidence("e2", "b.example", "supports"),
      evidence("e3", "c.example", "supports"),
    ]);

    expect(result.totalWeight).toBe(3);
    expect(result.independentDomains).toBe(3);
    expect(result.agreement).toBe(1);
    expect(result.confidence).toBe("high");
  });

  it("does not reach high confidence without a top-tier direct item", () => {
    const result = scoreClaim([
      tiered("e1", "a.example", "supports", 3),
      tiered("e2", "b.example", "supports", 3),
      tiered("e3", "c.example", "supports", 3),
    ]);

    expect(result.totalWeight).toBeCloseTo(1.2, 8);
    expect(result.confidence).toBe("low");
  });
});

describe("scoreClaim independence", () => {
  it("keeps one item per registrable domain", () => {
    const result = scoreClaim([
      evidence("e1", "www.example.com", "supports"),
      evidence("e2", "news.example.com", "supports"),
    ]);

    expect(result.independentDomains).toBe(1);
    expect(result.score).toBeNull();
    expect(result.label).toBe("INSUFFICIENT");
  });

  it("keeps the highest-weight item per domain", () => {
    const result = scoreClaim([
      tiered("e1", "example.com", "supports", 4, "indirect"),
      tiered("e2", "example.com", "supports", 1, "direct"),
      tiered("e3", "other.example", "supports", 1, "direct"),
    ]);

    expect(result.independentDomains).toBe(2);
    expect(result.retained.map((item) => item.id).sort()).toEqual([
      "e2",
      "e3",
    ]);
    expect(result.totalWeight).toBe(2);
  });

  it("collapses syndicated duplicate quotes across domains", () => {
    const quote =
      "The central bank raised interest rates by 25 basis points on Thursday.";
    const result = scoreClaim([
      evidence("e1", "a.example", "supports", { quote }),
      evidence("e2", "b.example", "supports", { quote }),
    ]);

    expect(result.independentDomains).toBe(1);
    expect(result.label).toBe("INSUFFICIENT");
  });

  it("collapses near-identical quotes", () => {
    const result = scoreClaim([
      evidence("e1", "a.example", "supports", {
        quote:
          "The central bank raised interest rates by 25 basis points on Thursday.",
      }),
      evidence("e2", "b.example", "supports", {
        quote:
          "The central bank raised interest rates by 25 basis points on Thursday morning.",
      }),
      evidence("e3", "c.example", "supports", {
        quote: "Unrelated evidence about a different topic entirely.",
      }),
    ]);

    expect(result.independentDomains).toBe(2);
  });

  it("excludes neutral items from the score", () => {
    const result = scoreClaim([
      evidence("e1", "a.example", "supports"),
      evidence("e2", "b.example", "neutral", { quote: "" }),
    ]);

    expect(result.independentDomains).toBe(1);
    expect(result.label).toBe("INSUFFICIENT");
  });
});

describe("labelForScore", () => {
  it.each([
    [100, "SUPPORTED"],
    [85, "SUPPORTED"],
    [84, "MOSTLY_SUPPORTED"],
    [65, "MOSTLY_SUPPORTED"],
    [64, "MIXED"],
    [50, "MIXED"],
    [36, "MIXED"],
    [35, "MOSTLY_REFUTED"],
    [16, "MOSTLY_REFUTED"],
    [15, "REFUTED"],
    [0, "REFUTED"],
  ])("maps score %i to %s", (score, label) => {
    expect(labelForScore(score)).toBe(label);
  });
});

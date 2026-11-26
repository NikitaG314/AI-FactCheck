import { describe, expect, it } from "vitest";
import type { EvidenceItem, Stance } from "./types";
import {
  isVerbatimQuote,
  normalizeForCitation,
  verifyCitations,
} from "./verify-citations";

function item(
  id: string,
  quote: string,
  stance: Stance = "supports",
  sourceUrl = "https://example.com/story",
): EvidenceItem {
  return {
    id,
    claimId: "c1",
    sourceUrl,
    domain: "example.com",
    tier: 1,
    stance,
    directness: "direct",
    quote,
    rationale: "Rationale",
    provider: "tavily",
    fullText: true,
    retrievedAt: "2026-01-01T00:00:00.000Z",
  };
}

describe("normalizeForCitation", () => {
  it("normalizes whitespace and typographic quotes", () => {
    expect(normalizeForCitation("He said \u201cyes\u201d,\n then left.")).toBe(
      'He said "yes", then left.',
    );
  });
});

describe("isVerbatimQuote", () => {
  it("accepts an exact substring", () => {
    expect(
      isVerbatimQuote("The economy grew", "The economy grew by 2 percent."),
    ).toBe(true);
  });

  it("accepts whitespace differences", () => {
    expect(
      isVerbatimQuote(
        "The economy grew by 2 percent",
        "The   economy\ngrew by 2 percent.",
      ),
    ).toBe(true);
  });

  it("accepts Unicode quote differences", () => {
    expect(
      isVerbatimQuote(
        'The minister said "no new taxes".',
        "The minister said \u201cno new taxes\u201d.",
      ),
    ).toBe(true);
  });

  it("rejects near misses", () => {
    expect(
      isVerbatimQuote("The economy shrank", "The economy grew by 2 percent."),
    ).toBe(false);
  });

  it("rejects case differences", () => {
    expect(isVerbatimQuote("the economy grew", "The economy grew.")).toBe(false);
  });

  it("rejects empty quotes", () => {
    expect(isVerbatimQuote("", "Some source text")).toBe(false);
  });
});

describe("verifyCitations", () => {
  const sourceText = new Map([
    ["https://example.com/story", "The economy grew by 2 percent last quarter."],
  ]);

  it("keeps verbatim evidence and counts rejected items", () => {
    const result = verifyCitations(
      [
        item("e1", "The economy grew by 2 percent"),
        item("e2", "The economy shrank by 2 percent"),
      ],
      sourceText,
    );

    expect(result.kept.map((entry) => entry.id)).toEqual(["e1"]);
    expect(result.rejected).toBe(1);
  });

  it("keeps neutral items with an empty quote", () => {
    const result = verifyCitations([item("e1", "", "neutral")], sourceText);
    expect(result.kept).toHaveLength(1);
    expect(result.rejected).toBe(0);
  });

  it("drops non-neutral items with an empty quote", () => {
    const result = verifyCitations([item("e1", "", "supports")], sourceText);
    expect(result.kept).toHaveLength(0);
    expect(result.rejected).toBe(1);
  });

  it("drops items whose source URL is unknown", () => {
    const result = verifyCitations(
      [item("e1", "The economy grew", "supports", "https://other.example/")],
      sourceText,
    );
    expect(result.kept).toHaveLength(0);
    expect(result.rejected).toBe(1);
  });
});

import { describe, expect, it } from "vitest";
import {
  formatPassages,
  selectPassages,
  splitIntoChunks,
  tokenize,
} from "./passages";

const CLAIM = "The economy grew by 2.1 percent in the last quarter.";

const TEXT = `The weather was mild across the region for most of the week.

The economy grew by 2.1 percent in the last quarter, according to official data released on Tuesday.

Sports results were mixed, with the home team losing narrowly.

Analysts said the growth figure was stronger than expected, though inflation remains a risk.`;

describe("tokenize", () => {
  it("removes stopwords and short tokens", () => {
    expect(tokenize("The economy grew by 2.1 percent")).toEqual([
      "economy",
      "grew",
      "percent",
    ]);
  });
});

describe("splitIntoChunks", () => {
  it("keeps short paragraphs together and splits long ones", () => {
    const chunks = splitIntoChunks(TEXT, 120);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((chunk) => chunk.length > 0)).toBe(true);
  });
});

describe("selectPassages", () => {
  it("ranks passages by lexical overlap with the claim", () => {
    const passages = selectPassages(TEXT, CLAIM, {
      maxPassages: 2,
      maxChars: 500,
    });

    expect(passages.length).toBeGreaterThan(0);
    expect(passages[0]?.text).toContain("economy grew by 2.1 percent");
  });

  it("respects the passage count and character budget", () => {
    const passages = selectPassages(TEXT, CLAIM, {
      maxPassages: 1,
      maxChars: 50,
    });

    expect(passages).toHaveLength(0);
  });

  it("returns nothing when there is no lexical overlap", () => {
    const passages = selectPassages(TEXT, "Volcanic eruptions in Iceland", {
      maxPassages: 3,
    });

    expect(passages).toEqual([]);
  });

  it("ranks Russian Cyrillic passages by lexical overlap", () => {
    const ruText =
      "Погода в Париже летом обычно тёплая.\n\nВысота Эйфелевой башни со шпилем составляет 330 метров.";
    const passages = selectPassages(ruText, "Высота Эйфелевой башни 330 метров", {
      maxPassages: 1,
    });

    expect(passages).toHaveLength(1);
    expect(passages[0]?.text).toContain("330 метров");
  });
});

describe("formatPassages", () => {
  it("wraps passages in delimited tags", () => {
    const formatted = formatPassages([
      { text: "First passage", score: 1, index: 0 },
      { text: "Second passage", score: 0.5, index: 1 },
    ]);

    expect(formatted).toContain('<passage id="p1">');
    expect(formatted).toContain("First passage");
    expect(formatted).toContain('<passage id="p2">');
  });
});

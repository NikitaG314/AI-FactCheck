/**
 * Citation verification.
 *
 * A quote is accepted only when it is a verbatim substring of the passages
 * that were sent to the classifier, after normalizing whitespace and Unicode
 * quote characters. Neutral items are allowed to have an empty quote.
 */

import type { EvidenceItem } from "./types";

export interface CitationVerificationResult {
  kept: EvidenceItem[];
  rejected: number;
}

/**
 * Normalizes whitespace and typographic quotes so a quote copied from rendered
 * HTML matches the source text.
 */
export function normalizeForCitation(value: string): string {
  return value
    .normalize("NFKC")
    .replace(/[\u2018\u2019\u201b\u2032]/g, "'")
    .replace(/[\u201c\u201d\u201f\u2033]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u00a0/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function isVerbatimQuote(quote: string, sourceText: string): boolean {
  const normalizedQuote = normalizeForCitation(quote);
  if (normalizedQuote.length === 0) {
    return false;
  }
  return normalizeForCitation(sourceText).includes(normalizedQuote);
}

/**
 * Drops evidence items whose quotes are not verbatim in the source passages.
 * Returns the kept items and the number rejected.
 */
export function verifyCitations(
  items: EvidenceItem[],
  sourceTextByUrl: Map<string, string>,
): CitationVerificationResult {
  const kept: EvidenceItem[] = [];
  let rejected = 0;

  for (const item of items) {
    if (item.stance === "neutral" && item.quote.trim().length === 0) {
      kept.push(item);
      continue;
    }

    const sourceText = sourceTextByUrl.get(item.sourceUrl) ?? "";
    if (!isVerbatimQuote(item.quote, sourceText)) {
      rejected += 1;
      continue;
    }

    kept.push(item);
  }

  return { kept, rejected };
}

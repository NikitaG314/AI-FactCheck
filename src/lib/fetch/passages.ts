/**
 * Passage selection for evidence classification.
 *
 * Fetched pages are split into roughly 1,000-character chunks and ranked by
 * lexical overlap with the claim. Only the top chunks (at most about 4,000
 * characters) are sent to the classifier, which keeps prompts small and
 * limits what is stored in replay fixtures.
 */

export interface Passage {
  text: string;
  score: number;
  index: number;
}

export interface PassageOptions {
  maxPassages?: number;
  maxChars?: number;
  chunkChars?: number;
}

const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "been",
  "but",
  "by",
  "did",
  "do",
  "does",
  "for",
  "from",
  "had",
  "has",
  "have",
  "he",
  "her",
  "his",
  "how",
  "i",
  "if",
  "in",
  "into",
  "is",
  "it",
  "its",
  "me",
  "my",
  "no",
  "not",
  "of",
  "on",
  "or",
  "our",
  "she",
  "so",
  "that",
  "the",
  "their",
  "them",
  "then",
  "there",
  "these",
  "they",
  "this",
  "to",
  "was",
  "we",
  "were",
  "what",
  "when",
  "where",
  "which",
  "who",
  "why",
  "will",
  "with",
  "you",
  "your",
]);

export function tokenize(value: string): string[] {
  return value
    .toLowerCase()
    .normalize("NFKC")
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length > 2 && !STOPWORDS.has(token));
}

function splitLongParagraph(paragraph: string, targetChars: number): string[] {
  const sentences = paragraph.match(/[^.!?]+[.!?]+|\S+$/g) ?? [paragraph];
  const chunks: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    if (current.length > 0 && current.length + sentence.length > targetChars) {
      chunks.push(current.trim());
      current = "";
    }
    current += sentence;
  }

  if (current.trim().length > 0) {
    chunks.push(current.trim());
  }

  return chunks;
}

/**
 * Splits text into chunks of about `targetChars`, preferring paragraph
 * boundaries and falling back to sentences for long paragraphs.
 */
export function splitIntoChunks(text: string, targetChars = 1_000): string[] {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);

  const chunks: string[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    if (paragraph.length > targetChars) {
      if (current.length > 0) {
        chunks.push(current);
        current = "";
      }
      chunks.push(...splitLongParagraph(paragraph, targetChars));
      continue;
    }

    if (current.length > 0 && current.length + paragraph.length + 2 > targetChars) {
      chunks.push(current);
      current = paragraph;
    } else {
      current = current.length > 0 ? `${current}\n\n${paragraph}` : paragraph;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks;
}

/**
 * Ranks chunks by overlap with the claim and returns the highest-scoring
 * passages within the character budget.
 */
export function selectPassages(
  text: string,
  claim: string,
  options: PassageOptions = {},
): Passage[] {
  const maxPassages = options.maxPassages ?? 3;
  const maxChars = options.maxChars ?? 4_000;
  const chunkChars = options.chunkChars ?? 1_000;

  const claimTokens = new Set(tokenize(claim));
  if (claimTokens.size === 0) {
    return [];
  }

  const chunks = splitIntoChunks(text, chunkChars);

  const scored: Passage[] = chunks.map((chunk, index) => {
    const chunkTokens = tokenize(chunk);
    if (chunkTokens.length === 0) {
      return { text: chunk, score: 0, index };
    }

    let overlap = 0;
    for (const token of chunkTokens) {
      if (claimTokens.has(token)) {
        overlap += 1;
      }
    }

    const score = overlap / Math.sqrt(chunkTokens.length);
    return { text: chunk, score, index };
  });

  const ranked = scored
    .filter((passage) => passage.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index);

  const selected: Passage[] = [];
  let usedChars = 0;

  for (const passage of ranked) {
    if (selected.length >= maxPassages) {
      break;
    }
    if (usedChars + passage.text.length > maxChars) {
      continue;
    }
    selected.push(passage);
    usedChars += passage.text.length;
  }

  return selected;
}

/**
 * Joins selected passages into the delimited block sent to the classifier.
 */
export function formatPassages(passages: Passage[]): string {
  return passages
    .map(
      (passage, index) =>
        `<passage id="p${index + 1}">\n${passage.text}\n</passage>`,
    )
    .join("\n\n");
}

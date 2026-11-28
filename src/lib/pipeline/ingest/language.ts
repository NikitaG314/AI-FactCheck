import { PipelineError } from "@/lib/errors";

const ENGLISH_STOPWORDS = new Set([
  "the", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would",
  "could", "should", "may", "might", "can", "and", "or", "but",
  "of", "to", "in", "for", "with", "on", "at", "by", "from",
  "as", "that", "this", "these", "those", "it", "its", "not",
  "an", "a",
]);

const NON_ENGLISH_STOPWORDS = new Set([
  // Spanish / Portuguese / Italian
  "que", "los", "las", "una", "uno", "para", "por", "como", "pero",
  "esta", "este", "son", "fue", "con", "sin", "sobre", "entre",
  "não", "são", "uma", "dos", "das", "pelos", "com", "mais",
  "della", "delle", "degli", "nell", "sono", "questo", "questa",
  // French
  "les", "des", "une", "est", "sont", "dans", "pour", "avec",
  "sur", "pas", "plus", "vous", "nous", "aux", "cette", "qui",
  // German / Dutch
  "der", "die", "das", "und", "ist", "sind", "nicht", "ein",
  "eine", "einen", "dem", "den", "mit", "auf", "für", "von",
  "auch", "sich", "nach", "bei", "het", "een", "van", "zijn",
]);

// Non-Latin scripts (Cyrillic, Arabic, Hebrew, Devanagari, CJK, Hangul, Thai, Greek)
const NON_LATIN_LETTER_RE =
  /[\u0370-\u03FF\u0400-\u04FF\u0590-\u05FF\u0600-\u06FF\u0900-\u097F\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g;
const LATIN_LETTER_RE = /[A-Za-z\u00C0-\u024F]/g;

export function isEnglishText(text: string): boolean {
  const cleaned = text.replace(/https?:\/\/\S+/g, " ").trim();
  if (cleaned.length === 0) {
    return true;
  }

  const nonLatinCount = (cleaned.match(NON_LATIN_LETTER_RE) ?? []).length;
  const latinCount = (cleaned.match(LATIN_LETTER_RE) ?? []).length;
  const totalLetters = nonLatinCount + latinCount;

  if (totalLetters > 0 && nonLatinCount / totalLetters > 0.25) {
    return false;
  }

  const words = cleaned
    .toLowerCase()
    .split(/[^a-z\u00c0-\u024f]+/)
    .filter((w) => w.length >= 2);

  if (words.length < 4) {
    return true;
  }

  let enHits = 0;
  let nonEnHits = 0;
  for (const word of words) {
    if (ENGLISH_STOPWORDS.has(word)) enHits += 1;
    if (NON_ENGLISH_STOPWORDS.has(word)) nonEnHits += 1;
  }

  // Reject only when non-English function words clearly dominate
  return !(nonEnHits >= 2 && nonEnHits > enHits);
}

export function assertEnglish(text: string): void {
  if (!isEnglishText(text)) {
    throw new PipelineError({
      step: "ingest",
      code: "LANGUAGE_UNSUPPORTED",
      message: "Only English input is supported in v1.",
      retryable: false,
    });
  }
}

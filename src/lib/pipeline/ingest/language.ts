import { PipelineError } from "@/lib/errors";

const ENGLISH_STOPWORDS = new Set([
  "the", "is", "are", "was", "were", "be", "been", "being",
  "have", "has", "had", "do", "does", "did", "will", "would",
  "could", "should", "may", "might", "can", "and", "or", "but",
  "of", "to", "in", "for", "with", "on", "at", "by", "from",
  "as", "that", "this", "these", "those", "it", "its", "not",
  "an", "a",
]);

const NON_ENGLISH_LATIN_STOPWORDS = new Set([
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

const CYRILLIC_LETTER_RE = /[\u0400-\u04FF]/g;
const LATIN_LETTER_RE = /[A-Za-z\u00C0-\u024F]/g;
// Unsupported non-Latin scripts (Greek, Hebrew, Arabic, Devanagari, Thai, CJK, Hangul)
const UNSUPPORTED_SCRIPT_RE =
  /[\u0370-\u03FF\u0590-\u05FF\u0600-\u06FF\u0900-\u097F\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g;

export function isSupportedLanguage(text: string): boolean {
  const cleaned = text.replace(/https?:\/\/\S+/g, " ").trim();
  if (cleaned.length === 0) {
    return true;
  }

  const cyrillicCount = (cleaned.match(CYRILLIC_LETTER_RE) ?? []).length;
  const latinCount = (cleaned.match(LATIN_LETTER_RE) ?? []).length;
  const unsupportedCount = (cleaned.match(UNSUPPORTED_SCRIPT_RE) ?? []).length;
  const totalLetters = cyrillicCount + latinCount + unsupportedCount;

  if (totalLetters > 0 && unsupportedCount / totalLetters > 0.25) {
    return false;
  }

  // Russian (Cyrillic) input is supported
  if (totalLetters > 0 && cyrillicCount / totalLetters >= 0.25) {
    return true;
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
    if (NON_ENGLISH_LATIN_STOPWORDS.has(word)) nonEnHits += 1;
  }

  return !(nonEnHits >= 2 && nonEnHits > enHits);
}

export function assertSupportedLanguage(text: string): void {
  if (!isSupportedLanguage(text)) {
    throw new PipelineError({
      step: "ingest",
      code: "LANGUAGE_UNSUPPORTED",
      message: "Only English and Russian inputs are supported.",
      retryable: false,
    });
  }
}

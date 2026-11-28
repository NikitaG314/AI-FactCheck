import { PipelineError } from "@/lib/errors";
import { extractMainContent } from "@/lib/fetch/extract";
import type { NormalizedInput } from "@/lib/pipeline/types";
import { safeFetch } from "@/lib/security/ssrf";
import { assertSupportedLanguage } from "./language";

export interface IngestUrlOptions {
  fetch?: typeof safeFetch;
  signal?: AbortSignal;
}

export async function ingestUrl(
  url: string,
  options: IngestUrlOptions = {},
): Promise<NormalizedInput> {
  const fetcher = options.fetch ?? safeFetch;

  let fetched: Awaited<ReturnType<typeof safeFetch>>;
  try {
    fetched = await fetcher(url, { signal: options.signal });
  } catch (err) {
    if (err instanceof PipelineError) {
      throw err;
    }
    throw new PipelineError({
      step: "ingest",
      code: "FETCH_BLOCKED",
      message: err instanceof Error ? err.message : "Failed to fetch URL",
      retryable: false,
      cause: err,
    });
  }

  if (fetched.isPdf || typeof fetched.body !== "string") {
    throw new PipelineError({
      step: "ingest",
      code: "INPUT_INVALID",
      message: "Only HTML web pages are supported for URL input.",
      retryable: false,
    });
  }

  const extracted = extractMainContent(fetched.body, fetched.finalUrl);
  if (extracted.text.trim().length < 10) {
    throw new PipelineError({
      step: "ingest",
      code: "INPUT_INVALID",
      message: "Could not extract enough readable text from that URL.",
      retryable: false,
    });
  }

  assertSupportedLanguage(extracted.text);

  return {
    type: "url",
    text: extracted.text,
    sourceUrl: fetched.finalUrl,
    title: extracted.title || undefined,
    publishedAt: extracted.publishedAt,
  };
}

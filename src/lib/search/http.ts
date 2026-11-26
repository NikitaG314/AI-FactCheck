import type { z } from "zod/v4";
import { PipelineError } from "@/lib/errors";

export const SEARCH_TIMEOUT_MS = 8_000;

export interface PostJsonOptions {
  signal?: AbortSignal;
  timeoutMs?: number;
}

/**
 * POSTs JSON to a search provider, enforces a timeout, checks the HTTP status,
 * and validates the response with Zod. Provider-specific code stays in the
 * provider modules; this helper is the shared transport.
 */
export async function postJson<T>(
  url: string,
  body: unknown,
  headers: Record<string, string>,
  schema: z.ZodType<T>,
  options: PostJsonOptions = {},
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? SEARCH_TIMEOUT_MS;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;

  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
      signal,
    });
  } catch (err) {
    throw new PipelineError({
      step: "search",
      code: "SEARCH_UNAVAILABLE",
      message: `Search request to "${url}" failed: ${
        err instanceof Error ? err.message : String(err)
      }`,
      retryable: true,
      cause: err,
    });
  }

  if (!response.ok) {
    throw new PipelineError({
      step: "search",
      code: "SEARCH_UNAVAILABLE",
      message: `Search provider returned HTTP ${response.status} from "${url}"`,
      retryable: response.status === 429 || response.status >= 500,
    });
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch (err) {
    throw new PipelineError({
      step: "search",
      code: "SEARCH_UNAVAILABLE",
      message: `Search provider returned invalid JSON from "${url}"`,
      retryable: true,
      cause: err,
    });
  }

  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    throw new PipelineError({
      step: "search",
      code: "SEARCH_UNAVAILABLE",
      message: `Search provider response failed validation from "${url}": ${parsed.error.message}`,
      retryable: false,
    });
  }

  return parsed.data;
}

export function safeHttpUrl(value: string): string | null {
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

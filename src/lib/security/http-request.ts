export const MAX_CHECK_BODY_BYTES = 16_384;

export type ReadJsonResult =
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 413; code: "INPUT_INVALID"; message: string };

/**
 * Verifies that browser-originated requests come from the same origin.
 * Non-browser CLI requests without Origin/Referer/Sec-Fetch-Site headers are allowed.
 */
export function isSameOriginRequest(request: Request): boolean {
  const fetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return false;
  }

  const hostHeader = request.headers.get("host")?.trim().toLowerCase();
  let expectedHost = hostHeader;
  if (!expectedHost) {
    try {
      expectedHost = new URL(request.url).host.toLowerCase();
    } catch {
      return false;
    }
  }

  const origin = request.headers.get("origin")?.trim();
  if (origin !== undefined && origin.length > 0) {
    try {
      return new URL(origin).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  const referer = request.headers.get("referer")?.trim();
  if (referer !== undefined && referer.length > 0) {
    try {
      return new URL(referer).host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  return true;
}

export function isJsonContentType(request: Request): boolean {
  const mime =
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ??
    "";
  return mime === "application/json" || mime.endsWith("+json");
}

/**
 * Reads and parses a JSON body up to `maxBytes`, checking both `Content-Length`
 * and streamed byte count before `JSON.parse`.
 */
export async function readJsonBodyWithLimit(
  request: Request,
  maxBytes: number = MAX_CHECK_BODY_BYTES,
): Promise<ReadJsonResult> {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: "INPUT_INVALID",
        message: `Request body exceeds ${maxBytes} bytes`,
      };
    }
  }

  let rawText: string;
  if (!request.body) {
    rawText = await request.text();
    if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
      return {
        ok: false,
        status: 413,
        code: "INPUT_INVALID",
        message: `Request body exceeds ${maxBytes} bytes`,
      };
    }
  } else {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return {
          ok: false,
          status: 413,
          code: "INPUT_INVALID",
          message: `Request body exceeds ${maxBytes} bytes`,
        };
      }
      chunks.push(value);
    }

    rawText = Buffer.concat(chunks).toString("utf8");
  }

  try {
    return { ok: true, data: JSON.parse(rawText) as unknown };
  } catch {
    return {
      ok: false,
      status: 400,
      code: "INPUT_INVALID",
      message: "Request body must be valid JSON",
    };
  }
}

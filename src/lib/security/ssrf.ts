/**
 * SSRF-safe fetching.
 *
 * Every user-supplied URL goes through `safeFetch`. The function:
 * - allows only http and https;
 * - rejects credentials in the URL;
 * - resolves the hostname and rejects private, loopback, link-local,
 *   multicast, documentation, and other reserved addresses (IPv4 and IPv6);
 * - pins the validated IP address for the actual request so a DNS rebind
 *   between validation and connection cannot reach a private target;
 * - re-validates every redirect target;
 * - enforces a timeout and a response size cap.
 */

import { lookup } from "node:dns/promises";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { request as httpsRequest } from "node:https";
import type { LookupFunction } from "node:net";
import { PipelineError } from "@/lib/errors";

export type ResolveHost = (hostname: string) => Promise<string[]>;

export interface SafeFetchOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
  resolveHost?: ResolveHost;
  transport?: HttpTransport;
}

export interface SafeFetchResult {
  /** URL that was requested. */
  url: string;
  /** URL after redirects. */
  finalUrl: string;
  status: number;
  contentType: string;
  /** Decoded text for HTML, raw bytes for PDF. */
  body: string | Uint8Array;
  isPdf: boolean;
}

export interface HttpTransportRequestOptions {
  timeoutMs: number;
  maxBytes: number;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export interface HttpTransportResponse {
  statusCode: number;
  headers: IncomingHttpHeaders;
  body: Uint8Array;
}

export interface HttpTransport {
  request(
    url: URL,
    addresses: string[],
    options: HttpTransportRequestOptions,
  ): Promise<HttpTransportResponse>;
}

export interface ValidatedUrl {
  url: URL;
  addresses: string[];
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_REDIRECTS = 5;

const ALLOWED_CONTENT_TYPES = new Set([
  "text/html",
  "application/xhtml+xml",
  "application/pdf",
]);

interface Ipv4Range {
  base: string;
  bits: number;
}

const BLOCKED_IPV4_RANGES: Ipv4Range[] = [
  { base: "0.0.0.0", bits: 8 },
  { base: "10.0.0.0", bits: 8 },
  { base: "100.64.0.0", bits: 10 },
  { base: "127.0.0.0", bits: 8 },
  { base: "169.254.0.0", bits: 16 },
  { base: "172.16.0.0", bits: 12 },
  { base: "192.0.0.0", bits: 24 },
  { base: "192.0.2.0", bits: 24 },
  { base: "192.88.99.0", bits: 24 },
  { base: "192.168.0.0", bits: 16 },
  { base: "198.18.0.0", bits: 15 },
  { base: "198.51.100.0", bits: 24 },
  { base: "203.0.113.0", bits: 24 },
  { base: "224.0.0.0", bits: 4 },
  { base: "240.0.0.0", bits: 4 },
];

function parsePart(part: string): number | null {
  if (part.length === 0) {
    return null;
  }

  let radix = 10;
  let value = part;

  if (/^0x/i.test(value)) {
    radix = 16;
    value = value.slice(2);
  } else if (value.length > 1 && value.startsWith("0")) {
    radix = 8;
    value = value.slice(1);
  }

  if (value.length === 0) {
    return 0;
  }

  const valid =
    radix === 16
      ? /^[0-9a-f]+$/i.test(value)
      : radix === 8
        ? /^[0-7]+$/.test(value)
        : /^[0-9]+$/.test(value);

  if (!valid) {
    return null;
  }

  const parsed = Number.parseInt(value, radix);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

/**
 * Parses an IPv4 address using inet_aton semantics, including decimal,
 * hexadecimal, and octal forms (`2130706433`, `0x7f000001`, `127.1`).
 */
export function parseIpv4Loose(host: string): number | null {
  const parts = host.split(".");
  if (parts.length === 0 || parts.length > 4) {
    return null;
  }

  const numbers = parts.map(parsePart);
  if (numbers.some((n) => n === null)) {
    return null;
  }

  const values = numbers as number[];

  if (values.length === 1) {
    const [value] = values;
    return value !== undefined && value <= 0xffffffff ? value : null;
  }

  if (values.length === 2) {
    const [a, b] = values;
    if (a === undefined || b === undefined || a > 255 || b > 0xffffff) {
      return null;
    }
    return a * 0x1000000 + b;
  }

  if (values.length === 3) {
    const [a, b, c] = values;
    if (
      a === undefined ||
      b === undefined ||
      c === undefined ||
      a > 255 ||
      b > 255 ||
      c > 0xffff
    ) {
      return null;
    }
    return a * 0x1000000 + b * 0x10000 + c;
  }

  const [a, b, c, d] = values;
  if (
    a === undefined ||
    b === undefined ||
    c === undefined ||
    d === undefined ||
    a > 255 ||
    b > 255 ||
    c > 255 ||
    d > 255
  ) {
    return null;
  }
  return a * 0x1000000 + b * 0x10000 + c * 0x100 + d;
}

export function ipv4ToString(value: number): string {
  const unsigned = value >>> 0;
  return [
    (unsigned >>> 24) & 0xff,
    (unsigned >>> 16) & 0xff,
    (unsigned >>> 8) & 0xff,
    unsigned & 0xff,
  ].join(".");
}

function isBlockedIpv4(value: number): boolean {
  for (const range of BLOCKED_IPV4_RANGES) {
    const base = parseIpv4Loose(range.base);
    if (base === null) {
      continue;
    }
    const mask = range.bits === 0 ? 0 : (~0 << (32 - range.bits)) >>> 0;
    if (((value & mask) >>> 0) === ((base & mask) >>> 0)) {
      return true;
    }
  }
  return false;
}

/**
 * Parses an IPv6 address into eight 16-bit hextets. Returns null when the
 * input is not a valid IPv6 address.
 */
export function parseIpv6(host: string): number[] | null {
  let value = host.trim().toLowerCase();

  if (value.startsWith("[") && value.endsWith("]")) {
    value = value.slice(1, -1);
  }

  const zoneIndex = value.indexOf("%");
  if (zoneIndex !== -1) {
    value = value.slice(0, zoneIndex);
  }

  if (!value.includes(":")) {
    return null;
  }

  const lastColon = value.lastIndexOf(":");
  const maybeIpv4 = value.slice(lastColon + 1);
  if (maybeIpv4.includes(".")) {
    const embedded = parseIpv4Loose(maybeIpv4);
    if (embedded === null) {
      return null;
    }
    const high = (embedded >>> 16) & 0xffff;
    const low = embedded & 0xffff;
    value = `${value.slice(0, lastColon)}:${high.toString(16)}:${low.toString(16)}`;
  }

  const halves = value.split("::");
  if (halves.length > 2) {
    return null;
  }

  const parseGroups = (part: string | undefined): number[] | null => {
    if (part === undefined || part.length === 0) {
      return [];
    }
    const groups: number[] = [];
    for (const group of part.split(":")) {
      if (!/^[0-9a-f]{1,4}$/.test(group)) {
        return null;
      }
      groups.push(Number.parseInt(group, 16));
    }
    return groups;
  };

  const left = parseGroups(halves[0]);
  const right = halves.length === 2 ? parseGroups(halves[1]) : [];
  if (left === null || right === null) {
    return null;
  }

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const missing = 8 - left.length - right.length;
  if (missing < 1) {
    return null;
  }

  return [...left, ...Array.from({ length: missing }, () => 0), ...right];
}

function ipv6ToIpv4(hextets: number[], offset: number): number {
  const high = hextets[offset] ?? 0;
  const low = hextets[offset + 1] ?? 0;
  return ((high << 16) | low) >>> 0;
}

function isBlockedIpv6(hextets: number[]): boolean {
  const [first = 0, second = 0, third = 0, fourth = 0, fifth = 0, sixth = 0] =
    hextets;

  const allZero = hextets.every((part) => part === 0);
  if (allZero) {
    return true;
  }

  const loopback =
    first === 0 &&
    second === 0 &&
    third === 0 &&
    fourth === 0 &&
    fifth === 0 &&
    sixth === 0 &&
    hextets[6] === 0 &&
    hextets[7] === 1;
  if (loopback) {
    return true;
  }

  if ((first & 0xfe00) === 0xfc00) {
    return true;
  }

  if ((first & 0xffc0) === 0xfe80) {
    return true;
  }

  if ((first & 0xff00) === 0xff00) {
    return true;
  }

  if (first === 0x2001 && second === 0x0db8) {
    return true;
  }

  if (first === 0x2001 && second === 0x0000) {
    return true;
  }

  if (first === 0x0100 && second === 0 && third === 0 && fourth === 0) {
    return true;
  }

  const ipv4Mapped =
    first === 0 &&
    second === 0 &&
    third === 0 &&
    fourth === 0 &&
    fifth === 0 &&
    sixth === 0xffff;
  if (ipv4Mapped) {
    return isBlockedIpv4(ipv6ToIpv4(hextets, 6));
  }

  const ipv4Compatible =
    first === 0 &&
    second === 0 &&
    third === 0 &&
    fourth === 0 &&
    fifth === 0 &&
    sixth === 0;
  if (ipv4Compatible) {
    return isBlockedIpv4(ipv6ToIpv4(hextets, 6));
  }

  if (first === 0x0064 && second === 0xff9b) {
    return isBlockedIpv4(ipv6ToIpv4(hextets, 6));
  }

  if (first === 0x2002) {
    return isBlockedIpv4(ipv6ToIpv4(hextets, 1));
  }

  return false;
}

/**
 * Returns true when the address must not be fetched. Unparseable input fails
 * closed.
 */
export function isBlockedIp(ip: string): boolean {
  const value = ip.trim();

  if (value.includes(":")) {
    const hextets = parseIpv6(value);
    return hextets === null ? true : isBlockedIpv6(hextets);
  }

  const ipv4 = parseIpv4Loose(value);
  return ipv4 === null ? true : isBlockedIpv4(ipv4);
}

function normalizeHostname(hostname: string): string {
  const trimmed = hostname.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

async function defaultResolveHost(hostname: string): Promise<string[]> {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
}

function blocked(message: string, cause?: unknown): PipelineError {
  return new PipelineError({
    step: "fetch",
    code: "FETCH_BLOCKED",
    message,
    retryable: false,
    cause,
  });
}

function failed(message: string, cause?: unknown): PipelineError {
  return new PipelineError({
    step: "fetch",
    code: "FETCH_FAILED",
    message,
    retryable: true,
    cause,
  });
}

/**
 * Validates a URL and resolves the hostname. Throws FETCH_BLOCKED for
 * disallowed targets and FETCH_FAILED when DNS resolution fails.
 */
export async function assertUrlAllowed(
  rawUrl: string,
  resolveHost: ResolveHost = defaultResolveHost,
): Promise<ValidatedUrl> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch (err) {
    throw blocked(`Invalid URL: ${rawUrl}`, err);
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw blocked(`Only http and https URLs are allowed, got "${url.protocol}"`);
  }

  if (url.username.length > 0 || url.password.length > 0) {
    throw blocked("URLs with embedded credentials are not allowed");
  }

  if (url.port !== "" && url.port !== "80" && url.port !== "443") {
    throw blocked(`Non-standard port "${url.port}" is not allowed`);
  }

  const hostname = normalizeHostname(url.hostname);
  if (hostname.length === 0) {
    throw blocked("URL has an empty hostname");
  }

  const literalIpv4 = parseIpv4Loose(hostname);
  const literalIpv6 = hostname.includes(":") ? parseIpv6(hostname) : null;

  if (literalIpv4 !== null) {
    if (isBlockedIpv4(literalIpv4)) {
      throw blocked(`Blocked private or reserved address: ${hostname}`);
    }
    return { url, addresses: [ipv4ToString(literalIpv4)] };
  }

  if (literalIpv6 !== null) {
    if (isBlockedIpv6(literalIpv6)) {
      throw blocked(`Blocked private or reserved address: ${hostname}`);
    }
    return { url, addresses: [hostname] };
  }

  let addresses: string[];
  try {
    addresses = await resolveHost(hostname);
  } catch (err) {
    throw failed(`DNS resolution failed for "${hostname}"`, err);
  }

  if (addresses.length === 0) {
    throw failed(`DNS resolution returned no addresses for "${hostname}"`);
  }

  for (const address of addresses) {
    if (isBlockedIp(address)) {
      throw blocked(
        `Blocked private or reserved address for "${hostname}": ${address}`,
      );
    }
  }

  return { url, addresses };
}

function headerValue(
  headers: IncomingHttpHeaders,
  name: string,
): string | undefined {
  const value = headers[name];
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

export const defaultTransport: HttpTransport = {
  request(url, addresses, options) {
    return new Promise<HttpTransportResponse>((resolve, reject) => {
      const isHttps = url.protocol === "https:";
      const requestFn = isHttps ? httpsRequest : httpRequest;
      const chunks: Buffer[] = [];
      let total = 0;
      let settled = false;

      const finishReject = (err: Error): void => {
        if (settled) {
          return;
        }
        settled = true;
        reject(err);
      };

      const finishResolve = (response: HttpTransportResponse): void => {
        if (settled) {
          return;
        }
        settled = true;
        resolve(response);
      };

      // Node asks for all addresses (`all: true`) so it can try each one.
      // Returning a single address in that mode fails with
      // ERR_INVALID_IP_ADDRESS and every fetch would fall back to snippets.
      const pinnedLookup: LookupFunction = (
        _hostname,
        lookupOptions,
        callback,
      ) => {
        const address = addresses[0];
        if (address === undefined) {
          callback(new Error("No validated address available"), "", 0);
          return;
        }
        const family = address.includes(":") ? 6 : 4;
        if (lookupOptions.all) {
          callback(null, [{ address, family }]);
          return;
        }
        callback(null, address, family);
      };

      const request = requestFn(
        url,
        {
          method: "GET",
          headers: {
            "user-agent": "factcheck-ai/0.1 (local)",
            accept:
              "text/html,application/xhtml+xml,application/pdf;q=0.9,*/*;q=0.1",
            ...options.headers,
          },
          lookup: pinnedLookup,
          timeout: options.timeoutMs,
        },
        (response) => {
          const statusCode = response.statusCode ?? 0;

          if (statusCode >= 300 && statusCode < 400) {
            response.resume();
            finishResolve({
              statusCode,
              headers: response.headers,
              body: new Uint8Array(),
            });
            return;
          }

          response.on("data", (chunk: Buffer) => {
            total += chunk.length;
            if (total > options.maxBytes) {
              request.destroy(
                new PipelineError({
                  step: "fetch",
                  code: "FETCH_TOO_LARGE",
                  message: `Response exceeded ${options.maxBytes} bytes`,
                  retryable: false,
                }),
              );
              return;
            }
            chunks.push(chunk);
          });

          response.on("end", () => {
            finishResolve({
              statusCode,
              headers: response.headers,
              body: new Uint8Array(Buffer.concat(chunks)),
            });
          });

          response.on("error", finishReject);
        },
      );

      request.on("timeout", () => {
        request.destroy(new Error("Request timed out"));
      });

      request.on("error", finishReject);

      if (options.signal) {
        if (options.signal.aborted) {
          request.destroy(new Error("Request aborted"));
        } else {
          options.signal.addEventListener(
            "abort",
            () => request.destroy(new Error("Request aborted")),
            { once: true },
          );
        }
      }

      request.end();
    });
  },
};

/**
 * Fetches a URL with SSRF protection, redirect validation, timeout, and a
 * response size cap.
 */
export async function safeFetch(
  rawUrl: string,
  options: SafeFetchOptions = {},
): Promise<SafeFetchResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const transport = options.transport ?? defaultTransport;
  const resolveHost = options.resolveHost ?? defaultResolveHost;

  let currentUrl = rawUrl;

  for (let redirect = 0; redirect <= maxRedirects; redirect += 1) {
    const { url, addresses } = await assertUrlAllowed(currentUrl, resolveHost);

    let response: HttpTransportResponse;
    try {
      response = await transport.request(url, addresses, {
        timeoutMs,
        maxBytes,
        signal: options.signal,
        headers: options.headers,
      });
    } catch (err) {
      if (err instanceof PipelineError) {
        throw err;
      }
      throw failed(
        `Fetch failed for "${url.toString()}": ${
          err instanceof Error ? err.message : String(err)
        }`,
        err,
      );
    }

    if (response.statusCode >= 300 && response.statusCode < 400) {
      const location = headerValue(response.headers, "location");
      if (location === undefined || location.length === 0) {
        throw failed(`Redirect without a Location header from "${url.toString()}"`);
      }
      if (redirect === maxRedirects) {
        throw blocked(`Too many redirects while fetching "${rawUrl}"`);
      }
      currentUrl = new URL(location, url).toString();
      continue;
    }

    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw failed(
        `Fetch returned HTTP ${response.statusCode} for "${url.toString()}"`,
      );
    }

    const contentTypeHeader = headerValue(response.headers, "content-type") ?? "";
    const mimeType = contentTypeHeader.split(";")[0]?.trim().toLowerCase() ?? "";

    if (!ALLOWED_CONTENT_TYPES.has(mimeType)) {
      throw blocked(
        `Unsupported content type "${mimeType || "unknown"}" for "${url.toString()}"`,
      );
    }

    if (mimeType === "application/pdf") {
      return {
        url: rawUrl,
        finalUrl: url.toString(),
        status: response.statusCode,
        contentType: mimeType,
        body: response.body,
        isPdf: true,
      };
    }

    return {
      url: rawUrl,
      finalUrl: url.toString(),
      status: response.statusCode,
      contentType: mimeType,
      body: new TextDecoder("utf-8").decode(response.body),
      isPdf: false,
    };
  }

  throw blocked(`Too many redirects while fetching "${rawUrl}"`);
}

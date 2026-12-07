/**
 * Structured JSON logger with checkId correlation and automatic redaction
 * of sensitive fields (secrets, full user input, raw page text).
 */

export type LogLevel = "info" | "warn" | "error";

export interface LogRecord {
  ts: string;
  level: LogLevel;
  event: string;
  checkId?: string;
  [key: string]: unknown;
}

const SENSITIVE_KEY_RE =
  /^(?:.*(?:api_?key|secret|token|password|authorization|cookie|input_?text|page_?body|raw_?html).*)$/i;

const ALLOWED_TOKEN_KEYS = new Set(["tokensIn", "tokensOut", "totalTokensIn", "totalTokensOut"]);

function sanitizeValue(key: string, value: unknown): unknown {
  if (!ALLOWED_TOKEN_KEYS.has(key) && SENSITIVE_KEY_RE.test(key)) {
    return "[REDACTED]";
  }
  if (typeof value === "string" && value.length > 300) {
    return `${value.slice(0, 200)}...[truncated ${value.length} chars]`;
  }
  return value;
}

export function sanitizeLogFields(
  fields: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) {
      out[key] = sanitizeValue(key, value);
    }
  }
  return out;
}

export type LogSink = (level: LogLevel, line: string) => void;

const defaultSink: LogSink = (level, line) => {
  if (process.env["VITEST"] === "true") {
    return;
  }
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.info(line);
  }
};

export function logEvent(
  level: LogLevel,
  event: string,
  fields: Record<string, unknown> = {},
  sink: LogSink = defaultSink,
): LogRecord {
  const record: LogRecord = {
    ts: new Date().toISOString(),
    level,
    event,
    ...sanitizeLogFields(fields),
  };
  sink(level, JSON.stringify(record));
  return record;
}

import { createHash } from "node:crypto";
import type { ReplayKind } from "./types";

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortValue);
  }

  if (value !== null && typeof value === "object") {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      const item = source[key];
      if (item !== undefined) {
        sorted[key] = sortValue(item);
      }
    }
    return sorted;
  }

  return value;
}

/**
 * Deterministic JSON serialization with sorted object keys.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortValue(value));
}

/**
 * Cache key: sha256 of the canonical request JSON.
 */
export function requestKey(kind: ReplayKind, request: unknown): string {
  return createHash("sha256")
    .update(canonicalJson({ kind, request }))
    .digest("hex");
}

export function hashData(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/**
 * Record/replay types.
 *
 * Boundaries: LLM calls, search calls, and page fetch plus passage selection.
 * Recordings never contain API keys or request headers.
 */

export type ReplayMode = "off" | "record" | "replay";
export type ReplayScope = "all" | "search_fetch";
export type ReplayKind = "llm" | "search" | "page_fetch";

export interface ReplayRecord {
  kind: ReplayKind;
  key: string;
  request: unknown;
  response: unknown;
  recordedAt: string;
}

export interface ReplayStoreConfig {
  mode?: ReplayMode;
  scope?: ReplayScope;
  dir?: string;
}

export interface PageReplayRequest {
  url: string;
  claim: string;
  maxChars?: number;
}

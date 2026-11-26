import { ReplayStore } from "./store";
import type { ReplayMode, ReplayScope, ReplayStoreConfig } from "./types";

export type {
  PageReplayRequest,
  ReplayKind,
  ReplayMode,
  ReplayRecord,
  ReplayScope,
  ReplayStoreConfig,
} from "./types";
export { canonicalJson, hashData, requestKey } from "./canonical";
export { ReplayStore } from "./store";
export {
  replayPage,
  wrapLLMProvider,
  wrapSearchProvider,
} from "./wrappers";

function parseMode(value: string | undefined): ReplayMode {
  return value === "record" || value === "replay" ? value : "off";
}

function parseScope(value: string | undefined): ReplayScope {
  return value === "search_fetch" ? "search_fetch" : "all";
}

export function createReplayStore(config: ReplayStoreConfig = {}): ReplayStore {
  return new ReplayStore(config);
}

let singleton: ReplayStore | undefined;

/**
 * Returns the process-wide replay store configured from environment
 * variables. Kept lazy so importing the module does not read the filesystem.
 */
export function getReplayStore(): ReplayStore {
  if (singleton === undefined) {
    singleton = new ReplayStore({
      mode: parseMode(process.env["REPLAY_MODE"]),
      scope: parseScope(process.env["REPLAY_SCOPE"]),
      dir: process.env["REPLAY_DIR"] ?? "fixtures/replay",
    });
  }
  return singleton;
}

export function resetReplayStore(): void {
  singleton = undefined;
}

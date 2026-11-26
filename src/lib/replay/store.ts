import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { PipelineError } from "@/lib/errors";
import { requestKey } from "./canonical";
import type {
  ReplayKind,
  ReplayMode,
  ReplayRecord,
  ReplayScope,
  ReplayStoreConfig,
} from "./types";

function isNotFound(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: unknown }).code === "ENOENT"
  );
}

function replayError(message: string, cause?: unknown): PipelineError {
  return new PipelineError({
    step: "replay",
    code: "REPLAY_MISS",
    message,
    retryable: false,
    cause,
  });
}

/**
 * Filesystem-backed record/replay store.
 *
 * In `off` mode every call goes live. In `record` mode calls go live and the
 * response is written. In `replay` mode a missing key throws REPLAY_MISS and
 * the live function is never called.
 */
export class ReplayStore {
  readonly mode: ReplayMode;
  readonly scope: ReplayScope;
  readonly dir: string;

  constructor(config: ReplayStoreConfig = {}) {
    this.mode = config.mode ?? "off";
    this.scope = config.scope ?? "all";
    this.dir = config.dir ?? "fixtures/replay";
  }

  shouldReplay(kind: ReplayKind): boolean {
    if (this.mode === "off") {
      return false;
    }
    if (this.scope === "all") {
      return true;
    }
    return kind !== "llm";
  }

  private filePath(key: string): string {
    return join(this.dir, "records", `${key}.json`);
  }

  private async read(key: string): Promise<ReplayRecord | null> {
    try {
      const raw = await readFile(this.filePath(key), "utf8");
      return JSON.parse(raw) as ReplayRecord;
    } catch (err) {
      if (isNotFound(err)) {
        return null;
      }
      throw new PipelineError({
        step: "replay",
        code: "INTERNAL",
        message: `Failed to read replay record ${key}: ${
          err instanceof Error ? err.message : String(err)
        }`,
        retryable: false,
        cause: err,
      });
    }
  }

  private async write(record: ReplayRecord): Promise<void> {
    const path = this.filePath(record.key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  }

  async run<T>(
    kind: ReplayKind,
    request: unknown,
    live: () => Promise<T>,
  ): Promise<T> {
    if (!this.shouldReplay(kind)) {
      return live();
    }

    const key = requestKey(kind, request);

    if (this.mode === "replay") {
      const record = await this.read(key);
      if (record === null) {
        throw replayError(`No replay record for ${kind} request ${key}`);
      }
      return record.response as T;
    }

    const response = await live();
    await this.write({
      kind,
      key,
      request,
      response,
      recordedAt: new Date().toISOString(),
    });
    return response;
  }
}

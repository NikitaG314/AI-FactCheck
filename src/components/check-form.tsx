"use client";

import {
  useSyncExternalStore,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Search,
} from "lucide-react";
import { ResultView } from "@/components/result-view";
import { parseSseFrame } from "@/lib/api/parse-sse";
import {
  errorPayloadSchema,
  parseCheckSseEvent,
  type CheckSseEvent,
} from "@/lib/api/sse-events";
import type { CuratedClaim } from "@/lib/replay/curated";
import type {
  Claim,
  ClaimResult,
  OverallResult,
} from "@/lib/pipeline/types";

const subscribeToHydration = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

const STEP_LABELS: Record<string, string> = {
  extract_claims: "Extract atomic claims",
  generate_queries: "Generate search queries",
  search: "Search and read sources",
  classify_evidence: "Classify evidence",
  explanation: "Write the explanation",
};

interface StepRow {
  step: string;
  status: "start" | "done";
  ms?: number;
}

type ClaimResultData = Extract<
  CheckSseEvent,
  { event: "claim_result" }
>["data"];

type ErrorData = Extract<CheckSseEvent, { event: "error" }>["data"];

interface CheckFormProps {
  replayMode: boolean;
  curated: CuratedClaim[];
  replayRecordedAt?: string | null;
}

function formatDate(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toISOString().slice(0, 10);
}

function upsertStep(rows: StepRow[], update: StepRow): StepRow[] {
  if (update.status === "start") {
    return [...rows, update];
  }

  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    if (row && row.step === update.step && row.status === "start") {
      const next = [...rows];
      next[index] = update;
      return next;
    }
  }

  return [...rows, update];
}

export function CheckForm({
  replayMode,
  curated,
  replayRecordedAt,
}: CheckFormProps) {
  const [inputMode, setInputMode] = useState<"text" | "url">("text");
  const [text, setText] = useState(replayMode ? (curated[0]?.claim ?? "") : "");
  const [url, setUrl] = useState("");
  const [selectedId, setSelectedId] = useState(
    replayMode ? (curated[0]?.id ?? "") : "",
  );
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    getClientSnapshot,
    getServerSnapshot,
  );
  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState<StepRow[]>([]);
  const [claims, setClaims] = useState<Claim[]>([]);
  const [results, setResults] = useState<Record<string, ClaimResultData>>({});
  const [overall, setOverall] = useState<OverallResult | null>(null);
  const [slug, setSlug] = useState<string | null>(null);
  const [error, setError] = useState<ErrorData | null>(null);

  const selectedClaim = curated.find((entry) => entry.id === selectedId);
  const inputText = replayMode ? (selectedClaim?.claim ?? "") : text;
  const trimmedLength = inputText.trim().length;
  const trimmedUrl = url.trim();
  const canSubmit = replayMode
    ? !running && selectedClaim !== undefined && trimmedLength >= 10
    : !running &&
      (inputMode === "text"
        ? trimmedLength >= 10 && trimmedLength <= 2000
        : trimmedUrl.startsWith("http://") || trimmedUrl.startsWith("https://"));

  const resultClaims: ClaimResult[] = claims
    .map((claim) => {
      const result = results[claim.id];
      if (!result) {
        return null;
      }

      return {
        claim,
        evidence: result.evidence,
        score: result.score,
        label: result.label,
        confidence: result.confidence,
        explanation: result.explanation,
        citationRejected: 0,
      };
    })
    .filter((value): value is ClaimResult => value !== null);

  function resetResults(): void {
    setSteps([]);
    setClaims([]);
    setResults({});
    setOverall(null);
    setSlug(null);
    setError(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }

    resetResults();
    setRunning(true);
    let sawTerminal = false;

    const handleEvent = (eventName: string, data: string): void => {
      const parsed = parseCheckSseEvent(eventName, data);
      if (!parsed) {
        return;
      }

      switch (parsed.event) {
        case "step":
          setSteps((previous) => upsertStep(previous, parsed.data));
          break;
        case "claims":
          setClaims(parsed.data.claims);
          break;
        case "claim_result":
          setResults((previous) => ({
            ...previous,
            [parsed.data.claimId]: parsed.data,
          }));
          break;
        case "done":
          sawTerminal = true;
          setOverall(parsed.data.overall);
          setSlug(parsed.data.slug);
          break;
        case "error":
          sawTerminal = true;
          setError(parsed.data);
          break;
      }
    };

    try {
      const requestBody =
        !replayMode && inputMode === "url"
          ? { url: trimmedUrl }
          : { text: inputText.trim() };

      const response = await fetch("/api/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        const parsed = errorPayloadSchema.safeParse(payload);
        setError(
          parsed.success
            ? parsed.data
            : {
                code: "INTERNAL",
                message: "The check could not be started.",
                retryable: false,
              },
        );
        return;
      }

      if (!response.body) {
        setError({
          code: "INTERNAL",
          message: "The browser could not read the progress stream.",
          retryable: false,
        });
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        let boundary = buffer.indexOf("\n\n");
        while (boundary !== -1) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const parsed = parseSseFrame(frame);
          if (parsed) {
            handleEvent(parsed.event, parsed.data);
          }
          boundary = buffer.indexOf("\n\n");
        }
      }

      if (buffer.trim().length > 0) {
        const parsed = parseSseFrame(buffer);
        if (parsed) {
          handleEvent(parsed.event, parsed.data);
        }
      }

      if (!sawTerminal) {
        setError({
          code: "INTERNAL",
          message: "The check ended before a result was received.",
          retryable: true,
        });
      }
    } catch {
      setError({
        code: "INTERNAL",
        message:
          "The connection to the check service was interrupted. Try again.",
        retryable: true,
      });
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      {replayMode && (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <h2 className="font-semibold">Replay mode</h2>
          <p className="mt-1">
            Results recorded on{" "}
            {replayRecordedAt ? formatDate(replayRecordedAt) : "an earlier date"}
            ; live web not queried.
          </p>
          <p className="mt-1">
            Replay mode accepts only the curated claims below. Free-text input
            is rejected so no unrecorded request reaches a provider.
          </p>
        </section>
      )}

      <form
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        data-hydrated={hydrated ? "true" : "false"}
        onSubmit={handleSubmit}
      >
        {replayMode ? (
          <div>
            <label
              className="block text-sm font-medium text-slate-800"
              htmlFor="curated-claim"
            >
              Curated claim
            </label>
            {curated.length === 0 ? (
              <p className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                No curated recordings are available. Add
                <code className="mx-1 rounded bg-amber-100 px-1">
                  fixtures/replay/index.json
                </code>
                and recorded responses to use replay mode.
              </p>
            ) : (
              <select
                className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                disabled={running}
                id="curated-claim"
                onChange={(event) => setSelectedId(event.target.value)}
                value={selectedId}
              >
                {curated.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.claim}
                  </option>
                ))}
              </select>
            )}
          </div>
        ) : (
          <div>
            <div
              aria-label="Input mode"
              className="mb-4 inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1"
              role="tablist"
            >
              {(["text", "url"] as const).map((mode) => (
                <button
                  aria-selected={inputMode === mode}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition ${
                    inputMode === mode
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                  disabled={running}
                  key={mode}
                  onClick={() => setInputMode(mode)}
                  role="tab"
                  type="button"
                >
                  {mode === "text" ? "Text" : "Article URL"}
                </button>
              ))}
            </div>

            {inputMode === "text" ? (
              <div>
                <label
                  className="block text-sm font-medium text-slate-800"
                  htmlFor="claim-text"
                >
                  Claim to check
                </label>
                <textarea
                  className="mt-2 w-full resize-y rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                  disabled={running}
                  id="claim-text"
                  maxLength={2000}
                  minLength={10}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="Paste a claim, for example: The economy grew by 2.1 percent last quarter."
                  required
                  rows={5}
                  value={text}
                />
                <p className="mt-1 text-xs text-slate-500">
                  {trimmedLength} / 2000 characters. Minimum 10.
                </p>
              </div>
            ) : (
              <div>
                <label
                  className="block text-sm font-medium text-slate-800"
                  htmlFor="claim-url"
                >
                  Article URL
                </label>
                <input
                  className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                  disabled={running}
                  id="claim-url"
                  maxLength={2048}
                  onChange={(event) => setUrl(event.target.value)}
                  placeholder="https://example.com/article"
                  required
                  type="url"
                  value={url}
                />
                <p className="mt-1 text-xs text-slate-500">
                  Public http or https article link. Main text is extracted up to 20,000 characters.
                </p>
              </div>
            )}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600"
            disabled={!canSubmit}
            type="submit"
          >
            {running ? (
              <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            ) : (
              <Search aria-hidden="true" className="h-4 w-4" />
            )}
            {running ? "Checking" : "Check claim"}
          </button>

          {!running && (overall !== null || error !== null) && (
            <button
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              onClick={resetResults}
              type="button"
            >
              <RotateCcw aria-hidden="true" className="h-4 w-4" />
              Check another claim
            </button>
          )}
        </div>
      </form>

      {error && (
        <div
          className="flex gap-3 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900"
          role="alert"
        >
          <AlertCircle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">{error.code}</p>
            <p>{error.message}</p>
            {error.retryable && <p className="mt-1">This may be temporary.</p>}
          </div>
        </div>
      )}

      {(running || steps.length > 0) && (
        <section
          aria-live="polite"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
        >
          <h2 className="text-sm font-semibold text-slate-900">Progress</h2>
          {steps.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">Starting the check.</p>
          ) : (
            <ol className="mt-3 space-y-2">
              {steps.map((row, index) => (
                <li
                  className="flex items-center gap-2 text-sm text-slate-700"
                  key={`${row.step}-${index}`}
                >
                  {row.status === "start" ? (
                    <Loader2
                      aria-hidden="true"
                      className="h-4 w-4 animate-spin text-blue-700"
                    />
                  ) : (
                    <CheckCircle2
                      aria-hidden="true"
                      className="h-4 w-4 text-emerald-600"
                    />
                  )}
                  <span>{STEP_LABELS[row.step] ?? row.step}</span>
                  {row.ms !== undefined && (
                    <span className="text-xs text-slate-400">{row.ms} ms</span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {claims.length > 0 && (
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-sm font-semibold text-slate-900">
            Extracted claims
          </h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
            {claims.map((claim) => (
              <li key={claim.id}>
                {claim.text}
                {!claim.checkable && (
                  <span className="ml-2 text-xs text-slate-500">
                    not scored
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {overall && (
        <section aria-live="polite">
          <ResultView claims={resultClaims} overall={overall} slug={slug ?? undefined} />
        </section>
      )}
    </div>
  );
}

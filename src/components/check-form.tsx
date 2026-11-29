"use client";

import {
  useSyncExternalStore,
  useState,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  Loader2,
  RotateCcw,
  Search,
} from "lucide-react";
import { ResultView } from "@/components/result-view";
import {
  LLM_PROVIDERS,
  type LlmProviderName,
} from "@/lib/api/check-request";
import { parseSseFrame } from "@/lib/api/parse-sse";
import {
  errorPayloadSchema,
  parseCheckSseEvent,
  type CheckSseEvent,
} from "@/lib/api/sse-events";
import { UI_TEXT, type UiLang } from "@/lib/i18n";
import type { CuratedClaim } from "@/lib/replay/curated";
import type {
  Claim,
  ClaimResult,
  OverallResult,
} from "@/lib/pipeline/types";

const subscribeToHydration = () => () => {};
const getClientSnapshot = () => true;
const getServerSnapshot = () => false;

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
  lang?: UiLang;
  defaultLlmProvider?: LlmProviderName;
  modelOptions?: string[];
}

const DEFAULT_MODEL_OPTION = "__default__";
const CUSTOM_MODEL_OPTION = "__custom__";

const PROVIDER_LABELS: Record<LlmProviderName, string> = {
  openrouter: "OpenRouter",
  anthropic: "Anthropic",
  openai: "OpenAI",
  groq: "Groq",
};

const DIRECT_PROVIDER_MODELS: Record<
  Exclude<LlmProviderName, "openrouter">,
  string[]
> = {
  anthropic: [
    "claude-haiku-5-5",
    "claude-sonnet-5-5",
    "claude-opus-5-5",
    "claude-fable-5-2",
    "claude-3-5-haiku-latest",
  ],
  openai: [
    "gpt-5.4-mini",
    "gpt-5.4",
    "gpt-5.4-pro",
    "gpt-5.5",
    "gpt-5.5-pro",
    "gpt-5.6-luna",
    "gpt-5.6-terra",
    "gpt-5.6-sol",
    "gpt-6-sol",
    "gpt-6.1-sol",
    "gpt-6-astra",
  ],
  groq: [
    "openai/gpt-oss-20b",
    "openai/gpt-oss-120b",
    "openai/gpt-oss-safeguard-20b",
    "qwen/qwen3.8-27b",
  ],
};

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
  lang = "en",
  defaultLlmProvider = "openrouter",
  modelOptions = [],
}: CheckFormProps) {
  const t = UI_TEXT[lang];
  const [inputMode, setInputMode] = useState<"text" | "url">("text");
  const [text, setText] = useState(replayMode ? (curated[0]?.claim ?? "") : "");
  const [url, setUrl] = useState("");
  const [selectedId, setSelectedId] = useState(
    replayMode ? (curated[0]?.id ?? "") : "",
  );
  const [llmProvider, setLlmProvider] =
    useState<LlmProviderName>(defaultLlmProvider);
  const [selectedModel, setSelectedModel] = useState(DEFAULT_MODEL_OPTION);
  const [customModel, setCustomModel] = useState("");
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
  const trimmedCustomModel = customModel.trim();
  const activeModelOptions =
    llmProvider === "openrouter"
      ? modelOptions
      : DIRECT_PROVIDER_MODELS[llmProvider];
  const resolvedModel =
    selectedModel === CUSTOM_MODEL_OPTION
      ? trimmedCustomModel || undefined
      : selectedModel === DEFAULT_MODEL_OPTION
        ? undefined
        : selectedModel;
  const customModelValid =
    selectedModel !== CUSTOM_MODEL_OPTION || trimmedCustomModel.length > 0;
  const canSubmit = replayMode
    ? !running && selectedClaim !== undefined && trimmedLength >= 10
    : !running &&
      customModelValid &&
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
      const baseBody =
        !replayMode && inputMode === "url"
          ? { url: trimmedUrl }
          : { text: inputText.trim() };
      const requestBody = replayMode
        ? baseBody
        : {
            ...baseBody,
            llmProvider,
            ...(resolvedModel ? { llmModel: resolvedModel } : {}),
          };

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
                message: t.errStart,
                retryable: false,
              },
        );
        return;
      }

      if (!response.body) {
        setError({
          code: "INTERNAL",
          message: t.errStream,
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
          message: t.errIncomplete,
          retryable: true,
        });
      }
    } catch {
      setError({
        code: "INTERNAL",
        message: t.errInterrupted,
        retryable: true,
      });
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      {replayMode && (
        <section className="rounded-2xl border border-amber-300/80 bg-amber-50/80 p-4 text-sm text-amber-950">
          <h2 className="font-semibold">{t.replayTitle}</h2>
          <p className="mt-1">
            {t.replayRecordedOn}{" "}
            {replayRecordedAt ? formatDate(replayRecordedAt) : t.replayEarlierDate}
            {t.replayNotQueried}
          </p>
          <p className="mt-1 text-amber-900/85">{t.replayOnlyCurated}</p>
        </section>
      )}

      {/* Double-Bezel input enclosure */}
      <div className="rounded-[1.75rem] bg-stone-200/60 p-1.5 ring-1 ring-stone-900/5">
        <form
          className="rounded-[calc(1.75rem-0.375rem)] bg-white p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_10px_rgba(20,22,25,0.04)]"
          data-hydrated={hydrated ? "true" : "false"}
          onSubmit={handleSubmit}
        >
          {replayMode ? (
            <div>
              <label
                className="block text-sm font-semibold text-stone-800"
                htmlFor="curated-claim"
              >
                {t.curatedLabel}
              </label>
              {curated.length === 0 ? (
                <p className="mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  {t.noCurated}{" "}
                  <code className="mx-1 rounded bg-amber-100 px-1 font-mono-code text-xs">
                    fixtures/replay/index.json
                  </code>{" "}
                  {t.noCuratedSuffix}
                </p>
              ) : (
                <select
                  className="mt-2 w-full rounded-xl border border-stone-200 bg-stone-50/60 px-3.5 py-2.5 text-sm text-stone-900 transition-colors focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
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
                className="mb-5 inline-flex rounded-full border border-stone-200 bg-stone-100/90 p-1"
                role="tablist"
              >
                {(["text", "url"] as const).map((mode) => (
                  <button
                    aria-selected={inputMode === mode}
                    className={`rounded-full px-4 py-1.5 text-xs font-semibold transition-all duration-200 ease-fluid active:scale-[0.97] ${
                      inputMode === mode
                        ? "bg-white text-stone-950 shadow-[0_1px_2px_rgba(20,22,25,0.08)]"
                        : "text-stone-600 hover:text-stone-950"
                    }`}
                    disabled={running}
                    key={mode}
                    onClick={() => setInputMode(mode)}
                    role="tab"
                    type="button"
                  >
                    {mode === "text" ? t.tabText : t.tabUrl}
                  </button>
                ))}
              </div>

              {inputMode === "text" ? (
                <div>
                  <label
                    className="block text-sm font-semibold text-stone-800"
                    htmlFor="claim-text"
                  >
                    {t.claimLabel}
                  </label>
                  <textarea
                    className="mt-2 w-full resize-y rounded-2xl border border-stone-200 bg-stone-50/50 px-4 py-3 text-sm leading-relaxed text-stone-900 transition-colors placeholder:text-stone-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                    disabled={running}
                    id="claim-text"
                    maxLength={2000}
                    minLength={10}
                    onChange={(event) => setText(event.target.value)}
                    placeholder={t.claimPlaceholder}
                    required
                    rows={4}
                    value={text}
                  />
                  <p className="mt-1.5 font-mono-code text-[11px] text-stone-400 tabular-nums">
                    {trimmedLength} / {t.claimCounter}
                  </p>
                </div>
              ) : (
                <div>
                  <label
                    className="block text-sm font-semibold text-stone-800"
                    htmlFor="claim-url"
                  >
                    {t.urlLabel}
                  </label>
                  <input
                    className="mt-2 w-full rounded-2xl border border-stone-200 bg-stone-50/50 px-4 py-3 text-sm text-stone-900 transition-colors placeholder:text-stone-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                    disabled={running}
                    id="claim-url"
                    maxLength={2048}
                    onChange={(event) => setUrl(event.target.value)}
                    placeholder="https://example.com/article"
                    required
                    type="url"
                    value={url}
                  />
                  <p className="mt-1.5 text-xs text-stone-500">{t.urlHelp}</p>
                </div>
              )}

              <div className="mt-4 grid gap-3 border-t border-stone-100 pt-4 sm:grid-cols-2">
                <div>
                  <label
                    className="block text-xs font-semibold text-stone-700"
                    htmlFor="llm-provider"
                  >
                    {t.llmProviderLabel}
                  </label>
                  <select
                    className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/60 px-3 py-2 text-xs text-stone-900 transition-colors focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                    disabled={running}
                    id="llm-provider"
                    onChange={(event) => {
                      setLlmProvider(event.target.value as LlmProviderName);
                      setSelectedModel(DEFAULT_MODEL_OPTION);
                      setCustomModel("");
                    }}
                    value={llmProvider}
                  >
                    {LLM_PROVIDERS.map((provider) => (
                      <option key={provider} value={provider}>
                        {PROVIDER_LABELS[provider]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    className="block text-xs font-semibold text-stone-700"
                    htmlFor="llm-model"
                  >
                    {t.llmModelLabel}
                  </label>
                  <select
                    className="mt-1.5 w-full rounded-xl border border-stone-200 bg-stone-50/60 px-3 py-2 font-mono-code text-xs text-stone-900 transition-colors focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                    disabled={running}
                    id="llm-model"
                    onChange={(event) => setSelectedModel(event.target.value)}
                    value={selectedModel}
                  >
                    <option value={DEFAULT_MODEL_OPTION}>
                      {t.llmModelDefault}
                    </option>
                    {activeModelOptions.map((model) => (
                      <option key={model} value={model}>
                        {model}
                      </option>
                    ))}
                    <option value={CUSTOM_MODEL_OPTION}>
                      {t.llmModelCustomOption}
                    </option>
                  </select>
                  {selectedModel === CUSTOM_MODEL_OPTION && (
                    <input
                      aria-label={t.llmModelCustomOption}
                      className="mt-2 w-full rounded-xl border border-stone-200 bg-stone-50/60 px-3 py-2 font-mono-code text-xs text-stone-900 transition-colors placeholder:text-stone-400 focus:border-blue-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                      disabled={running}
                      maxLength={120}
                      onChange={(event) => setCustomModel(event.target.value)}
                      placeholder={t.llmModelCustomPlaceholder}
                      required
                      type="text"
                      value={customModel}
                    />
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button
              className="group inline-flex items-center gap-2.5 rounded-full bg-stone-950 py-2 pl-5 pr-2 text-sm font-semibold text-white shadow-[0_2px_8px_rgba(20,22,25,0.16)] transition-all duration-200 ease-fluid hover:bg-stone-800 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-stone-300 disabled:text-stone-500 disabled:shadow-none"
              disabled={!canSubmit}
              type="submit"
            >
              <span>{running ? t.submitChecking : t.submitCheck}</span>
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/15 transition-transform duration-200 ease-fluid group-hover:translate-x-0.5 group-hover:-translate-y-0.5">
                {running ? (
                  <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
                )}
              </span>
            </button>

            {!running && (overall !== null || error !== null) && (
              <button
                className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-white px-4 py-2 text-sm font-medium text-stone-700 transition-all duration-200 ease-fluid hover:bg-stone-50 active:scale-[0.98]"
                onClick={resetResults}
                type="button"
              >
                <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
                {t.checkAnother}
              </button>
            )}
          </div>
        </form>
      </div>

      {error && (
        <div
          className="animate-enter flex gap-3 rounded-2xl border border-rose-200 bg-rose-50/90 p-4 text-sm text-rose-950"
          role="alert"
        >
          <AlertCircle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <div>
            <p className="font-mono-code text-xs font-semibold uppercase tracking-wide">
              {error.code}
            </p>
            <p className="mt-0.5">{error.message}</p>
            {error.retryable && <p className="mt-1 text-rose-800">{t.temporaryError}</p>}
          </div>
        </div>
      )}

      {(running || steps.length > 0) && (
        <section
          aria-live="polite"
          className="animate-enter rounded-2xl border border-stone-200/90 bg-white p-5 shadow-[0_1px_4px_rgba(20,22,25,0.03)]"
        >
          <div className="flex items-center gap-2">
            <Search aria-hidden="true" className="h-4 w-4 text-stone-400" />
            <h2 className="font-mono-code text-xs font-semibold uppercase tracking-wider text-stone-500">
              {t.progressTitle}
            </h2>
          </div>
          {steps.length === 0 ? (
            <p className="mt-2.5 text-sm text-stone-500">{t.progressStarting}</p>
          ) : (
            <ol className="mt-3 space-y-2">
              {steps.map((row, index) => (
                <li
                  className="flex items-center justify-between gap-2 text-sm text-stone-700"
                  key={`${row.step}-${index}`}
                >
                  <span className="flex items-center gap-2.5">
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
                    <span>{t.steps[row.step] ?? row.step}</span>
                  </span>
                  {row.ms !== undefined && (
                    <span className="font-mono-code text-xs text-stone-400 tabular-nums">
                      {row.ms} ms
                    </span>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      )}

      {claims.length > 0 && (
        <section className="animate-enter rounded-2xl border border-stone-200/90 bg-white p-5 shadow-[0_1px_4px_rgba(20,22,25,0.03)]">
          <h2 className="font-mono-code text-xs font-semibold uppercase tracking-wider text-stone-500">
            {t.extractedClaims}
          </h2>
          <ul className="mt-3 space-y-2 text-sm text-stone-700">
            {claims.map((claim, idx) => (
              <li className="flex items-start gap-2.5" key={claim.id}>
                <span className="mt-0.5 font-mono-code text-xs text-stone-400 tabular-nums">
                  {String(idx + 1).padStart(2, "0")}
                </span>
                <span>
                  {claim.text}
                  {!claim.checkable && (
                    <span className="ml-2 rounded-full bg-stone-100 px-2 py-0.5 text-xs text-stone-500">
                      {t.notScoredShort}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {overall && (
        <section aria-live="polite" className="animate-enter">
          <ResultView
            claims={resultClaims}
            lang={lang}
            overall={overall}
            slug={slug ?? undefined}
          />
        </section>
      )}
    </div>
  );
}

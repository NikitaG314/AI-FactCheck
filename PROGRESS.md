# Project Progress

Single tracking file for completed and remaining work per `AGENTS.md` rule 17.

## Completed

### M0. Foundation
- **0.1**: Scaffolded Next.js (App Router, TypeScript strict), Tailwind CSS v4, ESLint 9, Vitest, and pnpm scripts in `package.json`.
- **0.2**: Implemented `src/lib/env.ts` with Zod validation and `.env.example`.
- **0.3**: Implemented Drizzle schema (`src/db/schema.ts`), typed client (`src/db/client.ts`), `drizzle.config.ts`, and generated initial migration.
- **0.4**: Implemented `src/lib/trace.ts` and `src/lib/errors.ts` with unit tests (`src/lib/trace.test.ts`, `src/lib/errors.test.ts`).
- **0.5**: Bootstrapped Python tooling with `uv` (`pyproject.toml`, `.python-version`, `uv.lock`), implemented `scripts/check_no_emoji.py` and `scripts/test_check_no_emoji.py` (16 pytest tests passing), and `ruff` checks passing.
- **0.6**: Created `Dockerfile` (multi-stage: `base`, `deps`, `dev`, `tools`, `build`, `runner`), `.dockerignore`, and `src/app/api/health/route.ts`.
- **0.7**: Created `docker-compose.yml` (`db`, `app`, `app-dev`, `tools`, `evals`).
- **0.8**: Created `.github/workflows/ci.yml` running lint, typecheck, tests, emoji check, ruff, pytest inside `tools` container, plus `docker build` and `docker compose config`.
- **M0 verification** (all acceptance criteria checked):
  - `docker compose config --quiet` passes.
  - `docker build -t factcheck-ai .` passes.
  - `docker compose up -d db app`: `app` reaches `healthy`; `GET /api/health` returns `{"status":"ok","db":"ok"}`.
  - Container runs as uid `1001` (`nextjs`); image contains no `.env`, `.env.local`, or `.env.production`.
  - `docker compose run --rm tools pnpm test`: 233 tests pass.
  - `docker compose run --rm tools uv run pytest`: 16 tests pass.
  - `pnpm db:migrate` ran on Compose Postgres when the `app` container started (migrations run on start).

### Operations
- **Runbook**: `RUNBOOK.md` documents prerequisites, built-app start/stop, dev mode, database-only mode, tests, replay mode, and troubleshooting.

### M1. LLM layer
- **1.1**: `src/lib/llm/types.ts` defines the `LLMProvider` interface (`generateObject`, `supportsVision`, `name`), role types, prompt parts, usage, and result shapes.
- **1.2**: `src/lib/llm/openrouter.ts` implements `OpenRouterProvider` over the Vercel AI SDK with Zod schemas, vision messages, usage capture, and OpenRouter-reported cost with local price-table fallback.
- **1.3**: `src/lib/llm/config.ts` maps roles to ordered model lists from env; `generateStructuredObject` in `src/lib/llm/index.ts` adds one schema retry and model failover on 429/5xx/timeout.
- **1.4**: `src/lib/llm/stubs/` contains anthropic, openai, groq stubs throwing `ProviderNotImplementedError`; registry selects provider from `LLM_PROVIDER`.
- **1.5**: `src/lib/llm/pricing.ts` local price table plus `:free` handling and fallback estimate.
- **1.2 update**: Migrated `OpenRouterProvider` from deprecated `generateObject` to `generateText` with `Output.object`; one OpenRouter client is reused per provider and SDK-internal retries are disabled because `src/lib/llm/index.ts` owns retry and failover.
- **1.5 update**: Default role models are `openrouter/free`; the free router is treated as $0 in the local cost estimator.
- **Privacy update**: Data collection stays denied; zero-data-retention is requested only for non-free models because free endpoints do not offer it and reject the request otherwise.
- **Config fix**: `getRoleModels` defaults use the valid `openrouter/free` slug (matching `.env.example` and `env.ts`); the previous `openrouter/...: free` string was invalid. `isFreeModel` is module-internal again, and the OpenRouter image prompt branch is a single `messages` entry.
- **Simplification pass**: removed dead `traceStep`, `createReplayStore`, `resetReplayStore`, `tierWeight`, and the redundant `TIER_WEIGHTS` re-export; collapsed duplicated source-fallback logic in `retrieve.ts`, provider setup in `search/index.ts`, export links on the result page, and the OpenRouter cost-metadata cast; removed one-line wrappers and redundant checks in `result-view.tsx` and `fetch/extract.ts`.
- **Model failover**: default role lists are `openrouter/free` (free first), then the cheap paid fallbacks `google/gemini-2.5-flash-lite` and `mistralai/mistral-nemo`. Live probe showed every free model except Google's was blocked for this account by its data policy, and Google's free tier returned 429, so free-only failover could not work. Paid fallbacks cost roughly $0.003 per check, under the $0.25 per-check budget. A gateway 403/404 (model refused for the account) now moves to the next model instead of aborting the check. Prices for both fallbacks added to the local estimate table.
- **UI performance**: `CheckForm` uses `useSyncExternalStore` for its hydration flag instead of setting state in an effect, avoiding a cascading render.
- **Explanation retry**: `generateExplanation` now retries once with the exact citation rule that failed instead of aborting the claim on the first invalid explanation. A live run hit this: the model wrote one sentence without an evidence ID and the whole check failed with `LLM_FAILED`. Covered by a new unit test.
- **Verification**: `pnpm lint`, `pnpm typecheck`, `pnpm test` (237 tests), and `pnpm check:emoji` all pass. Live end-to-end run in the built container completed a check in about 13 s for $0.00074, using `google/gemini-2.5-flash-lite` after `openrouter/free` returned 429.

### M2. Search and fetch
- **2.1**: `src/lib/security/ssrf.ts` implements `safeFetch` with scheme/credential checks, IPv4 and IPv6 private/reserved range blocking, loose IPv4 parsing (decimal/hex/octal), DNS resolution checks, pinned-IP requests, redirect revalidation, timeout, size cap, and content-type limits. Tests cover private IPv4/IPv6, decimal/hex encodings, DNS rebinding, redirects to private IPs, and allowed public fetches.
- **2.2**: `src/lib/search/` provides the `SearchProvider` interface plus Tavily, Serper, and Exa clients. Each has an 8 s timeout, Zod-validated responses, and isolated failures. `searchAll` runs providers in parallel and only fails when every provider fails.
- **2.3**: `src/lib/search/merge.ts` canonicalizes URLs, deduplicates by canonical URL, merges with reciprocal rank fusion, resolves registrable domains with `tldts`, and selects up to 6 results with at most 1 per domain.
- **2.4**: `src/lib/fetch/extract.ts` uses Mozilla Readability with linkedom, extracts title/byline/published date, falls back to tag stripping, and caps text at 20,000 characters. `src/lib/fetch/passages.ts` splits text into ~1,000-character chunks, ranks by lexical overlap, and selects at most 3 passages / ~4,000 characters.
- **2.5**: `data/source-tiers.json` plus `src/lib/sources/tiers.ts` resolve static domains, TLD rules, unknown domains to T4, and cap LLM promotion at T3.
- **Pinned lookup fix**: the `lookup` callback in `safeFetch`'s transport returned a single address, but Node 22/24 asks with `all: true` and expects an array, so every request failed with `ERR_INVALID_IP_ADDRESS` and the pipeline silently fell back to search snippets for all sources (`fullText: 0` in the live trace). The callback now handles both forms, `defaultTransport` is exported, and a regression test drives it against a local server. A live trace after the fix shows `fullText: 3` of 6.
- **2.6**: `src/lib/replay/` implements off/record/replay modes, `all` and `search_fetch` scopes, canonical sha256 keys, filesystem records, REPLAY_MISS errors, and wrappers for LLM, search, and page-passage boundaries. Tests cover record/replay determinism, missing keys, blocked live calls, and scope behavior.
- **Dependencies added**: `@mozilla/readability` and `linkedom` for article extraction, `tldts` for registrable domains, and `@types/mozilla__readability` for types. No built-in alternatives cover these requirements.

### M3. Pipeline core (text input only)
- **3.1**: Prompts in `src/lib/pipeline/prompts/`; `extract-claims.ts` enforces at most 5 claims, atomic claim IDs, centrality 1-3, and reasons for non-checkable claims.
- **3.2**: `queries.ts` generates 2-4 unique neutral, adversarial, and primary-source queries per claim.
- **3.3**: `retrieve.ts` composes search, RRF merge, diverse-domain selection, SSRF-safe fetch, readability extraction, passage selection, tier resolution, and snippet fallback when fetching fails.
- **3.4**: `classify-evidence.ts` sends delimited untrusted passages to the fast role and validates stance/directness/quote/rationale with Zod.
- **3.5**: `verify-citations.ts` normalizes whitespace and typographic quotes, drops non-verbatim quotes, keeps neutral empty quotes, and reports the rejected count.
- **3.6**: `scoring-config.ts` and `score.ts` implement the architecture formula with tier/directness weights, domain independence, syndicated-quote collapse, label thresholds, and confidence rules. Tests cover sufficiency, stance, weights, independence, boundaries, and confidence.
- **3.7**: `verdict.ts` generates explanations with the strong role and rejects unknown evidence IDs, missing per-sentence citations, and explanations over 120 words.
- **3.8**: `run.ts` orchestrates extraction, per-claim parallelism, retrieval, classification, citation verification, scoring, explanation, aggregation, tracing, events, and the per-check cost cap. An end-to-end test uses mocked LLM/search/fetch, including budget abort and fabricated-quote rejection.
- **Verification**: `pnpm lint`, `pnpm typecheck`, `pnpm test` (187 tests), and `pnpm check:emoji` all pass.

### M5. Additional inputs (image ingest skipped per user request)
- **5.1**: `src/lib/pipeline/ingest/url.ts` + `src/lib/pipeline/ingest/index.ts` implement URL ingest via `safeFetch` and `extractMainContent` (20,000 char cap, publish-date extraction, `FETCH_BLOCKED` propagation). `src/lib/api/check-request.ts`, `src/app/api/check/route.ts`, and `src/components/check-form.tsx` support Text and Article URL tabs.
- **5.3**: `src/lib/pipeline/ingest/language.ts` enforces the English-only gate (`LANGUAGE_UNSUPPORTED`). Unit tests in `src/lib/pipeline/ingest/ingest.test.ts` and `src/lib/api/check-request.test.ts`.

### M6. Evaluation
- **6.1**: `evals/loader.ts` + `evals/dataset/dev.jsonl` and `evals/dataset/test.jsonl` with strict Zod validation.
- **6.2**: `evals/run.ts` + `evals/configs/baseline.json` (`pnpm eval`) with concurrency cap, replay cache support, git/config/dataset hashes, and JSON + Markdown reports.
- **6.3**: `evals/metrics.ts` computes 3-class accuracy, macro-F1, confusion matrix, false-support rate, abstain precision, citation validity, p50/p95 latency, median/p95 cost, and confidence calibration.
- **6.4**: `evals/gate.ts` (`pnpm eval:gate`) enforces macro-F1 and false-support regression thresholds. Unit tests in `evals/evals.test.ts`.
- **6.6**: `scripts/generate-replay-fixtures.ts` generated 5 curated replay fixtures in `fixtures/replay/` (`index.json` + `records/*.json`), fixed `createSearchProviders` in `src/lib/search/index.ts` for keyless `REPLAY_MODE=replay`, and `src/lib/replay/curated-e2e.test.ts` verifies deterministic replay with zero network calls.

### M7. Hardening and release
- **7.1**: `src/lib/pipeline/injection-adversarial.test.ts` verifies prompt-injection delimiting and fabricated-quote rejection.
- **7.2**: `src/lib/security/concurrency-load.test.ts` verifies 10 simultaneous submissions under max-3 concurrency (`BUSY`) and consistent budget tracking.
- **7.3**: `README.md` with Mermaid architecture diagram, one-command `docker compose up` and keyless `REPLAY_MODE=replay docker compose up` instructions, `.env` keys, eval commands, and limitations.
- **7.4**: Footer disclaimer present on all pages via `src/app/layout.tsx`.
- **7.5**: 3 standalone HTML samples exported to `docs/samples/`.
- **Scoring & tier update**: Added consensus-aware sufficiency threshold (`D >= 3`, `agree >= 0.8`, `W >= 0.70`) in `scoring-config.ts` and `score.ts`, expanded `data/source-tiers.json` with established outlets/official domains, and updated `docs/architecture.md` and `src/app/how-it-works/page.tsx`.
- **Russian language support**: Updated `src/lib/pipeline/ingest/language.ts` to accept English and Russian, updated Unicode tokenization (`/[^\p{L}\p{N}]+/u`) in `passages.ts` and `score.ts`, and updated pipeline prompts to preserve input language. Added EN/RU UI dictionary (`src/lib/i18n.ts`), header language toggle (`src/components/lang-toggle.tsx`), and full RU support across all pages including `/how-it-works`.
- **Security & code hardening**: Added `safeHttpUrl` guard in `ResultView` links, moved concurrency gate ahead of `ingestInput` in `POST /api/check`, added `CSP` and `nosniff` headers on `/api/c/[slug]/export`, restored `data_collection: "deny"` / `zdr: true` for non-free OpenRouter models, and truncated URL article text outside `<h1>` on `/c/[slug]`.
- **UI LLM provider & model selection**: Extended `parseCheckRequest` (`src/lib/api/check-request.ts`) with optional `llmProvider` (`openrouter | anthropic | openai | groq`) and `llmModel` overrides; wired `POST /api/check` (`src/app/api/check/route.ts`) to apply them when not in replay mode; added provider and model (preset + custom slug) controls to `CheckForm` (`src/components/check-form.tsx`, `src/app/page.tsx`, `src/lib/i18n.ts`, `src/lib/llm/pricing.ts`), hidden in replay mode, with unit tests in `src/lib/api/check-request.test.ts`.
- **Direct LLM providers**: Implemented `AnthropicProvider`, `OpenAIProvider`, and `GroqProvider` (`src/lib/llm/direct.ts`) sharing `generateWithAiSdk` (`src/lib/llm/ai-sdk.ts`) over `@ai-sdk/anthropic`, `@ai-sdk/openai`, and `@ai-sdk/groq`; removed `src/lib/llm/stubs/`, updated `getLLMProvider` (`src/lib/llm/config.ts`), set direct-provider defaults (`gpt-5.4-mini`, `openai/gpt-oss-20b`, `claude-3-5-haiku-latest`) and expanded UI model lists in `CheckForm` (`anthropic`, `openai`, `groq`), replaced deprecated OpenRouter slugs in `MODEL_PRICE_TABLE` (`src/lib/llm/pricing.ts`) with live OpenRouter models/prices, added Russian/English rationale instruction to `CLASSIFY_EVIDENCE_SYSTEM` (`src/lib/pipeline/prompts/classify-evidence.ts`), and updated `llm.test.ts`, `pricing.test.ts`, and pipeline tests.

- **Security & GitHub prep**: Added `X-Content-Type-Options`, `X-Frame-Options`, and `Referrer-Policy` headers in `next.config.ts`, updated `.env.example` direct-provider key comments, updated `README.md` with direct-provider env vars and UI selection, cleaned `.gitignore` (and untracked `tsconfig.tsbuildinfo`), pinned `now` to `item.recordedAt` in `src/lib/replay/curated-e2e.test.ts` so replay CI tests are date-independent, and verified no secrets in git history or tracked files.

## Remaining

- **5.2**: Image ingest via `vision` role (skipped per user request).
- **6.5**: Running live E1-E6 model/provider comparison sweeps (requires live API keys and budget).
- **7.5 (video/screenshots)**: 60-90 second screen recording and browser screenshots (requires manual capture).

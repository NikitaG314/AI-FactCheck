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

### M1. LLM layer
- **1.1**: `src/lib/llm/types.ts` defines the `LLMProvider` interface (`generateObject`, `supportsVision`, `name`), role types, prompt parts, usage, and result shapes.
- **1.2**: `src/lib/llm/openrouter.ts` implements `OpenRouterProvider` over the Vercel AI SDK with Zod schemas, vision messages, usage capture, and OpenRouter-reported cost with local price-table fallback.
- **1.3**: `src/lib/llm/config.ts` maps roles to ordered model lists from env; `generateStructuredObject` in `src/lib/llm/index.ts` adds one schema retry and model failover on 429/5xx/timeout.
- **1.4**: `src/lib/llm/stubs/` contains anthropic, openai, groq stubs throwing `ProviderNotImplementedError`; registry selects provider from `LLM_PROVIDER`.
- **1.5**: `src/lib/llm/pricing.ts` local price table plus `:free` handling and fallback estimate.
- **Verification**: `pnpm lint`, `pnpm typecheck`, `pnpm test` (22 tests), and `pnpm check:emoji` all pass.

### M2. Search and fetch
- **2.1**: `src/lib/security/ssrf.ts` implements `safeFetch` with scheme/credential checks, IPv4 and IPv6 private/reserved range blocking, loose IPv4 parsing (decimal/hex/octal), DNS resolution checks, pinned-IP requests, redirect revalidation, timeout, size cap, and content-type limits. Tests cover private IPv4/IPv6, decimal/hex encodings, DNS rebinding, redirects to private IPs, and allowed public fetches.
- **2.2**: `src/lib/search/` provides the `SearchProvider` interface plus Tavily, Serper, and Exa clients. Each has an 8 s timeout, Zod-validated responses, and isolated failures. `searchAll` runs providers in parallel and only fails when every provider fails.
- **2.3**: `src/lib/search/merge.ts` canonicalizes URLs, deduplicates by canonical URL, merges with reciprocal rank fusion, resolves registrable domains with `tldts`, and selects up to 6 results with at most 1 per domain.
- **2.4**: `src/lib/fetch/extract.ts` uses Mozilla Readability with linkedom, extracts title/byline/published date, falls back to tag stripping, and caps text at 20,000 characters. `src/lib/fetch/passages.ts` splits text into ~1,000-character chunks, ranks by lexical overlap, and selects at most 3 passages / ~4,000 characters.
- **2.5**: `data/source-tiers.json` plus `src/lib/sources/tiers.ts` resolve static domains, TLD rules, unknown domains to T4, and cap LLM promotion at T3.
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

## Remaining

- **M0 Verification**: Verify `docker compose config` and `docker build -t factcheck-ai .` (if Docker daemon is running).
- **M4. API, persistence, UI**: Tasks 4.1 - 4.9 (`POST /api/check` SSE, persistence/slugs, budget/concurrency guards, UI, `/c/[slug]`, `/how-it-works`, Playwright smoke test, replay mode UI).
- **M5. Additional inputs**: Tasks 5.1 - 5.3 (URL ingest, Image ingest, English-only gate).
- **M6. Evaluation**: Tasks 6.1 - 6.6 (dataset loader, `evals/run.ts`, metrics, regression gate, E1-E6 experiments, curated replay fixtures).
- **M7. Hardening and release**: Tasks 7.1 - 7.5 (injection test pages, concurrency test, README, footer disclaimer, portfolio package).

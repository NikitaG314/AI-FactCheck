# Tasks: factcheck-ai (v1)

Work in order. Do not start a milestone before the previous one passes its acceptance criteria. Each task: implement, test, run `pnpm lint && pnpm typecheck && pnpm test`.

## M0. Foundation

| # | Task | Acceptance criteria |
|---|------|---------------------|
| 0.1 | Scaffold Next.js (App Router, TS strict), Tailwind, shadcn/ui, Vitest, ESLint, pnpm scripts from AGENTS.md | `pnpm dev`, `lint`, `typecheck`, `test` all run |
| 0.2 | `src/lib/env.ts` with Zod validation of all env vars; `.env.example` | App fails fast with readable error on missing required vars |
| 0.3 | Drizzle with standard Postgres driver (`postgres`) and `DATABASE_URL`: schema from architecture.md section 5, first migration | `pnpm db:migrate` creates tables on Compose Postgres; typed client exported |
| 0.4 | `src/lib/trace.ts` | Step wrapper records duration, tokens, cost; unit tested |
| 0.5 | Python tooling bootstrap with uv: `pyproject.toml`, `.python-version`, `uv.lock`, ruff and pytest as dev dependencies, `scripts/check_no_emoji.py` (scans tracked text files, exits non-zero on any emoji or pictograph) with pytest tests, `pnpm check:emoji` script | `uv run pytest` and `uv run ruff check .` pass; `pnpm check:emoji` fails on a file containing an emoji and passes on clean tree |
| 0.6 | `Dockerfile` (stages: base, deps, dev, tools, build, runner), `.dockerignore`, `/api/health` endpoint | `docker build -t factcheck-ai .` passes; container runs as non-root; `HEALTHCHECK` reports healthy; no secrets in image layers |
| 0.7 | `docker-compose.yml` with services `db`, `app`, profiles `dev`, `tools`, `evals`; `.env.example` with local values; migrations run on `app` start | `docker compose up` serves the app at `localhost:3000`; `docker compose run --rm tools pnpm test` and `docker compose run --rm tools uv run pytest` pass; `docker compose down -v` resets state |
| 0.8 | CI (GitHub Actions): inside `tools` container run `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm check:emoji`, `uv sync`, `uv run ruff check .`, `uv run pytest`; then `docker build -t factcheck-ai .` and `docker compose config` | Green on main |

## M1. LLM layer

| # | Task | Acceptance criteria |
|---|------|---------------------|
| 1.1 | `LLMProvider` interface (`generateObject`, `supportsVision`, `name`) and `ProviderNotImplementedError` | Interface typed; documented in file header |
| 1.2 | `OpenRouterProvider` over Vercel AI SDK with Zod; usage and cost capture from response | Mocked tests: valid object returned; usage and cost recorded |
| 1.3 | `config.ts`: role map (`fast`, `strong`, `vision`) to ordered OpenRouter model slugs from env; failover wrapper (retry next model on 5xx, 429, timeout) and one schema-retry | Mocked tests: schema failure retries once; 429 moves to next model |
| 1.4 | Stub providers `anthropic`, `openai`, `groq` implementing `LLMProvider`, throwing `ProviderNotImplementedError`; registry selects provider by `LLM_PROVIDER` env (default `openrouter`) | Selecting a stub returns error code `PROVIDER_NOT_IMPLEMENTED`; test covers it |
| 1.5 | Local price table for cost estimation fallback | Unit tests for estimation |

## M2. Search and fetch

| # | Task | Acceptance criteria |
|---|------|---------------------|
| 2.1 | `safeFetch` with SSRF protection | All SSRF tests from AGENTS.md section 8 pass |
| 2.2 | Provider clients: Tavily, Serper, Exa behind a common `SearchProvider` interface | Mocked tests; per-call timeout; failure isolated |
| 2.3 | Merge (RRF), dedupe by canonical URL, max 1 per registrable domain | Unit tests with fixtures |
| 2.4 | Page extraction (readability), passage selection | Fixture-based tests |
| 2.5 | Source tier map `data/source-tiers.json` + tier resolver (static, TLD rules, LLM promotion capped at T3) | Unknown domain never returns T1/T2 |
| 2.6 | `src/lib/replay`: record/replay wrapper around `LLMProvider`, `SearchProvider`, and page fetch; modes `off`/`record`/`replay`; scope `all`/`search_fetch`; key = sha256 of canonical request JSON; recordings store only passages sent to the classifier, never full pages and never API keys; replay miss throws `REPLAY_MISS` | Unit tests: record then replay returns identical results; replay miss errors; network access is blocked in replay tests |

## M3. Pipeline core (text input only)

| # | Task | Acceptance criteria |
|---|------|---------------------|
| 3.1 | Prompts + `extract-claims.ts` | Zod-valid output; max 5 claims; centrality set |
| 3.2 | `queries.ts` (neutral, adversarial, primary-source) | 2-4 queries per claim |
| 3.3 | `retrieve.ts` composing search + fetch | Returns up to 6 diverse-domain sources per claim |
| 3.4 | `classify-evidence.ts` with injection-safe prompt | Injection fixture page does not change output |
| 3.5 | `verify-citations.ts` | Drops non-verbatim quotes; counted in trace |
| 3.6 | `score.ts` + `scoring-config.ts` | Exhaustive tests per AGENTS.md; formula matches architecture.md |
| 3.7 | `verdict.ts` explanation with evidence-ID validation | Output referencing unknown ID is rejected |
| 3.8 | `run.ts` orchestration, per-claim parallelism, per-check cost cap abort | Integration test with mocked LLM/search end to end |

## M4. API, persistence, UI

| # | Task | Acceptance criteria |
|---|------|---------------------|
| 4.1 | `POST /api/check` with SSE events per architecture.md section 6 | Events emitted in order; error codes mapped |
| 4.2 | Persistence + slug generation (>= 12 chars URL-safe) | Check, claims, evidence stored; slug unguessable |
| 4.3 | Daily budget ledger (Postgres `budget_ledger`), per-check cost cap, concurrency cap (max 3 concurrent checks) | Tests for budget exhaustion (`BUDGET_EXHAUSTED`) and concurrency (`BUSY`) paths |
| 4.4 | Main page: input tabs (Text first), live step timeline | Accessible; aria-live updates |
| 4.5 | Result UI: overall card, claim cards, evidence list with tier badges, quotes, links | Matches PRD FR-6 |
| 4.6 | `/c/[slug]` permalink page, export (JSON and standalone HTML), delete button | Page renders from DB only (no re-run); exported HTML opens offline and contains score, claims, evidence, and links |
| 4.7 | `/how-it-works`: rubric, tier table, formula, limitations | Content consistent with architecture.md |
| 4.8 | Playwright smoke test | Passes in CI against mocked API |
| 4.9 | Replay mode UI: banner with recording date, curated claim selector, free-text rejected with explanation | With `REPLAY_MODE=replay` and no API keys the app completes a check end to end |

## M5. Additional inputs

| # | Task | Acceptance criteria |
|---|------|---------------------|
| 5.1 | URL ingest (safeFetch + readability, publish-date extraction) | Fixture tests; blocked URLs return `FETCH_BLOCKED` |
| 5.2 | Image ingest via `vision` role (extract text, outlet, date, claim) | 5 sample screenshots produce valid `NormalizedInput`; bytes not persisted |
| 5.3 | English-only language gate | Non-English input rejected with clear message |

## M6. Evaluation

| # | Task | Acceptance criteria |
|---|------|---------------------|
| 6.1 | Dataset loader, format validation | Invalid records fail loudly |
| 6.2 | `evals/run.ts` with config overrides, concurrency, caching | Produces JSON + Markdown reports |
| 6.3 | Metrics module (accuracy, macro-F1, confusion matrix, false-support rate, calibration) | Unit tested on synthetic data |
| 6.4 | Regression gate script | Fails on defined regressions |
| 6.5 | Experiments E1-E6 run and reported on methodology page and README | Tables committed |
| 6.6 | Curated fixtures: record 5-8 claims into `fixtures/replay/` (with `index.json`: id, claim, recorded_at); replay e2e test in CI without keys; regression test that replayed runs reproduce stored scores exactly | CI green with no API keys; fixtures contain no full pages and no secrets |

## M7. Hardening and release

| # | Task | Acceptance criteria |
|---|------|---------------------|
| 7.1 | Injection test pages in eval adversarial set | Injection resistance >= 95% on test split |
| 7.2 | Concurrency test: 10 simultaneous submissions | Concurrency cap enforced (`BUSY`), budget ledger consistent, latency recorded |
| 7.3 | README: architecture diagram, results tables, cost and latency numbers, limitations, screenshots and demo recording, one-command local run (`docker compose up`), keyless replay run (`REPLAY_MODE=replay docker compose up`), required `.env` keys | Reviewer can understand the project in 5 minutes and run it locally with one command, with or without API keys |
| 7.4 | Footer: disclaimer (automated analysis, not professional fact-checking) | Present on all pages |
| 7.5 | Portfolio package: 60-90 second screen recording of a full check, screenshots of the result and methodology pages, exported HTML samples of 3 results committed to the repository | Material embedded in README; no external hosting required |

## v1.1 (feature-flagged, after release)

- Geo verification (Nominatim)
- Reverse image search
- Prior fact-checks (Google Fact Check Tools API) as separate section
- Wayback fallback for dead source links

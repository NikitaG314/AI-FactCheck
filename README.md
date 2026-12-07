# Verity (`factcheck-ai`)

Local-only AI claim verification web application with transparent, citation-backed scoring. Built as an AI engineering portfolio project demonstrating deterministic scoring, verbatim citation verification, SSRF/prompt-injection defense, cost/concurrency guards, evaluation tooling, and a keyless replay demo.

---

## Key Engineering Guarantees

- **Deterministic code-computed scoring**: The LLM never chooses the final score. It extracts atomic claims and classifies individual evidence passages (`supports`, `refutes`, `neutral`); [`src/lib/pipeline/score.ts`](src/lib/pipeline/score.ts) computes the 0-100 score, verdict label, and confidence level in pure TypeScript.
- **Evidence-only verdicts**: Claims without sufficient independent domain coverage or evidence weight return `INSUFFICIENT` with no score inflation.
- **100% verbatim citation enforcement**: [`src/lib/pipeline/verify-citations.ts`](src/lib/pipeline/verify-citations.ts) drops any evidence item whose quote is not a verbatim substring of the fetched page passages (after whitespace and quote normalization).
- **SSRF & prompt-injection defense**: [`safeFetch`](src/lib/security/ssrf.ts) blocks private/loopback/link-local/reserved IPv4 and IPv6 addresses, non-http(s) schemes, embedded credentials, DNS rebinding (via pinned IP lookup), and unsafe redirects. Untrusted page text is wrapped in delimiters, never given tool access, and parsed strictly with Zod.
- **Cost & concurrency guards**: Postgres-backed daily spend ledger (`DAILY_BUDGET_USD`), per-check hard cap (`PER_CHECK_BUDGET_USD`), and an in-process concurrency gate (max 3 concurrent checks).
- **Keyless replay demo**: `REPLAY_MODE=replay` runs the full pipeline deterministically against committed fixtures in [`fixtures/replay/`](fixtures/replay/) with zero network calls and no API keys.
- **Bilingual support (EN / RU)**: Supports English and Russian claims, article URLs, and a full EN/RU interface toggle (`fc_lang`).

---

## Architecture

```mermaid
flowchart LR
  Input["Input (Text | Article URL)"] --> Ingest["1. Ingest & Language Gate"]
  Ingest --> Extract["2. Claim Extraction (fast)"]
  Extract --> Queries["3. Query Generation (fast)"]
  Queries --> Search["4. Search (Tavily + Serper + Exa, RRF)"]
  Search --> Fetch["5. safeFetch + Readability"]
  Fetch --> Classify["6. Evidence Classification (fast)"]
  Classify --> Verify["7. Verbatim Citation Check (code)"]
  Verify --> Score["8. Deterministic Score (code)"]
  Score --> Explain["9. Cited Explanation (strong)"]
  Explain --> Aggregate["10. Aggregate + Persist (Postgres)"]
```

### Pipeline Stages

1. **Ingest & Language Gate** (`src/lib/pipeline/ingest/`): Validates text (10-2,000 chars) or fetches article URLs via `safeFetch` + Mozilla Readability (capped at 20,000 chars). Accepts English and Russian; rejects unsupported languages with `LANGUAGE_UNSUPPORTED`.
2. **Claim Extraction** (`extract-claims.ts`): Extracts up to 5 atomic, self-contained claims with centrality (1-3). Non-factual statements (opinions, predictions, satire) are marked `checkable: false`.
3. **Query Generation** (`queries.ts`): Generates 2-4 neutral, adversarial, and primary-source search queries per claim.
4. **Multi-Provider Search** (`src/lib/search/`): Queries Tavily, Serper, and Exa in parallel (8 s timeout each), merges with Reciprocal Rank Fusion (RRF), deduplicates by canonical URL, and selects up to 6 diverse-domain sources.
5. **Fetch & Passage Selection** (`src/lib/fetch/`): Fetches pages via `safeFetch`, extracts main text, and selects up to 3 top lexically overlapping passages (max ~4,000 chars) per source (falling back to search snippets if a page cannot be fetched).
6. **Evidence Classification** (`classify-evidence.ts`): Classifies each source against the claim (`stance`, `directness`, verbatim `quote`, `rationale`) with Zod validation.
7. **Citation Verification** (`verify-citations.ts`): Drops any non-verbatim quote and records the rejected count in the step trace.
8. **Scoring** (`score.ts`, `scoring-config.ts`): Computes the deterministic score and confidence.
9. **Explanation** (`verdict.ts`): Generates a calibrated summary (max 120 words) where every sentence cites retained evidence IDs (`[e1]`, `[e2]`, ...), with a source-grounded fallback if a retry omits a citation.
10. **Aggregate & Persist** (`aggregate.ts`, `src/db/repository.ts`): Computes centrality-weighted overall score and persists check, claims, evidence, and step trace to Postgres with an unguessable permalink slug.

---

## Scoring & Source Tiers

| Tier | Weight | Definition |
|---|---|---|
| **T1** | `1.0` | Primary & official bodies (`.gov`, `.europa.eu`, `.int`, `.edu`, `who.int`, `nature.com`, peer-reviewed journals) |
| **T2** | `0.7` | Established outlets with editorial standards and IFCN-signatory fact-checkers (`reuters.com`, `apnews.com`, `bbc.com`, `snopes.com`, etc.) |
| **T3** | `0.4` | Reference works, encyclopedias, think tanks, and trade press (`wikipedia.org`, `britannica.com`, `pewresearch.org`, `businessinsider.com`, etc.) |
| **T4** | `0.15` | Blogs, forums, social media, unknown domains (default) |

- **Item weight**: `w = tier_weight * directness_weight` (`direct = 1.0`, `indirect = 0.5`). Neutral items are excluded.
- **Independence**: Highest-weight item per registrable domain; near-duplicate syndicated quotes collapse to one item.
- **Sufficiency gate**: Requires `D >= 2` independent domains and `W >= 1.0` (or `W >= 0.70` when `D >= 3` and agreement `>= 0.80`). Otherwise returns `INSUFFICIENT`.
- **Labels**: `85-100` `SUPPORTED`, `65-84` `MOSTLY_SUPPORTED`, `36-64` `MIXED`, `16-35` `MOSTLY_REFUTED`, `0-15` `REFUTED`.

---

## Quickstart

### Option 1: Keyless Replay Demo (No API Keys Required)

```bash
REPLAY_MODE=replay docker compose up
```

Open `http://localhost:3000`. Select any curated claim from the dropdown to run the full SSE pipeline, view results, open `/c/[slug]`, and test JSON/HTML exports with zero external network calls.

### Option 2: Full Live Stack (Docker Compose)

1. Copy `.env.example` to `.env` and add your API keys:

```bash
cp .env.example .env
```

2. Start Postgres and the built Next.js app (migrations run automatically on startup):

```bash
docker compose up
```

### Environment Variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | Postgres connection string (`postgres://postgres:postgres@db:5432/factcheck` in Compose) |
| `LLM_PROVIDER` | Optional | Default LLM provider: `openrouter` (default), `anthropic`, `openai`, or `groq` |
| `OPENROUTER_API_KEY` | Live mode* | OpenRouter API key for LLM calls (`fast`, `strong`, `vision` roles) |
| `ANTHROPIC_API_KEY` | Optional | Anthropic API key (used when selecting `anthropic`) |
| `OPENAI_API_KEY` | Optional | OpenAI API key (used when selecting `openai`) |
| `GROQ_API_KEY` | Optional | Groq API key (used when selecting `groq`) |
| `TAVILY_API_KEY` | Live mode** | Tavily search API key |
| `SERPER_API_KEY` | Live mode** | Serper search API key |
| `EXA_API_KEY` | Live mode** | Exa search API key |
| `MODEL_FAST` / `MODEL_STRONG` | Optional | Comma-separated OpenRouter fallback model slugs |
| `REPLAY_MODE` | Optional | `off` (default), `record`, or `replay` |
| `DAILY_BUDGET_USD` | Optional | Daily spend cap in USD (default `2`) |
| `PER_CHECK_BUDGET_USD` | Optional | Hard cap per check in USD (default `0.25`) |

*In live mode, set the API key for your chosen LLM provider (`OPENROUTER_API_KEY` by default, or select `OpenRouter`, `Anthropic`, `OpenAI`, or `Groq` and a model per check in the UI).*
**At least one search provider key is required in live mode; all three are recommended for RRF merging.**

See [RUNBOOK.md](RUNBOOK.md) for dev mode (`docker compose --profile dev up`), host-dev against Compose Postgres, and troubleshooting.

---

## API & Routes

| Endpoint / Route | Purpose |
|---|---|
| `GET /` | Main verification UI (Text / Article URL tabs, live SSE timeline, EN/RU toggle) |
| `GET /c/[slug]` | Server-rendered permalink page from Postgres (export JSON/HTML, delete check) |
| `GET /how-it-works` | Methodology page detailing the pipeline, tier table, scoring formula, and limitations |
| `POST /api/check` | Validates input, acquires concurrency/budget guards, and streams SSE progress events |
| `GET /api/c/[slug]/export?format=json\|html` | Downloads stored result as JSON or standalone offline HTML (with strict CSP headers) |
| `DELETE /api/c/[slug]` | Deletes a stored check from Postgres |
| `GET /api/metrics` | Runtime observability metrics (`?format=prometheus` for Prometheus text format) |
| `GET /api/health` | Database connectivity healthcheck (`{ status: "ok", db: "ok" }`) |

---

## Evaluation & Samples

- **Evaluation specification**: [docs/eval.md](docs/eval.md)
- **Keyless replay benchmark**: `pnpm eval -- --subset replay --config configs/baseline.json`
- **Live dataset evaluation**: `pnpm eval -- --subset dev --config configs/baseline.json` (experiment presets in `evals/configs/`: `baseline.json`, `pages-3.json`, `pages-10.json`, `tavily-only.json`)
- **Compare saved eval runs**: `pnpm eval:compare`
- **Run regression gate**: `pnpm eval:gate`
- **Standalone HTML samples**: [docs/samples/](docs/samples/) (`c001-supported.html`, `c002-refuted.html`, `c005-insufficient.html`)

### Recorded Baseline Results (commit `957051d`, 2026-12-07)

| Config | Subset | N | Accuracy | Macro-F1 | False-Support | Abstain Precision | Citation Validity | p50 / p95 Latency | Median / p95 Cost |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `baseline` | `replay` (curated fixtures) | 5 | 100.0% | 100.0% | 0.0% | 100.0% | 100.0% | 15 ms / 18 ms | $0.00000 / $0.00000 |
| `baseline` | `dev` (live OpenRouter + search) | 10 | 50.0% | 50.4% | 0.0% | 28.6% | 71.7% | 22.8 s / 45.8 s | $0.00018 / $0.00046 |

Notes on the live `dev` baseline run (`configs/baseline.json`, OpenRouter free-first + fallback):
- All 10 claims (8 English, 2 Russian) completed without runtime errors; every misclassification was conservative (`INSUFFICIENT` or `MIXED`, keeping false-support rate at `0.0%`).
- Confidence calibration on `dev`: `medium` `1/1` (`100.0%`), `low` `4/9` (`44.4%`).

---

## Tech Stack

- **Framework**: Next.js 16 (App Router, standalone output), React 19, TypeScript (strict)
- **Styling**: Tailwind CSS v4, `lucide-react`, `Newsreader` + `Plus Jakarta Sans` + `JetBrains Mono`
- **LLM Providers**: Vercel AI SDK (`ai`) with `@openrouter/ai-sdk-provider`, `@ai-sdk/anthropic`, `@ai-sdk/openai`, and `@ai-sdk/groq`, plus per-check UI provider/model selection and Zod runtime validation
- **Database**: PostgreSQL 17 + Drizzle ORM (`postgres` driver)
- **Search & Extraction**: Tavily, Serper, Exa, `@mozilla/readability`, `linkedom`, `tldts`
- **Testing & Tooling**: Vitest, Playwright, `pnpm`, `uv` + `ruff` + `pytest`, Docker Compose v2

---

## Verification

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm check:emoji
uv run ruff check .
uv run pytest
pnpm audit --prod
```

---

## Known Limitations

- English and Russian inputs are supported; other languages are rejected with `LANGUAGE_UNSUPPORTED`.
- Image ingest is not enabled in this build.
- Live multi-config E1-E6 comparison sweeps across presets and `--subset test` are not yet recorded; only the `baseline` `replay` and `dev` runs are documented above.
- Automated analysis is not a substitute for professional fact-checking. Results are limited to the retrieved sources shown with each check.

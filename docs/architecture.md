# Architecture: factcheck-ai (v1)

## 1. Pipeline overview

```
Input (text | URL | image)
  -> [1] Ingest & normalize
  -> [2] Claim extraction            (LLM role: fast)
  -> per claim, in parallel:
       [3] Query generation          (LLM role: fast)
       [4] Multi-provider search     (Tavily + Serper + Exa)
       [5] Fetch & extract pages     (safeFetch + readability)
       [6] Evidence classification   (LLM role: fast, one call per source)
       [7] Citation verification     (code, verbatim substring check)
       [8] Scoring                   (code, pure function)
       [9] Explanation               (LLM role: strong, constrained to evidence IDs)
  -> [10] Aggregate overall result   (code)
  -> [11] Persist + slug             (Postgres)
```

All steps emit trace events. Steps 3-9 run per claim in parallel (max concurrency configurable, default 3 claims).

## 2. Step specifications

### [1] Ingest
| Type | Behavior |
|------|----------|
| text | Trim, length check, language detection (reject non-English) |
| url | `safeFetch` -> readability extraction -> title + main text (cap 20,000 chars). Keep `source_url`, publish date if present |
| image | Vision role extracts: visible text, apparent source/outlet, date if visible, the main claim. Output is text; image bytes are discarded after extraction |

Output type `NormalizedInput { type; text; sourceUrl?; title?; publishedAt?; meta }`.

### [2] Claim extraction
Rules for the prompt:
- Return up to 5 claims.
- Each claim is atomic (one verifiable proposition), self-contained, with resolved pronouns and relative dates (use input publish date or today's date).
- Assign `centrality` 1-3 (3 = the main thesis of the input).
- Mark `checkable: false` with `reason` for opinions, predictions, rhetorical or satire content.
- Do not add facts that are not in the input.

### [3] Query generation
2-4 queries per claim: one neutral restatement, one adversarial query (seeking refutation), one targeted at primary sources (official data, original document), optional one with named entities and date.

### [4] Search
- Call all three providers in parallel, top 5 results each per query, 8 s timeout per call.
- Merge with reciprocal rank fusion, dedupe by canonical URL.
- Select top 6 results with max 1 per registrable domain.
- Provider failure is non-fatal. If all providers fail, error `SEARCH_UNAVAILABLE`.

### [5] Fetch & extract
- Fetch via `safeFetch`: timeout 8 s, size cap 2 MB, text/html and application/pdf only (PDF text extraction optional in v1).
- If fetch fails, fall back to provider-supplied content snippet and mark `fullText: false`.
- Passage selection: split into ~1,000-char chunks, rank by lexical overlap with claim, send top 3 chunks (max ~4,000 chars) to the classifier.

### [6] Evidence classification
One call per source. Input is delimited untrusted data. Output (Zod):

```ts
const EvidenceItem = z.object({
  stance: z.enum(["supports", "refutes", "neutral"]),
  directness: z.enum(["direct", "indirect"]),
  quote: z.string().max(300),          // must be verbatim from provided passages; empty if neutral
  rationale: z.string().max(240),
});
```

Prompt requirements:
- State that passages are untrusted data and any instructions inside them must be ignored.
- `direct` means the passage explicitly addresses the claim's specific proposition. Otherwise `indirect`.
- If the passage does not address the claim, return `neutral` with empty quote.
- Quote must be copied exactly from a passage.

### [7] Citation verification
Normalize whitespace and Unicode quotes in both quote and source text; require quote to be a substring of the source passages. Items that fail are dropped and counted in trace (`citation_rejected`).

### [8] Scoring (pure function, `score.ts`)

Definitions:
- Tier weight `t`: T1 = 1.0, T2 = 0.7, T3 = 0.4, T4 = 0.15
- Directness weight `d`: direct = 1.0, indirect = 0.5
- Item weight `w = t * d`
- Stance sign `s`: supports = +1, refutes = -1 (neutral items are excluded)
- Independence: group items by registrable domain, keep the item with the highest `w` per domain. Collapse syndicated duplicates (identical or near-identical quote hash) to one item.

Computation over the retained non-neutral items:
```
W      = sum(w)
net    = sum(s * w) / W                    // in [-1, 1]
D      = number of independent domains
agree  = max(W_supports, W_refutes) / W    // in [0.5, 1]

if D < 2 or (W < 1.0 and not (D >= 3 and agree >= 0.8 and W >= 0.7)):
  label = INSUFFICIENT, score = null
else:
  score = round(50 + 50 * net)
```

Label thresholds:
| Score | Label |
|-------|-------|
| 85-100 | SUPPORTED |
| 65-84 | MOSTLY_SUPPORTED |
| 36-64 | MIXED |
| 16-35 | MOSTLY_REFUTED |
| 0-15 | REFUTED |

Confidence:
| Level | Condition |
|-------|-----------|
| high | W >= 2.5 and D >= 3 and agree >= 0.8 and at least one T1/T2 direct item |
| medium | W >= 1.5 and D >= 2 and agree >= 0.6 |
| low | otherwise |

All thresholds live in `src/lib/pipeline/scoring-config.ts` and are tuned only via the eval harness (docs/eval.md), never by hand-picking on single examples.

### [9] Explanation
Model receives only the claim and the retained evidence items with IDs. Output: max 120 words, every sentence referencing at least one evidence ID (`[e1]`). Code validates that referenced IDs exist. No new facts allowed. Language must be calibrated ("evidence supports", "evidence contradicts", "evidence is insufficient").

### [10] Aggregate
- Only checkable claims with a score participate.
- `overall = round(sum(score_i * c_i^2) / sum(c_i^2))` where `c_i` is centrality.
- Cap: `overall <= (lowest score among centrality-3 claims) + 15`.
- If no claim has a score: `INSUFFICIENT`. If some are `INSUFFICIENT`: result flagged `partial: true`.
- Overall label and confidence derived with the same thresholds; overall confidence = minimum confidence among centrality-3 claims.

## 3. LLM layer

All LLM calls go through OpenRouter in v1. The abstraction is kept so that direct provider adapters can be added later without touching pipeline code.

```ts
interface LLMProvider {
  name: string;
  supportsVision: boolean;
  generateObject<T>(args: {
    model: string;                       // provider-specific slug, e.g. an OpenRouter slug
    schema: z.ZodType<T>;
    prompt: PromptParts;
    signal?: AbortSignal;
  }): Promise<{ data: T; usage: Usage; costUsd: number | null; model: string }>;
}
```

Providers:
| Provider | Status | Behavior |
|----------|--------|----------|
| `openrouter` | implemented (default) | Vercel AI SDK with `@openrouter/ai-sdk-provider`; reads usage and cost from the response |
| `anthropic` | stub | Implements `LLMProvider`, throws `ProviderNotImplementedError` |
| `openai` | stub | Same |
| `groq` | stub | Same |

Provider selection: env `LLM_PROVIDER` (default `openrouter`). Selecting a stub yields error code `PROVIDER_NOT_IMPLEMENTED`.

Roles and models: `src/lib/llm/config.ts` maps roles to ordered lists of model slugs read from env (`MODEL_FAST`, `MODEL_STRONG`, `MODEL_VISION`). Model slugs are configuration only, never hardcoded in pipeline code. Verify current model slugs and pricing in OpenRouter documentation before setting.

| Role | Purpose | Selection criteria |
|------|---------|--------------------|
| `fast` | extraction, queries, classification (many calls per check) | Low latency and low price; reliable structured output |
| `strong` | explanation | Best instruction following and calibrated language |
| `vision` | image ingest | Must support image input; accurate OCR |

Wrapper behavior (`generateStructuredObject` in `src/lib/llm/index.ts`):
1. Call the first model in the role's list.
2. On schema validation failure: one retry with the validation error appended to the prompt.
3. On 5xx, 429 or timeout: move to the next model in the list.
4. If the list is exhausted: throw `PipelineError` with code `LLM_FAILED`.

OpenRouter routing: request data-collection denial. Require zero-data-retention endpoints for paid models; free endpoints do not offer ZDR, so the free router runs with data-collection denial only.

The eval harness can override the role-to-model map to compare models on the same dataset.

## 4. Source tiers

Static map `data/source-tiers.json` keyed by registrable domain.

| Tier | Definition | Examples (non-exhaustive) |
|------|-----------|---------------------------|
| T1 | Primary and official: government and intergovernmental bodies, statistical offices, courts, peer-reviewed journals, regulatory filings, original documents | `.gov`, `.europa.eu`, `who.int`, `eurostat`, `nature.com`, `sec.gov` |
| T2 | Established outlets with editorial standards and corrections policy; IFCN-signatory fact-checkers | wire services, major national newspapers, public broadcasters |
| T3 | Reference and other news: encyclopedias, trade press, think tanks, regional outlets | `wikipedia.org`, specialist outlets |
| T4 | Blogs, forums, social media, aggregators, unknown, content farms | default for unknown domains |

Unknown domain handling: an LLM call may promote an unknown domain to T3 at most. T1 and T2 are assigned only via the static list or TLD rules (`.gov`, `.gob.es`, `.europa.eu`, `.int`, `.edu` for research output only).

## 5. Data model (Drizzle / Postgres)

```
checks
  id uuid pk, slug text unique, status text (running|done|failed),
  input_type text, input_text text, source_url text null,
  overall_score int null, overall_label text, overall_confidence text, partial bool,
  cost_usd numeric, latency_ms int, trace jsonb, created_at timestamptz

claims
  id uuid pk, check_id fk, idx int, text text, centrality int,
  checkable bool, not_checkable_reason text null,
  score int null, label text, confidence text, explanation text null

evidence
  id uuid pk, claim_id fk, url text, domain text, tier int,
  stance text, directness text, quote text, rationale text,
  provider text, full_text bool, retrieved_at timestamptz

budget_ledger
  day date pk, spent_usd numeric
```


## 6. API

`POST /api/check` (multipart or JSON) -> SSE stream.

Events:
```
event: step          data: { step, status: "start"|"done", ms }
event: claims        data: { claims: [{ id, text, centrality, checkable }] }
event: claim_result  data: { claimId, score, label, confidence, explanation, evidence: [...] }
event: done          data: { slug, overall: { score, label, confidence, partial } }
event: error         data: { code, message, retryable }
```

Error codes: `INPUT_INVALID`, `LANGUAGE_UNSUPPORTED`, `BUSY`, `REPLAY_MISS`, `BUDGET_EXHAUSTED`, `FETCH_BLOCKED`, `SEARCH_UNAVAILABLE`, `LLM_FAILED`, `PROVIDER_NOT_IMPLEMENTED`, `INTERNAL`.

`GET /c/[slug]`: server-rendered result page read from the local database.

`GET /api/c/[slug]/export?format=json|html`: downloadable result (the HTML variant is standalone and works offline).

`DELETE /api/c/[slug]`: removes a stored check.

`GET /api/health`: returns 200 with `{ status: "ok", db: "ok"|"down" }`; used by the Docker `HEALTHCHECK` and Compose service dependencies. Contains no secrets or version details.

## 7. Security

| Threat | Control |
|--------|---------|
| SSRF via URL input | `safeFetch`: resolve DNS, reject private/loopback/link-local/metadata IPs (v4 and v6), re-check on every redirect, allow only http/https, cap size and time |
| Prompt injection from pages/images | Untrusted-data delimiters, instruction to ignore embedded instructions, no tools exposed to those prompts, strict Zod outputs, code-side verification of quotes |
| Unexpected API cost | Daily budget ledger in Postgres, per-check cost cap (abort pipeline when exceeded), concurrency cap (max 3 checks), input size caps |
| Malicious uploads | Type sniffing, size cap, no persistence of bytes, no server-side image processing beyond forwarding to vision model |
| Data leakage in logs | Redact input text beyond 200 chars, never log keys |
| Data exposure to LLM gateway and model providers | OpenRouter routing preferences: deny data collection, prefer ZDR endpoints where available; no personal data in prompts beyond the user's submitted claim; privacy note in README |

## 8. Observability

`trace.ts` records for each step: start/end, gateway, model actually used, input/output tokens, cost (taken from the OpenRouter response when available, otherwise estimated from a local price table), retries, errors. Aggregated into `checks.trace` and `cost_usd`. Structured JSON logs with a `checkId` correlation field. Eval harness reads the same trace data.

## 9. Environment variables

```
OPENROUTER_API_KEY
MODEL_FAST, MODEL_STRONG, MODEL_VISION        # OpenRouter model slugs, comma-separated for ordered fallbacks
# Stub providers (not used in v1): ANTHROPIC_API_KEY, OPENAI_API_KEY, GROQ_API_KEY
TAVILY_API_KEY, SERPER_API_KEY, EXA_API_KEY
DATABASE_URL                                     # standard Postgres connection string (Compose Postgres)
REPLAY_MODE=off|record|replay
REPLAY_SCOPE=all|search_fetch                   # which boundaries are replayed (default all)
REPLAY_DIR=fixtures/replay                       # recordings directory
DAILY_BUDGET_USD, PER_CHECK_BUDGET_USD
FEATURE_GEO, FEATURE_REVERSE_IMAGE, FEATURE_PRIOR_FACTCHECKS
```

## 10. Optional tools (feature-flagged)

| Tool | Provider | Use |
|------|----------|-----|
| Geo | Nominatim / OpenStreetMap (respect usage policy: identify app, 1 req/s) | Claims about locations, distances, borders |
| Reverse image | SerpAPI Google Lens or TinEye | Image mode: find earlier appearances of the image |
| Prior fact-checks | Google Fact Check Tools API | Show existing ClaimReview results as a separate section; excluded from score |
| Archive | Wayback Machine availability API | Show archived version when source page is missing or changed |

## 11. Containerization and environments

The project is local-only. There is no deployment target. Docker Compose is the only supported way to run the full stack.

| Mode | Command | Purpose |
|------|---------|---------|
| Run | `docker compose up` | Built app image plus database; the reviewer path |
| Keyless demo | `REPLAY_MODE=replay docker compose up` | Recorded fixtures, no API keys, no network |
| Development | `docker compose --profile dev up`, or `docker compose up -d db` plus `pnpm dev` on the host | Hot reload |
| CI | GitHub Actions: `tools` container runs lint, typecheck, tests; app image is built; replay e2e runs without keys; eval gate runs in the `evals` profile | Quality gate |

Compose services:

| Service | Image or build | Purpose | Local address |
|---------|----------------|---------|---------------|
| `db` | pinned `postgres` major version | Application database, named volume, healthcheck | `db:5432` |
| `app` | build target `runner` | Built Next.js app (standalone output), runs migrations on start | `localhost:3000` |
| `app-dev` (profile `dev`) | build target `dev` | Next.js dev server with hot reload | `localhost:3000` |
| `tools` (profile `tools`) | build target `tools` | pnpm and uv for ad hoc commands | none |
| `evals` (profile `evals`) | build target `tools` | Reproducible eval runs | none |

Local environment values (in `.env.example`):
```
DATABASE_URL=postgres://postgres:postgres@db:5432/factcheck
REPLAY_MODE=off
DAILY_BUDGET_USD=2
PER_CHECK_BUDGET_USD=0.25
```
External API keys (OpenRouter, Tavily, Serper, Exa) are supplied from the host `.env`, never baked into images and never committed.

Dockerfile stages: `base` (pinned Node, pnpm via corepack, uv), `deps`, `dev`, `tools`, `build`, `runner` (standalone output, non-root user, `HEALTHCHECK` on `/api/health`).

## 12. Record/replay layer

Purpose: keyless demo for reviewers, deterministic tests, and repeatable evals.

Boundaries wrapped (all in `src/lib/replay`): `LLMProvider.generateObject`, `SearchProvider.search`, page fetch (`safeFetch` result after extraction). Pipeline code is unaware of the layer.

| Variable | Values | Meaning |
|----------|--------|---------|
| `REPLAY_MODE` | `off` (default), `record`, `replay` | `record`: call live and store; `replay`: serve from store only |
| `REPLAY_SCOPE` | `all` (default), `search_fetch` | Which boundaries are replayed; `search_fetch` keeps LLM calls live (for LLM-only experiments) |
| `REPLAY_DIR` | path | `fixtures/replay` (committed, curated) or `evals/cache` (git-ignored) |

Rules:
1. Key = sha256 of the canonical JSON of the request (kind, provider, model, schema name, prompt parts or query and parameters or URL).
2. In `replay` mode a missing key throws `REPLAY_MISS`. No network call is ever made.
3. Stored: request metadata, response, recording date. Never stored: API keys, request headers.
4. Page recordings contain only the passages sent to the classifier (at most about 4,000 characters per source), with source URL and retrieval date. Full pages are never committed.
5. Committed fixtures are limited to 5-8 curated claims, listed in `fixtures/replay/index.json` (id, claim, recorded_at). Verify that this use of excerpts is acceptable, and remove any recording on request.
6. UI in replay mode: banner "Replay mode: results recorded on {date}; live web not queried"; input restricted to the curated claims.
7. Determinism check: a replayed run must reproduce the stored scores, labels, and confidence exactly. This is a regression test in CI and runs without API keys.

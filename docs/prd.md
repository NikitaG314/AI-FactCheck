# PRD: factcheck-ai (v1)

## 1. Goal

Build a web app (local-only, no public deployment) that checks the credibility of a claim using web evidence and an LLM pipeline, and returns a transparent, citation-backed result.

Project objective: portfolio demonstration of AI Engineer skills. Success is judged by an external reviewer (recruiter, hiring engineer) in under 5 minutes via the README (screenshots, demo recording, architecture diagram), published eval results, and a one-command local run that also works without API keys (replay mode).

## 2. Non-goals (v1)

- User accounts, authentication, payments
- Video input of any kind (file upload and YouTube links)
- Direct integrations with LLM providers (OpenRouter only; other providers are stubs)
- Non-English input
- Browser extension, mobile app, public API
- Any deployment or public hosting; accounts, CAPTCHA, IP-based rate limiting (not needed for a local-only project)
- Political-bias scoring of outlets
- Claims requiring paywalled or private sources

## 3. Users and scenarios

Primary user: any person who has a news headline, article, or screenshot and wants to know whether it is reliable.

| ID | Scenario | Input |
|----|----------|-------|
| S1 | Paste a headline or claim | text |
| S2 | Paste an article link | URL |
| S3 | Upload a screenshot of a post/headline | image |
| S4 | Reopen or export a stored result | permalink slug |

## 4. Functional requirements

### FR-1 Input
- One input area with 3 modes: Text, URL, Image.
- Text: 10 to 2000 characters.
- URL: http(s) only. Page content extracted (readability) up to 20,000 characters.
- Image: PNG/JPEG/WebP, max 5 MB. Vision model extracts visible text and the claim.
- Non-English input is rejected with a clear message.

### FR-2 Claim extraction
- Decompose input into at most 5 atomic, check-worthy, self-contained claims (decontextualized: pronouns and relative dates resolved).
- Show extracted claims to the user during processing.
- Non-factual statements (opinions, predictions, satire markers) are marked `not_checkable` with a reason and excluded from scoring.

### FR-3 Evidence retrieval
- For each claim, generate 2-4 search queries.
- Query Tavily, Serper, and Exa in parallel. Merge and deduplicate by canonical URL.
- Fetch top N pages per claim (N = 6 default), extract main text.
- Each source gets a reliability tier (see architecture.md section 6).
- Require at least 2 independent domains for any non-INSUFFICIENT verdict.

### FR-4 Evidence classification
- For each source, the model returns: stance (`supports` / `refutes` / `neutral`), directness (`direct` / `indirect`), one verbatim quote, and a short rationale.
- Quote must be verbatim in the fetched text; otherwise the evidence item is discarded.

### FR-5 Scoring and verdict
- Score 0-100 computed in code from classified evidence (formula in architecture.md).
- Label (derived from score and evidence sufficiency): `SUPPORTED`, `MOSTLY_SUPPORTED`, `MIXED`, `MOSTLY_REFUTED`, `REFUTED`, `INSUFFICIENT`.
- Confidence: `low` / `medium` / `high`, computed in code.
- Overall result for multi-claim input: weighted aggregate plus per-claim breakdown.
- The LLM writes a short explanation (max 120 words per claim) constrained to cited evidence IDs.

### FR-6 Result page
- Overall score, label, confidence at top.
- Per-claim card: claim text, score, label, explanation, evidence list (domain, tier, stance, quote, link, retrieval date).
- "How we scored this" link to methodology page.
- Permalink (`/c/{slug}`) and export buttons (JSON, standalone HTML).
- Disclaimer: automated analysis, not a substitute for professional fact-checking.

### FR-7 Progress and streaming
- Live step timeline via SSE: Ingest, Extract claims, Search, Read sources, Classify, Score.
- Partial results appear as each claim completes.

### FR-8 Sharing and storage
- Each completed check is stored in the local database and given a permalink slug (`/c/{slug}`, >= 12 chars, URL-safe) that works within the running instance.
- Each result can be exported as JSON and as a standalone HTML file (for README samples and portfolio material).
- Stored: input (normalized), claims, evidence, scores, trace summary (tokens, cost, latency), created_at. Not stored: uploaded image bytes (only extracted text).
- Delete: a delete button on the result page.

### FR-9 Methodology page
- Explains pipeline, tier table, scoring formula, known limitations, eval results (pulled from latest committed eval report).

### FR-10 Optional tools (feature-flagged, off by default)
- Geo verification: Nominatim/OpenStreetMap lookup for claims about places, distances, locations.
- Reverse image search via SerpAPI Google Lens for image mode.
- Fact-check database lookup: Google Fact Check Tools API (existing ClaimReview results shown as a separate "Prior fact-checks" section, not mixed into score).

### FR-11 Replay mode (demo without API keys)
- `REPLAY_MODE=replay` runs the full pipeline against recorded LLM, search, and page-fetch responses (architecture.md section 12). No network access, no API keys.
- Input is limited to a curated list of 5-8 recorded claims (selector in the UI). Free-text input is rejected with an explanation.
- A visible banner states: "Replay mode: results recorded on {date}; live web not queried".
- Replayed runs must reproduce the stored scores exactly (scoring is deterministic).
- `REPLAY_MODE=record` captures new recordings from a live run.

## 5. Non-functional requirements

| Area | Requirement |
|------|-------------|
| Latency | p50 <= 25 s, p95 <= 60 s for a single-claim text check |
| Cost | Median cost per check <= $0.05; hard cap $0.25 per check |
| Budget guard | Daily spend cap (env) protects the owner's API keys. On cap: refuse new checks with a clear message |
| Concurrency | Max 3 concurrent checks per instance (protects provider rate limits and cost) |
| Reliability | Each provider failure degrades gracefully (other search providers continue; ordered fallback models via OpenRouter configured per role) |
| Security | SSRF-safe fetching, prompt-injection-resistant prompts, input size caps |
| Accessibility | WCAG 2.1 AA for core flow |
| Portability | Full stack starts with one command (`docker compose up`); replay mode works without any API keys |
| Observability | Per-step trace stored; internal `/admin` not required in v1, but logs structured JSON |
| Privacy | Local-only data; no accounts, no analytics, no telemetry. API keys read from `.env` only |

## 6. Scoring principles

1. Score reflects strength and quality of evidence, not model opinion.
2. Absence of evidence yields `INSUFFICIENT`, not a low score.
3. Tier-1 sources outweigh many tier-4 sources.
4. Conflicting high-tier evidence yields `MIXED` with low confidence.
5. Score is reproducible: same classified evidence always gives the same score.

## 7. Success metrics (portfolio)

| Metric | Target |
|--------|--------|
| 3-class accuracy (supported / refuted / insufficient) on eval set | >= 70% (report honestly, whatever the result) |
| Citation validity (quote verbatim in source) | 100% (enforced in code) |
| Unsupported-verdict rate (verdict with < 2 independent domains) | 0% |
| Model comparison table published (several models via OpenRouter on the same eval) | yes |
| p95 latency, median cost per check published | yes |
| README package: screenshots, demo recording, architecture diagram, results tables | yes |
| Reviewer can run the full stack locally with one command (`docker compose up`), including keyless replay mode | yes |

## 8. Risks

| Risk | Mitigation |
|------|-----------|
| LLM hallucinated verdicts | Evidence-only rule, code-computed score, verbatim quote verification |
| Prompt injection via web pages | Delimited untrusted data, no tool access from content, output schema validation |
| Prompts and fetched content pass through OpenRouter and underlying model providers | Configure OpenRouter routing to deny data collection / prefer zero-data-retention endpoints where available (verify current options in OpenRouter docs); disclose in README |
| Single gateway dependency (OpenRouter outage) | `LLMProvider` interface kept clean; stub adapters ready for direct providers; ordered model fallbacks |
| Unexpected API cost (runaway loops, large inputs) | Daily budget cap, per-check hard cap, input size limits, concurrency cap |
| Time-sensitive claims with stale sources | Retrieval date shown; recency considered in tier/weight for time-sensitive claims |
| Defamation / sensitive claims about private individuals | Refuse claims targeting private individuals; disclaimer; delete button |
| Reviewer cannot or will not run Docker or supply API keys | README with screenshots and demo recording; keyless replay mode; exported HTML samples committed to the repository |

## 9. Milestones

See `docs/tasks.md`.

## 10. Open questions for the product owner

1. Project name and domain.
2. Default and fallback OpenRouter model per role (see architecture.md section 3).
3. Whether to publish eval dataset in the repo.

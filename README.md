# factcheck-ai

Local-only AI claim verification web application with transparent, citation-backed scoring. Built with Next.js (App Router, TypeScript strict), Vercel AI SDK + OpenRouter, Postgres + Drizzle ORM, and multi-provider web search (Tavily, Serper, Exa).

## Key Engineering Guarantees

- **Deterministic code-computed scoring**: The LLM classifies individual evidence passages (`supports`, `refutes`, `neutral`); `src/lib/pipeline/score.ts` computes the 0-100 score, label, and confidence.
- **Evidence-only verdicts**: Claims with fewer than 2 independent domains or insufficient weighted evidence return `INSUFFICIENT` with no score inflation.
- **Verbatim citation verification**: `src/lib/pipeline/verify-citations.ts` drops any evidence item whose quote is not a verbatim substring of the fetched page passages.
- **SSRF & prompt-injection defense**: `safeFetch` blocks private/loopback/link-local IPs, non-http(s) schemes, and unsafe redirects; untrusted page text is delimited and validated with Zod.
- **Cost & concurrency guards**: Postgres-backed daily budget ledger (`DAILY_BUDGET_USD`), per-check hard cap (`PER_CHECK_BUDGET_USD`), and in-process concurrency cap (max 3 concurrent checks).
- **Keyless replay mode**: `REPLAY_MODE=replay` runs the full pipeline against committed fixtures in `fixtures/replay/` with zero network calls or API keys.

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

## Quickstart (One Command)

### 1. Keyless Replay Demo (No API Keys Required)

```bash
REPLAY_MODE=replay docker compose up
```

Open `http://localhost:3000`. Select any curated claim from the dropdown to run the full pipeline deterministically against `fixtures/replay/`.

### 2. Full Live Stack

Copy `.env.example` to `.env` and fill in your API keys:

```bash
cp .env.example .env
docker compose up
```

Required keys in `.env` for live mode:
- `OPENROUTER_API_KEY` (LLM gateway)
- `TAVILY_API_KEY`, `SERPER_API_KEY`, `EXA_API_KEY` (at least one search provider; all three recommended for RRF merge)

See [RUNBOOK.md](RUNBOOK.md) for dev mode, database-only mode, and troubleshooting.

## Evaluation Harness

- Dataset format & metrics: [docs/eval.md](docs/eval.md)
- Run evals: `pnpm eval -- --subset dev --config configs/baseline.json`
- Run regression gate: `pnpm eval:gate`
- Exported standalone HTML samples: [docs/samples/](docs/samples/)

## Verification Commands

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm test:e2e
pnpm check:emoji
uv run ruff check .
uv run pytest
```

## Known Limitations

- English and Russian inputs are supported; other languages are rejected with `LANGUAGE_UNSUPPORTED`.
- Image ingest is not enabled in this build.
- Live E1-E6 model/provider comparison sweeps require live API keys and are not committed as live runs in this repository.
- Automated analysis is not a substitute for professional fact-checking.

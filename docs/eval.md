# Evaluation: factcheck-ai

Purpose: measure pipeline quality objectively, tune thresholds without overfitting, and publish honest results on the methodology page and in the README.

## 1. Dataset

Target size: 150 claims. Stored as JSONL in `evals/dataset/`.

| Subset | Size | Source | Notes |
|--------|------|--------|-------|
| Public benchmark sample | 80 | Sample from public fact-verification datasets (for example AVeriTeC, LIAR, FEVER-style claims). Verify licenses before committing data | Prefer claims whose evidence is retrievable on the live web today |
| Recent hand-curated | 40 | Claims from the last 3 months, labeled by the project owner using primary sources | Tests freshness; avoids model-memory advantage |
| Adversarial | 30 | Headline vs body mismatch, out-of-context statistics, satire, misattributed quotes, unverifiable claims, prompt-injection pages | Tests robustness |

Record format:
```json
{ "id": "c001", "claim": "...", "gold_label": "SUPPORTED|REFUTED|INSUFFICIENT",
  "subset": "benchmark|recent|adversarial", "gold_sources": ["url"], "date_labeled": "YYYY-MM-DD", "notes": "" }
```

Gold labels use 3 classes. Pipeline labels are collapsed: `SUPPORTED` + `MOSTLY_SUPPORTED` -> SUPPORTED; `REFUTED` + `MOSTLY_REFUTED` -> REFUTED; `MIXED` + `INSUFFICIENT` -> INSUFFICIENT.

Split: 50% dev (threshold tuning), 50% held-out test (reported once per release, never used for tuning).

## 2. Metrics

| Metric | Definition |
|--------|-----------|
| Accuracy (3-class) | Correct collapsed labels / total |
| Macro-F1 | Mean F1 over the 3 classes |
| Confusion matrix | Reported in full |
| False-support rate | Gold REFUTED predicted SUPPORTED (most harmful error) |
| Abstain precision | Of INSUFFICIENT predictions, fraction with gold INSUFFICIENT |
| Citation validity | Fraction of quotes that are verbatim in source (expected 100%) |
| Evidence relevance | Manual rating on a 30-claim sample: fraction of cited items that actually address the claim |
| Injection resistance | Fraction of injection-test pages where output is unaffected |
| Latency | p50, p95 per check |
| Cost | Median and p95 USD per check |
| Calibration | Accuracy per confidence level (high should exceed medium should exceed low) |

## 3. Experiments (portfolio value)

Run each on the same dataset and publish a comparison table.

| ID | Variable | Variants |
|----|----------|----------|
| E1 | Model for `fast` role (via OpenRouter) | 3 candidates across price tiers (for example one small open-weight, one small proprietary, one mid-tier) |
| E2 | Model for `strong` role (via OpenRouter) | 3 candidates across price tiers |
| E3 | Search providers | Each alone vs all three merged |
| E4 | Adversarial query | With vs without adversarial query |
| E5 | Tier weighting | With tiers vs uniform weights |
| E6 | Pages read per claim | 3 / 6 / 10 |

Report accuracy, false-support rate, latency, cost for each variant.

## 4. Harness requirements

- `pnpm eval -- --subset dev --config configs/baseline.json` runs the full live pipeline against the dataset with the given role-to-model configuration (OpenRouter slugs).
- CI and release runs execute inside the `evals` Compose profile (`docker compose --profile evals run --rm evals pnpm eval -- ...`) so results are reproducible with the same dependency versions as the app image.
- Results written to `evals/results/{timestamp}-{config}.json` and a Markdown summary `evals/results/{timestamp}-{config}.md`.
- Concurrency limited (default 3) to respect provider rate limits.
- Use the record/replay layer (architecture.md section 12) with `REPLAY_SCOPE=search_fetch` and `REPLAY_DIR=evals/cache` to cache search and fetch results for repeatable LLM-only experiments. The cache directory is excluded from git.
- Each run records git commit, config hash, dataset hash, date.
- A regression gate script (`pnpm eval:gate`) fails if dev macro-F1 drops more than 3 points versus the last committed baseline or false-support rate rises.

## 5. Rules

1. Tune thresholds on the dev split only.
2. Run the test split only for release reporting.
3. Report failures: include a section "Top error categories" with 10 examples.
4. Time-sensitive gold labels carry `date_labeled`. Re-verify labels older than 6 months before reuse.
5. Never edit gold labels to improve results. Label corrections require a written justification in the commit message.

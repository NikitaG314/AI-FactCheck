import Link from "next/link";

const LABEL_ROWS = [
  ["85-100", "SUPPORTED"],
  ["65-84", "MOSTLY_SUPPORTED"],
  ["36-64", "MIXED"],
  ["16-35", "MOSTLY_REFUTED"],
  ["0-15", "REFUTED"],
] as const;

const TIER_ROWS = [
  [
    "T1",
    "Primary and official sources: government and intergovernmental bodies, statistical offices, courts, peer-reviewed journals, regulatory filings, original documents.",
  ],
  [
    "T2",
    "Established outlets with editorial standards and a corrections policy; IFCN-signatory fact-checkers.",
  ],
  [
    "T3",
    "Reference works and other news: encyclopedias, trade press, think tanks, regional outlets.",
  ],
  [
    "T4",
    "Blogs, forums, social media, aggregators, unknown domains, and content farms.",
  ],
] as const;

const CONFIDENCE_ROWS = [
  [
    "High",
    "Total weight at least 2.5, at least 3 independent domains, agreement at least 0.8, and at least one direct T1 or T2 item.",
  ],
  [
    "Medium",
    "Total weight at least 1.5, at least 2 independent domains, and agreement at least 0.6.",
  ],
  ["Low", "Any other case with enough evidence to score."],
] as const;

export default function HowItWorksPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <p className="text-sm font-medium text-blue-700">
        <Link className="hover:underline" href="/">
          Back to a new check
        </Link>
      </p>

      <h1 className="mt-3 text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
        How we score claims
      </h1>
      <p className="mt-3 text-base leading-relaxed text-slate-600">
        The language model never chooses the final score. It extracts claims and
        classifies evidence. A deterministic function in code turns the
        classified evidence into a score, a label, and a confidence level.
      </p>

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-slate-900">The pipeline</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
          <li>
            <strong>Ingest.</strong> The submitted text is validated and treated
            as untrusted data.
          </li>
          <li>
            <strong>Extract claims.</strong> At most five atomic,
            self-contained claims are extracted. Opinions, predictions, and
            satire are marked not checkable and excluded from scoring.
          </li>
          <li>
            <strong>Generate queries.</strong> Each claim gets two to four
            neutral, adversarial, and primary-source search queries.
          </li>
          <li>
            <strong>Search and read.</strong> Results from the configured search
            providers are merged and deduplicated by canonical URL. At most six
            sources are read per claim, with at most one per registrable domain.
          </li>
          <li>
            <strong>Classify evidence.</strong> For each source, the model
            returns a stance, directness, one verbatim quote, and a short
            rationale.
          </li>
          <li>
            <strong>Verify citations.</strong> Every quote must be a verbatim
            substring of the fetched passages after whitespace and quote-mark
            normalization. Quotes that fail are dropped.
          </li>
          <li>
            <strong>Score and explain.</strong> The score is computed from the
            retained evidence. The model writes a short explanation that may
            only cite retained evidence IDs.
          </li>
        </ol>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-slate-900">
          Scoring formula
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          Each non-neutral evidence item gets a weight from its source tier and
          its directness. Neutral items are excluded.
        </p>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-300">
                <th className="py-2 pr-4 font-semibold text-slate-900">Tier</th>
                <th className="py-2 pr-4 font-semibold text-slate-900">
                  Tier weight
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="border-b border-slate-200">
                <td className="py-2 pr-4">T1</td>
                <td className="py-2 pr-4">1.0</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="py-2 pr-4">T2</td>
                <td className="py-2 pr-4">0.7</td>
              </tr>
              <tr className="border-b border-slate-200">
                <td className="py-2 pr-4">T3</td>
                <td className="py-2 pr-4">0.4</td>
              </tr>
              <tr>
                <td className="py-2 pr-4">T4</td>
                <td className="py-2 pr-4">0.15</td>
              </tr>
            </tbody>
          </table>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-slate-700">
          Directness weight is 1.0 for a direct item and 0.5 for an indirect
          item. The item weight is <code>w = tier weight x directness weight</code>
          . Stance sign is +1 for supports and -1 for refutes.
        </p>

        <pre className="mt-3 overflow-x-auto rounded-lg bg-slate-900 p-4 text-xs leading-relaxed text-slate-100">
          <code>{`W     = sum(w)
net   = sum(sign * w) / W
D     = number of independent domains
agree = max(W_supports, W_refutes) / W

if D < 2 or (W < 1.0 and not (D >= 3 and agree >= 0.8 and W >= 0.7)):
    score = null, label = INSUFFICIENT
else:
    score = round(50 + 50 * net)`}</code>
        </pre>

        <p className="mt-3 text-sm leading-relaxed text-slate-700">
          Independence matters. Items are grouped by registrable domain and only
          the highest-weight item per domain counts. Near-duplicate syndicated
          quotes collapse to one item. A verdict therefore needs at least two
          independent domains, not two pages from the same publisher.
        </p>

        <h3 className="mt-6 text-lg font-semibold text-slate-900">
          Labels
        </h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-300">
                <th className="py-2 pr-4 font-semibold text-slate-900">Score</th>
                <th className="py-2 pr-4 font-semibold text-slate-900">Label</th>
              </tr>
            </thead>
            <tbody>
              {LABEL_ROWS.map(([score, label]) => (
                <tr className="border-b border-slate-200 last:border-0" key={label}>
                  <td className="py-2 pr-4">{score}</td>
                  <td className="py-2 pr-4">{label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <h3 className="mt-6 text-lg font-semibold text-slate-900">
          Confidence
        </h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-300">
                <th className="py-2 pr-4 font-semibold text-slate-900">Level</th>
                <th className="py-2 pr-4 font-semibold text-slate-900">
                  Condition
                </th>
              </tr>
            </thead>
            <tbody>
              {CONFIDENCE_ROWS.map(([level, condition]) => (
                <tr className="border-b border-slate-200 last:border-0" key={level}>
                  <td className="py-2 pr-4 align-top">{level}</td>
                  <td className="py-2 pr-4">{condition}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-slate-700">
          For multi-claim input, only checkable claims with a score participate
          in the overall result. The aggregate weights each claim by the square
          of its centrality and is capped so a weak central claim cannot be
          hidden by strong minor claims.
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-slate-900">Source tiers</h2>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-300">
                <th className="py-2 pr-4 font-semibold text-slate-900">Tier</th>
                <th className="py-2 pr-4 font-semibold text-slate-900">
                  Definition
                </th>
              </tr>
            </thead>
            <tbody>
              {TIER_ROWS.map(([tier, definition]) => (
                <tr className="border-b border-slate-200 last:border-0" key={tier}>
                  <td className="py-2 pr-4 align-top">{tier}</td>
                  <td className="py-2 pr-4">{definition}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          Unknown domains default to T4. An unknown domain may be promoted to T3
          at most; T1 and T2 come only from the static list and TLD rules.
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-slate-900">Limitations</h2>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
          <li>
            The result reflects the sources that were retrieved and read, not
            all available evidence. Missing evidence is reported as
            INSUFFICIENT, not as support.
          </li>
          <li>
            Search providers can miss relevant sources, and paywalled or
            JavaScript-heavy pages may be read only as snippets.
          </li>
          <li>
            Classification is probabilistic. The citation check rejects
            fabricated quotes, but it cannot guarantee that every retained quote
            is used fairly.
          </li>
          <li>
            Scores are not statements of absolute truth. Use calibrated
            language: the evidence supports or contradicts a claim.
          </li>
          <li>
            This is a local portfolio project. It is not a professional
            fact-checking service and should not be used for high-stakes
            decisions.
          </li>
        </ul>
      </section>

      <p className="mt-8 text-sm text-slate-500">
        The same rubric is implemented in{" "}
        <code className="rounded bg-slate-100 px-1 py-0.5">
          src/lib/pipeline/score.ts
        </code>{" "}
        and its configuration in{" "}
        <code className="rounded bg-slate-100 px-1 py-0.5">
          src/lib/pipeline/scoring-config.ts
        </code>
        .
      </p>
    </main>
  );
}

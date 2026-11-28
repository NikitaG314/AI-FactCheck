import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { UI_TEXT, type UiLang } from "@/lib/i18n";
import type {
  ClaimResult,
  EvidenceItem,
  Label,
  OverallResult,
} from "@/lib/pipeline/types";
import { safeHttpUrl } from "@/lib/search/http";

const LABEL_STYLES: Record<Label, string> = {
  SUPPORTED: "border-emerald-300/80 bg-emerald-50 text-emerald-950",
  MOSTLY_SUPPORTED: "border-lime-300/80 bg-lime-50 text-lime-950",
  MIXED: "border-amber-300/80 bg-amber-50 text-amber-950",
  MOSTLY_REFUTED: "border-orange-300/80 bg-orange-50 text-orange-950",
  REFUTED: "border-rose-300/80 bg-rose-50 text-rose-950",
  INSUFFICIENT: "border-stone-300/80 bg-stone-100 text-stone-800",
};

function formatDate(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toISOString().slice(0, 10);
}

function ScoreBadge({
  label,
  score,
  lang,
}: {
  label: Label;
  score: number | null;
  lang: UiLang;
}) {
  const t = UI_TEXT[lang];
  return (
    <div className="flex flex-wrap items-baseline gap-3">
      <span className="font-display text-4xl font-semibold tracking-tight text-stone-950 tabular-nums">
        {score === null ? t.na : score}
      </span>
      {score !== null && (
        <span className="font-mono-code text-xs text-stone-500">{t.outOf100}</span>
      )}
      <span
        className={`rounded-full border px-3 py-1 text-xs font-semibold ${LABEL_STYLES[label]}`}
      >
        {t.labels[label]}
      </span>
    </div>
  );
}

function EvidenceRow({ item, lang }: { item: EvidenceItem; lang: UiLang }) {
  const t = UI_TEXT[lang];
  const stanceStyles =
    item.stance === "supports"
      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
      : item.stance === "refutes"
        ? "border-rose-200 bg-rose-50 text-rose-900"
        : "border-stone-200 bg-stone-100 text-stone-700";

  return (
    <li className="rounded-xl border border-stone-200/90 bg-stone-50/40 p-4 transition-colors hover:bg-stone-50/80">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-stone-900">{item.domain}</span>
        <span className="rounded-md border border-stone-200 bg-white px-1.5 py-0.5 font-mono-code text-[11px] font-medium text-stone-700">
          {t.tierPrefix} {item.tier}
        </span>
        <span
          className={`rounded-full border px-2 py-0.5 text-xs font-medium ${stanceStyles}`}
        >
          {t.stance[item.stance]}
        </span>
        <span className="rounded-full border border-stone-200 bg-white px-2 py-0.5 text-xs font-medium text-stone-600">
          {t.directness[item.directness]}
        </span>
      </div>

      {item.quote.length > 0 ? (
        <blockquote className="mt-3 border-l-2 border-stone-300 bg-white px-3.5 py-2.5 text-sm italic leading-relaxed text-stone-800">
          {item.quote}
        </blockquote>
      ) : (
        <p className="mt-3 text-sm text-stone-500">{t.noQuote}</p>
      )}

      <p className="mt-2.5 text-sm leading-relaxed text-stone-600">{item.rationale}</p>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-code text-[11px] text-stone-500">
        <a
          className="inline-flex items-center gap-1 font-sans text-xs font-medium text-blue-700 hover:underline"
          href={safeHttpUrl(item.sourceUrl) ?? "#"}
          target="_blank"
          rel="noreferrer"
        >
          {t.openSource}
          <ArrowUpRight aria-hidden="true" className="h-3.5 w-3.5" />
        </a>
        <span>
          {t.retrieved} {formatDate(item.retrievedAt)}
        </span>
        <span>{item.fullText ? t.fullText : t.searchSnippet}</span>
      </div>
    </li>
  );
}

function ClaimCard({
  result,
  index,
  lang,
}: {
  result: ClaimResult;
  index: number;
  lang: UiLang;
}) {
  const t = UI_TEXT[lang];
  return (
    <article className="rounded-2xl border border-stone-200/90 bg-white p-6 shadow-[0_1px_4px_rgba(20,22,25,0.03)]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <p className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-stone-400">
            {t.claimPrefix} {index + 1}
          </p>
          <h3 className="font-display mt-1 text-xl font-medium leading-snug text-stone-950">
            {result.claim.text}
          </h3>
        </div>
        <div className="shrink-0 sm:text-right">
          <ScoreBadge label={result.label} score={result.score} lang={lang} />
          <p className="mt-1 text-xs text-stone-500">
            {t.confidence[result.confidence]}
          </p>
        </div>
      </div>

      {!result.claim.checkable && (
        <p className="mt-3 rounded-xl border border-stone-200 bg-stone-50 px-3.5 py-2.5 text-sm text-stone-700">
          {t.notScoredPrefix}{" "}
          {result.claim.notCheckableReason ?? t.notCheckableDefault}
        </p>
      )}

      {result.explanation && (
        <p className="mt-4 text-sm leading-relaxed text-stone-700">
          {result.explanation}
        </p>
      )}

      <h4 className="mt-5 font-mono-code text-[11px] font-semibold uppercase tracking-wider text-stone-400">
        {t.evidenceHeading}
      </h4>
      {result.evidence.length === 0 ? (
        <p className="mt-2 text-sm text-stone-500">{t.noRetainedEvidence}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {result.evidence.map((item) => (
            <EvidenceRow key={item.id} item={item} lang={lang} />
          ))}
        </ul>
      )}
    </article>
  );
}

export interface ResultViewProps {
  overall: OverallResult;
  claims: ClaimResult[];
  slug?: string;
  lang?: UiLang;
}

export function ResultView({
  overall,
  claims,
  slug,
  lang = "en",
}: ResultViewProps) {
  const t = UI_TEXT[lang];
  return (
    <div className="space-y-5">
      <div className="rounded-[1.5rem] bg-stone-200/60 p-1.5 ring-1 ring-stone-900/5">
        <section
          aria-label={t.overallResult}
          className="rounded-[calc(1.5rem-0.375rem)] bg-white p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_2px_10px_rgba(20,22,25,0.04)]"
        >
          <p className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-stone-400">
            {t.overallResult}
          </p>
          <div className="mt-2">
            <ScoreBadge label={overall.label} score={overall.score} lang={lang} />
          </div>
          <p className="mt-2.5 text-sm text-stone-600">
            {t.confidence[overall.confidence]}
            {overall.partial ? t.partialSuffix : "."}
          </p>
          {slug && (
            <Link
              className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-blue-700 underline decoration-blue-700/30 underline-offset-4 transition-colors hover:text-blue-900"
              href={`/c/${slug}`}
            >
              {t.viewFullResult}
            </Link>
          )}
        </section>
      </div>

      {claims.map((result, index) => (
        <ClaimCard key={result.claim.id} result={result} index={index} lang={lang} />
      ))}
    </div>
  );
}

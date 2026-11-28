import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { UI_TEXT, type UiLang } from "@/lib/i18n";
import { safeHttpUrl } from "@/lib/search/http";
import type {
  ClaimResult,
  EvidenceItem,
  Label,
  OverallResult,
} from "@/lib/pipeline/types";

const LABEL_STYLES: Record<Label, string> = {
  SUPPORTED: "border-emerald-300 bg-emerald-50 text-emerald-900",
  MOSTLY_SUPPORTED: "border-lime-300 bg-lime-50 text-lime-900",
  MIXED: "border-amber-300 bg-amber-50 text-amber-900",
  MOSTLY_REFUTED: "border-orange-300 bg-orange-50 text-orange-900",
  REFUTED: "border-rose-300 bg-rose-50 text-rose-900",
  INSUFFICIENT: "border-slate-300 bg-slate-50 text-slate-800",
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
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-4xl font-bold tracking-tight text-slate-900">
        {score === null ? t.na : score}
      </span>
      {score !== null && (
        <span className="text-sm text-slate-500">{t.outOf100}</span>
      )}
      <span
        className={`rounded-full border px-3 py-1 text-sm font-semibold ${LABEL_STYLES[label]}`}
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
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : item.stance === "refutes"
        ? "border-rose-200 bg-rose-50 text-rose-800"
        : "border-slate-200 bg-slate-50 text-slate-700";

  return (
    <li className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-semibold text-slate-900">{item.domain}</span>
        <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs font-medium text-slate-700">
          {t.tierPrefix} {item.tier}
        </span>
        <span
          className={`rounded border px-1.5 py-0.5 text-xs font-medium ${stanceStyles}`}
        >
          {t.stance[item.stance]}
        </span>
        <span className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-xs font-medium text-slate-700">
          {t.directness[item.directness]}
        </span>
      </div>

      {item.quote.length > 0 ? (
        <blockquote className="mt-3 border-l-2 border-slate-300 bg-slate-50 px-3 py-2 text-sm italic text-slate-800">
          {item.quote}
        </blockquote>
      ) : (
        <p className="mt-3 text-sm text-slate-500">{t.noQuote}</p>
      )}

      <p className="mt-2 text-sm text-slate-600">{item.rationale}</p>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
        <a
          className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"
          href={safeHttpUrl(item.sourceUrl) ?? "#"}
          target="_blank"
          rel="noreferrer"
        >
          {t.openSource}
          <ExternalLink aria-hidden="true" className="h-3 w-3" />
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
    <article className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            {t.claimPrefix} {index + 1}
          </p>
          <h3 className="mt-1 text-base font-semibold text-slate-900">
            {result.claim.text}
          </h3>
        </div>
        <div className="shrink-0 text-right">
          <ScoreBadge label={result.label} score={result.score} lang={lang} />
          <p className="mt-1 text-xs text-slate-500">
            {t.confidence[result.confidence]}
          </p>
        </div>
      </div>

      {!result.claim.checkable && (
        <p className="mt-3 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
          {t.notScoredPrefix}{" "}
          {result.claim.notCheckableReason ?? t.notCheckableDefault}
        </p>
      )}

      {result.explanation && (
        <p className="mt-3 text-sm leading-relaxed text-slate-700">
          {result.explanation}
        </p>
      )}

      <h4 className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">
        {t.evidenceHeading}
      </h4>
      {result.evidence.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">{t.noRetainedEvidence}</p>
      ) : (
        <ul className="mt-2 space-y-3">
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
      <section
        aria-label={t.overallResult}
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          {t.overallResult}
        </p>
        <div className="mt-2">
          <ScoreBadge label={overall.label} score={overall.score} lang={lang} />
        </div>
        <p className="mt-2 text-sm text-slate-600">
          {t.confidence[overall.confidence]}
          {overall.partial ? t.partialSuffix : "."}
        </p>
        {slug && (
          <Link
            className="mt-3 inline-block text-sm font-medium text-blue-700 hover:underline"
            href={`/c/${slug}`}
          >
            {t.viewFullResult}
          </Link>
        )}
      </section>

      {claims.map((result, index) => (
        <ClaimCard key={result.claim.id} result={result} index={index} lang={lang} />
      ))}
    </div>
  );
}

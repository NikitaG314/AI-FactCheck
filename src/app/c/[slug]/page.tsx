import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { db } from "@/db/client";
import { getCheckBySlug } from "@/db/repository";
import { DeleteCheckButton } from "@/components/delete-check-button";
import { ResultView } from "@/components/result-view";
import { TracePanel } from "@/components/trace-panel";
import { UI_TEXT } from "@/lib/i18n";
import { getUiLang } from "@/lib/i18n-server";
import { isSafeSlug } from "@/lib/security/slug";

export const dynamic = "force-dynamic";

function formatDate(value: string): string {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : parsed.toISOString().replace("T", " ").slice(0, 16) + " UTC";
}

export default async function ResultPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  if (!isSafeSlug(slug)) {
    notFound();
  }
  const [check, lang] = await Promise.all([getCheckBySlug(db, slug), getUiLang()]);
  const t = UI_TEXT[lang];

  if (!check) {
    notFound();
  }

  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-16 pt-10">
      <div className="mb-6">
        <Link
          className="text-sm font-medium text-blue-700 underline decoration-blue-700/30 underline-offset-4 hover:text-blue-900"
          href="/"
        >
          {t.backToNewCheck}
        </Link>
      </div>

      <header className="mb-8">
        <p className="font-mono-code text-[11px] font-semibold uppercase tracking-wider text-stone-400">
          {t.storedResult}
        </p>
        <h1 className="font-display mt-1.5 break-words text-3xl font-medium tracking-tight text-stone-950">
          {check.inputType === "url"
            ? (check.sourceUrl ?? check.inputText.slice(0, 160))
            : check.inputText}
        </h1>
        {check.inputType === "url" && (
          <p className="mt-2 line-clamp-3 text-sm text-stone-600">
            {check.inputText}
          </p>
        )}
        <p className="mt-2.5 font-mono-code text-xs text-stone-500">
          {t.checkedAt} {formatDate(check.createdAt)}
          {check.latencyMs !== null
            ? ` ${t.inSecondsPrefix} ${(check.latencyMs / 1000).toFixed(1)} s`
            : ""}
          {check.costUsd !== null
            ? `, ${t.estimatedCostPrefix} $${check.costUsd.toFixed(4)}`
            : ""}
          .
        </p>
        {check.status === "failed" && (
          <p className="mt-3 rounded-xl border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-900">
            {t.failedCheck}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {(["json", "html"] as const).map((format) => (
            <a
              key={format}
              className="inline-flex items-center gap-2 rounded-full border border-stone-200 bg-white px-4 py-1.5 text-sm font-medium text-stone-700 transition-all duration-200 ease-fluid hover:bg-stone-50 active:scale-[0.98]"
              download
              href={`/api/c/${check.slug}/export?format=${format}`}
            >
              <Download aria-hidden="true" className="h-4 w-4" />
              {t.exportLabel} {format.toUpperCase()}
            </a>
          ))}
          <DeleteCheckButton lang={lang} slug={check.slug} />
        </div>
      </header>

      <ResultView claims={check.claims} lang={lang} overall={check.overall} />

      <TracePanel lang={lang} trace={check.trace} />

      <p className="mt-6 text-sm text-slate-500">
        {t.resultFooterBefore}{" "}
        <Link
          className="font-medium text-blue-700 hover:underline"
          href="/how-it-works"
        >
          {t.resultFooterLink}
        </Link>{" "}
        {t.resultFooterAfter}
      </p>
    </main>
  );
}

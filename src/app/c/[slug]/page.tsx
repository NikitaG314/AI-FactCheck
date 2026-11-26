import Link from "next/link";
import { notFound } from "next/navigation";
import { Download } from "lucide-react";
import { db } from "@/db/client";
import { getCheckBySlug } from "@/db/repository";
import { DeleteCheckButton } from "@/components/delete-check-button";
import { ResultView } from "@/components/result-view";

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
  const check = await getCheckBySlug(db, slug);

  if (!check) {
    notFound();
  }

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <div className="mb-6">
        <Link
          className="text-sm font-medium text-blue-700 hover:underline"
          href="/"
        >
          Back to a new check
        </Link>
      </div>

      <header className="mb-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Stored result
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
          {check.inputText}
        </h1>
        <p className="mt-2 text-sm text-slate-500">
          Checked {formatDate(check.createdAt)}
          {check.latencyMs !== null
            ? ` in ${(check.latencyMs / 1000).toFixed(1)} s`
            : ""}
          {check.costUsd !== null
            ? `, estimated cost $${check.costUsd.toFixed(4)}`
            : ""}
          .
        </p>
        {check.status === "failed" && (
          <p className="mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-sm text-rose-900">
            This check did not complete. No verdict is available.
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <a
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            download
            href={`/api/c/${check.slug}/export?format=json`}
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            Export JSON
          </a>
          <a
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            download
            href={`/api/c/${check.slug}/export?format=html`}
          >
            <Download aria-hidden="true" className="h-4 w-4" />
            Export HTML
          </a>
          <DeleteCheckButton slug={check.slug} />
        </div>
      </header>

      <ResultView claims={check.claims} overall={check.overall} />

      <p className="mt-6 text-sm text-slate-500">
        Scores are computed from the cited evidence above. Read{" "}
        <Link
          className="font-medium text-blue-700 hover:underline"
          href="/how-it-works"
        >
          how we score claims
        </Link>{" "}
        for the rubric and limitations.
      </p>
    </main>
  );
}

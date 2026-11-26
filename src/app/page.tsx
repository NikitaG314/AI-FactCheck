import Link from "next/link";
import { CheckForm } from "@/components/check-form";
import { loadCuratedClaims } from "@/lib/replay/curated";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const replayMode = process.env["REPLAY_MODE"] === "replay";
  const curated = replayMode
    ? await loadCuratedClaims(process.env["REPLAY_DIR"] ?? "fixtures/replay")
    : [];
  const replayRecordedAt = curated[0]?.recordedAt ?? null;

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <header className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          Check a claim against cited evidence
        </h1>
        <p className="mt-3 text-base leading-relaxed text-slate-600">
          Submit a factual claim. The system extracts atomic claims, retrieves
          sources, classifies the evidence, and computes a score in code. Every
          result is limited to the sources shown on the result page.
        </p>
        <p className="mt-2 text-sm text-slate-500">
          Automated analysis, not a substitute for professional fact-checking.{" "}
          <Link className="font-medium text-blue-700 hover:underline" href="/how-it-works">
            How we score claims
          </Link>
        </p>
      </header>

      <CheckForm
        curated={curated}
        replayMode={replayMode}
        replayRecordedAt={replayRecordedAt}
      />
    </main>
  );
}

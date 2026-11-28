import Link from "next/link";
import { CheckForm } from "@/components/check-form";
import { UI_TEXT } from "@/lib/i18n";
import { getUiLang } from "@/lib/i18n-server";
import { loadCuratedClaims } from "@/lib/replay/curated";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const lang = await getUiLang();
  const t = UI_TEXT[lang];
  const replayMode = process.env["REPLAY_MODE"] === "replay";
  const curated = replayMode
    ? await loadCuratedClaims(process.env["REPLAY_DIR"] ?? "fixtures/replay")
    : [];
  const replayRecordedAt = curated[0]?.recordedAt ?? null;

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <header className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
          {t.homeTitle}
        </h1>
        <p className="mt-3 text-base leading-relaxed text-slate-600">
          {t.homeSubtitle}
        </p>
        <p className="mt-2 text-sm text-slate-500">
          {t.homeDisclaimerPrefix}{" "}
          <Link className="font-medium text-blue-700 hover:underline" href="/how-it-works">
            {t.homeHowWeScore}
          </Link>
        </p>
      </header>

      <CheckForm
        curated={curated}
        lang={lang}
        replayMode={replayMode}
        replayRecordedAt={replayRecordedAt}
      />
    </main>
  );
}

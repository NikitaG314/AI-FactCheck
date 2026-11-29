import Link from "next/link";
import { CheckForm } from "@/components/check-form";
import { LLM_PROVIDERS, type LlmProviderName } from "@/lib/api/check-request";
import { UI_TEXT } from "@/lib/i18n";
import { getUiLang } from "@/lib/i18n-server";
import { getRoleModels } from "@/lib/llm/config";
import { getKnownModels } from "@/lib/llm/pricing";
import { loadCuratedClaims } from "@/lib/replay/curated";

export const dynamic = "force-dynamic";

function resolveDefaultProvider(raw: string | undefined): LlmProviderName {
  const candidate = raw?.toLowerCase();
  return LLM_PROVIDERS.includes(candidate as LlmProviderName)
    ? (candidate as LlmProviderName)
    : "openrouter";
}

export default async function HomePage() {
  const lang = await getUiLang();
  const t = UI_TEXT[lang];
  const replayMode = process.env["REPLAY_MODE"] === "replay";
  const curated = replayMode
    ? await loadCuratedClaims(process.env["REPLAY_DIR"] ?? "fixtures/replay")
    : [];
  const replayRecordedAt = curated[0]?.recordedAt ?? null;
  const defaultLlmProvider = resolveDefaultProvider(process.env["LLM_PROVIDER"]);
  const roleModels = getRoleModels();
  const modelOptions = Array.from(
    new Set([...roleModels.fast, ...roleModels.strong, ...getKnownModels()]),
  );

  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-16 pt-12 sm:pt-16">
      <header className="mb-10 max-w-2xl animate-enter">
        <span className="inline-flex items-center rounded-full border border-stone-200 bg-white px-3 py-1 font-mono-code text-[10px] font-medium uppercase tracking-[0.18em] text-stone-600 shadow-[0_1px_2px_rgba(20,22,25,0.03)]">
          {lang === "ru"
            ? "ДЕТЕРМИНИРОВАННАЯ ОЦЕНКА · ЦИТАТЫ"
            : "DETERMINISTIC SCORING · CITED EVIDENCE"}
        </span>
        <h1 className="font-display mt-4 text-4xl font-medium tracking-tight text-stone-950 sm:text-5xl sm:leading-[1.08]">
          {t.homeTitle}
        </h1>
        <p className="mt-4 text-base leading-relaxed text-stone-600 sm:text-lg">
          {t.homeSubtitle}
        </p>
        <p className="mt-3 text-sm text-stone-500">
          {t.homeDisclaimerPrefix}{" "}
          <Link
            className="font-medium text-blue-700 underline decoration-blue-700/30 underline-offset-4 transition-colors hover:text-blue-900 hover:decoration-blue-900"
            href="/how-it-works"
          >
            {t.homeHowWeScore}
          </Link>
        </p>
      </header>

      <CheckForm
        curated={curated}
        defaultLlmProvider={defaultLlmProvider}
        lang={lang}
        modelOptions={modelOptions}
        replayMode={replayMode}
        replayRecordedAt={replayRecordedAt}
      />
    </main>
  );
}

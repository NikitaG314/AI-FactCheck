import Link from "next/link";
import type { UiLang } from "@/lib/i18n";
import { getUiLang } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

const LABEL_ROWS = [
  ["85-100", "SUPPORTED"],
  ["65-84", "MOSTLY_SUPPORTED"],
  ["36-64", "MIXED"],
  ["16-35", "MOSTLY_REFUTED"],
  ["0-15", "REFUTED"],
] as const;

const CONTENT: Record<
  UiLang,
  {
    back: string;
    title: string;
    intro: string;
    pipelineHeading: string;
    pipelineSteps: Array<[string, string]>;
    formulaHeading: string;
    formulaIntro: string;
    tierHeader: string;
    tierWeightHeader: string;
    directnessPrefix: string;
    directnessFormula: string;
    directnessSuffix: string;
    independence: string;
    labelsHeading: string;
    scoreHeader: string;
    labelHeader: string;
    confidenceHeading: string;
    levelHeader: string;
    conditionHeader: string;
    confidenceRows: Array<[string, string]>;
    multiClaim: string;
    tiersHeading: string;
    definitionHeader: string;
    tierRows: Array<[string, string]>;
    unknownDomains: string;
    limitationsHeading: string;
    limitations: string[];
  }
> = {
  en: {
    back: "Back to a new check",
    title: "How we score claims",
    intro:
      "The language model never chooses the final score. It extracts claims and classifies evidence. A deterministic function in code turns the classified evidence into a score, a label, and a confidence level.",
    pipelineHeading: "The pipeline",
    pipelineSteps: [
      ["Ingest.", "The submitted text is validated and treated as untrusted data."],
      [
        "Extract claims.",
        "At most five atomic, self-contained claims are extracted. Opinions, predictions, and satire are marked not checkable and excluded from scoring.",
      ],
      [
        "Generate queries.",
        "Each claim gets two to four neutral, adversarial, and primary-source search queries.",
      ],
      [
        "Search and read.",
        "Results from the configured search providers are merged and deduplicated by canonical URL. At most six sources are read per claim, with at most one per registrable domain.",
      ],
      [
        "Classify evidence.",
        "For each source, the model returns a stance, directness, one verbatim quote, and a short rationale.",
      ],
      [
        "Verify citations.",
        "Every quote must be a verbatim substring of the fetched passages after whitespace and quote-mark normalization. Quotes that fail are dropped.",
      ],
      [
        "Score and explain.",
        "The score is computed from the retained evidence. The model writes a short explanation that may only cite retained evidence IDs.",
      ],
    ],
    formulaHeading: "Scoring formula",
    formulaIntro:
      "Each non-neutral evidence item gets a weight from its source tier and its directness. Neutral items are excluded.",
    tierHeader: "Tier",
    tierWeightHeader: "Tier weight",
    directnessPrefix:
      "Directness weight is 1.0 for a direct item and 0.5 for an indirect item. The item weight is",
    directnessFormula: "w = tier weight x directness weight",
    directnessSuffix: ". Stance sign is +1 for supports and -1 for refutes.",
    independence:
      "Independence matters. Items are grouped by registrable domain and only the highest-weight item per domain counts. Near-duplicate syndicated quotes collapse to one item. A verdict therefore needs at least two independent domains, not two pages from the same publisher.",
    labelsHeading: "Labels",
    scoreHeader: "Score",
    labelHeader: "Label",
    confidenceHeading: "Confidence",
    levelHeader: "Level",
    conditionHeader: "Condition",
    confidenceRows: [
      [
        "High",
        "Total weight at least 2.5, at least 3 independent domains, agreement at least 0.8, and at least one direct T1 or T2 item.",
      ],
      [
        "Medium",
        "Total weight at least 1.5, at least 2 independent domains, and agreement at least 0.6.",
      ],
      ["Low", "Any other case with enough evidence to score."],
    ],
    multiClaim:
      "For multi-claim input, only checkable claims with a score participate in the overall result. The aggregate weights each claim by the square of its centrality and is capped so a weak central claim cannot be hidden by strong minor claims.",
    tiersHeading: "Source tiers",
    definitionHeader: "Definition",
    tierRows: [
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
    ],
    unknownDomains:
      "Unknown domains default to T4. An unknown domain may be promoted to T3 at most; T1 and T2 come only from the static list and TLD rules.",
    limitationsHeading: "Limitations",
    limitations: [
      "The result reflects the sources that were retrieved and read, not all available evidence. Missing evidence is reported as INSUFFICIENT, not as support.",
      "Search providers can miss relevant sources, and paywalled or JavaScript-heavy pages may be read only as snippets.",
      "Classification is probabilistic. The citation check rejects fabricated quotes, but it cannot guarantee that every retained quote is used fairly.",
      "Scores are not statements of absolute truth. Use calibrated language: the evidence supports or contradicts a claim.",
      "This is a local portfolio project. It is not a professional fact-checking service and should not be used for high-stakes decisions.",
    ],
  },
  ru: {
    back: "Вернуться к проверке",
    title: "Как рассчитывается оценка",
    intro:
      "Языковая модель никогда не выбирает итоговый балл. Она только выделяет утверждения и классифицирует фрагменты источников. Детерминированная функция в коде вычисляет балл, метку вердикта и уровень уверенности.",
    pipelineHeading: "Этапы пайплайна",
    pipelineSteps: [
      ["Приём входа.", "Текст или URL проходит валидацию и обрабатывается как недоверенные данные."],
      [
        "Выделение тезисов.",
        "Извлекается до пяти атомарных проверяемых утверждений. Мнения, прогнозы и сатира помечаются как непроверяемые и не оцениваются.",
      ],
      [
        "Генерация запросов.",
        "Для каждого тезиса формируется от двух до четырёх поисковых запросов: нейтральный, опровергающий и к первоисточникам.",
      ],
      [
        "Поиск и чтение.",
        "Результаты поисковых провайдеров объединяются и очищаются от дублей. Читается до шести источников на тезис, не более одного на домен.",
      ],
      [
        "Классификация.",
        "Для каждого источника модель определяет позицию (подтверждает / опровергает / нейтрально), прямоту, точную цитату и краткое обоснование.",
      ],
      [
        "Проверка цитат.",
        "Каждая цитата обязана быть дословной подстрокой извлечённого текста после нормализации пробелов и кавычек. Выдуманные цитаты отбрасываются.",
      ],
      [
        "Оценка и объяснение.",
        "Балл вычисляется в коде по сохранённым цитатам. Модель пишет краткое объяснение со ссылками только на проверенные ID источников.",
      ],
    ],
    formulaHeading: "Формула расчёта",
    formulaIntro:
      "Каждый не-нейтральный фрагмент получает вес на основе уровня источника и прямоты доказательства. Нейтральные фрагменты исключаются.",
    tierHeader: "Уровень",
    tierWeightHeader: "Вес уровня",
    directnessPrefix:
      "Вес прямоты равен 1.0 для прямого доказательства и 0.5 для косвенного. Вес элемента:",
    directnessFormula: "w = вес уровня x вес прямоты",
    directnessSuffix: ". Знак позиции: +1 (подтверждает) или -1 (опровергает).",
    independence:
      "Важна независимость источников. Записи группируются по домену (учитывается только самый весомый фрагмент с домена), а повторяющиеся синдицированные цитаты схлопываются в одну.",
    labelsHeading: "Метки вердикта",
    scoreHeader: "Балл",
    labelHeader: "Метка",
    confidenceHeading: "Уверенность",
    levelHeader: "Уровень",
    conditionHeader: "Условие",
    confidenceRows: [
      [
        "Высокая",
        "Суммарный вес >= 2.5, >= 3 независимых доменов, согласие >= 0.8 и хотя бы один прямой источник уровня T1 или T2.",
      ],
      [
        "Средняя",
        "Суммарный вес >= 1.5, >= 2 независимых доменов и согласие >= 0.6.",
      ],
      ["Низкая", "Любой другой случай, где достаточно данных для оценки."],
    ],
    multiClaim:
      "При нескольких тезисах в общий итог попадают только проверяемые тезисы с оценкой. Итоговый балл взвешивается по квадрату центральности тезиса и ограничивается, чтобы второстепенные тезисы не скрывали слабый главный.",
    tiersHeading: "Уровни источников",
    definitionHeader: "Описание",
    tierRows: [
      [
        "T1",
        "Первоисточники и официальные органы: государственные и межправительственные организации, статистические ведомства, суды, рецензируемые научные журналы.",
      ],
      [
        "T2",
        "Крупные издания с редакционными стандартами и политикой исправлений; фактчекеры из списка IFCN.",
      ],
      [
        "T3",
        "Справочники, энциклопедии, отраслевая пресса, аналитические центры и региональные СМИ.",
      ],
      [
        "T4",
        "Блоги, форумы, соцсети, агрегаторы, неизвестные домены и контент-фермы.",
      ],
    ],
    unknownDomains:
      "Неизвестные домены по умолчанию получают уровень T4 (могут быть повышены максимум до T3; уровни T1 и T2 задаются только статическим списком и правилами TLD).",
    limitationsHeading: "Ограничения",
    limitations: [
      "Результат отражает только найденные и прочитанные источники, а не всю существующую информацию. При нехватке данных выводится INSUFFICIENT.",
      "Поисковики могут пропустить важные страницы, а закрытые подпиской или тяжёлые JS-сайты читаются только по сниппетам.",
      "Классификация носит вероятностный характер. Проверка цитат отсекает выдумки, но не гарантирует контекстную полноту каждой цитаты.",
      "Оценка не является абсолютной истиной — используйте взвешенные формулировки («источники подтверждают» или «опровергают»).",
      "Это локальный инженерный проект для портфолио, а не профессиональный сервис фактчекинга.",
    ],
  },
};

export default async function HowItWorksPage() {
  const lang = await getUiLang();
  const c = CONTENT[lang];

  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-16 pt-10">
      <p className="text-sm font-medium text-blue-700">
        <Link
          className="underline decoration-blue-700/30 underline-offset-4 hover:text-blue-900"
          href="/"
        >
          {c.back}
        </Link>
      </p>

      <h1 className="font-display mt-3 text-4xl font-medium tracking-tight text-stone-950 sm:text-5xl">
        {c.title}
      </h1>
      <p className="mt-3 text-base leading-relaxed text-slate-600">{c.intro}</p>

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-slate-900">{c.pipelineHeading}</h2>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
          {c.pipelineSteps.map(([title, body]) => (
            <li key={title}>
              <strong>{title}</strong> {body}
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-slate-900">{c.formulaHeading}</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          {c.formulaIntro}
        </p>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-300">
                <th className="py-2 pr-4 font-semibold text-slate-900">
                  {c.tierHeader}
                </th>
                <th className="py-2 pr-4 font-semibold text-slate-900">
                  {c.tierWeightHeader}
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
          {c.directnessPrefix} <code>{c.directnessFormula}</code>
          {c.directnessSuffix}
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
          {c.independence}
        </p>

        <h3 className="mt-6 text-lg font-semibold text-slate-900">
          {c.labelsHeading}
        </h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-300">
                <th className="py-2 pr-4 font-semibold text-slate-900">
                  {c.scoreHeader}
                </th>
                <th className="py-2 pr-4 font-semibold text-slate-900">
                  {c.labelHeader}
                </th>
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
          {c.confidenceHeading}
        </h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-300">
                <th className="py-2 pr-4 font-semibold text-slate-900">
                  {c.levelHeader}
                </th>
                <th className="py-2 pr-4 font-semibold text-slate-900">
                  {c.conditionHeader}
                </th>
              </tr>
            </thead>
            <tbody>
              {c.confidenceRows.map(([level, condition]) => (
                <tr className="border-b border-slate-200 last:border-0" key={level}>
                  <td className="py-2 pr-4 align-top">{level}</td>
                  <td className="py-2 pr-4">{condition}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="mt-3 text-sm leading-relaxed text-slate-700">
          {c.multiClaim}
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-slate-900">{c.tiersHeading}</h2>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-300">
                <th className="py-2 pr-4 font-semibold text-slate-900">
                  {c.tierHeader}
                </th>
                <th className="py-2 pr-4 font-semibold text-slate-900">
                  {c.definitionHeader}
                </th>
              </tr>
            </thead>
            <tbody>
              {c.tierRows.map(([tier, definition]) => (
                <tr className="border-b border-slate-200 last:border-0" key={tier}>
                  <td className="py-2 pr-4 align-top">{tier}</td>
                  <td className="py-2 pr-4">{definition}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          {c.unknownDomains}
        </p>
      </section>

      <section className="mt-8">
        <h2 className="text-xl font-semibold text-slate-900">
          {c.limitationsHeading}
        </h2>
        <ul className="mt-2 list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
          {c.limitations.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>
    </main>
  );
}

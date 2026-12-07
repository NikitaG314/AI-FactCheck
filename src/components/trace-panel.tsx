import { z } from "zod/v4";
import { UI_TEXT, type UiLang } from "@/lib/i18n";

const stepTraceSchema = z.object({
  step: z.string(),
  durationMs: z.number(),
  provider: z.string().optional(),
  model: z.string().optional(),
  tokensIn: z.number().optional(),
  tokensOut: z.number().optional(),
  costUsd: z.number().optional(),
  retries: z.number().optional(),
  error: z.string().optional(),
});

const checkTraceSchema = z.object({
  checkId: z.string(),
  steps: z.array(stepTraceSchema),
  totalDurationMs: z.number(),
  totalCostUsd: z.number(),
  totalTokensIn: z.number(),
  totalTokensOut: z.number(),
});

export function TracePanel({
  trace,
  lang = "en",
}: {
  trace: unknown;
  lang?: UiLang;
}) {
  const parsed = checkTraceSchema.safeParse(trace);
  if (!parsed.success || parsed.data.steps.length === 0) {
    return null;
  }

  const data = parsed.data;
  const t = UI_TEXT[lang];

  return (
    <details className="mt-6 rounded-2xl border border-stone-200/90 bg-white p-5 shadow-[0_1px_4px_rgba(20,22,25,0.03)]">
      <summary className="cursor-pointer font-mono-code text-xs font-semibold uppercase tracking-wider text-stone-600 hover:text-stone-950">
        {t.traceTitle} ({data.steps.length} {t.traceStepsSuffix} ·{" "}
        {data.totalTokensIn + data.totalTokensOut} {t.traceTokensSuffix} · $
        {data.totalCostUsd.toFixed(5)})
      </summary>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full border-collapse text-left font-mono-code text-xs">
          <thead>
            <tr className="border-b border-stone-200 text-stone-500">
              <th className="py-1.5 pr-3">{t.traceColStep}</th>
              <th className="py-1.5 pr-3">{t.traceColModel}</th>
              <th className="py-1.5 pr-3">{t.traceColMs}</th>
              <th className="py-1.5 pr-3">{t.traceColTokens}</th>
              <th className="py-1.5 pr-3">{t.traceColCost}</th>
            </tr>
          </thead>
          <tbody>
            {data.steps.map((step, index) => (
              <tr
                className="border-b border-stone-100 last:border-0"
                key={`${step.step}-${index}`}
              >
                <td className="py-1.5 pr-3 text-stone-800">
                  {step.step}
                  {step.retries ? ` (r${step.retries})` : ""}
                </td>
                <td className="py-1.5 pr-3 text-stone-600">
                  {step.model ?? step.provider ?? "-"}
                </td>
                <td className="py-1.5 pr-3 text-stone-700 tabular-nums">
                  {step.durationMs}
                </td>
                <td className="py-1.5 pr-3 text-stone-700 tabular-nums">
                  {step.tokensIn !== undefined || step.tokensOut !== undefined
                    ? `${step.tokensIn ?? 0}/${step.tokensOut ?? 0}`
                    : "-"}
                </td>
                <td className="py-1.5 pr-3 text-stone-700 tabular-nums">
                  {step.costUsd !== undefined ? `$${step.costUsd.toFixed(5)}` : "-"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

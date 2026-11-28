import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { EvalMetrics } from "./metrics";

export interface GateResult {
  passed: boolean;
  reasons: string[];
}

export const MAX_MACRO_F1_DROP = 0.03;

export function checkRegressionGate(
  baseline: Pick<EvalMetrics, "macroF1" | "falseSupportRate">,
  candidate: Pick<EvalMetrics, "macroF1" | "falseSupportRate">,
): GateResult {
  const reasons: string[] = [];

  if (candidate.macroF1 < baseline.macroF1 - MAX_MACRO_F1_DROP) {
    reasons.push(
      `Macro-F1 dropped by ${((baseline.macroF1 - candidate.macroF1) * 100).toFixed(1)} points (max allowed ${(MAX_MACRO_F1_DROP * 100).toFixed(1)}).`,
    );
  }

  if (candidate.falseSupportRate > baseline.falseSupportRate) {
    reasons.push(
      `False-support rate rose from ${(baseline.falseSupportRate * 100).toFixed(1)}% to ${(candidate.falseSupportRate * 100).toFixed(1)}%.`,
    );
  }

  return { passed: reasons.length === 0, reasons };
}

async function main(): Promise<void> {
  const resultsDir = join("evals", "results");
  const baselinePath = process.argv[2] ?? join(resultsDir, "baseline.json");
  let candidatePath = process.argv[3];

  if (!candidatePath) {
    const files = (await readdir(resultsDir))
      .filter((f) => f.endsWith(".json") && f !== "baseline.json")
      .sort();
    const latest = files.at(-1);
    if (!latest) {
      throw new Error("No candidate eval result found in evals/results/");
    }
    candidatePath = join(resultsDir, latest);
  }

  const baseline = JSON.parse(await readFile(baselinePath, "utf8")) as {
    metrics: EvalMetrics;
  };
  const candidate = JSON.parse(await readFile(candidatePath, "utf8")) as {
    metrics: EvalMetrics;
  };

  const gate = checkRegressionGate(baseline.metrics, candidate.metrics);
  if (!gate.passed) {
    console.error("Eval regression gate FAILED:\n" + gate.reasons.join("\n"));
    process.exit(1);
  }

  console.log("Eval regression gate PASSED.");
}

const isEntry = process.argv[1]?.endsWith("gate.ts");
if (isEntry) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

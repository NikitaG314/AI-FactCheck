import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod/v4";
import { getLLMProvider, type RoleModelMap } from "@/lib/llm";
import { mapWithConcurrency } from "@/lib/pipeline/concurrency";
import { runCheck } from "@/lib/pipeline/run";
import { ReplayStore } from "@/lib/replay";
import { createSearchProviders } from "@/lib/search";
import { loadDataset, type EvalRecord } from "./loader";
import {
  collapseLabel,
  computeEvalMetrics,
  type EvalMetrics,
  type EvalPrediction,
} from "./metrics";

const configSchema = z.object({
  name: z.string().min(1),
  concurrency: z.number().int().min(1).max(10).default(3),
  roleModels: z
    .object({
      fast: z.array(z.string()).optional(),
      strong: z.array(z.string()).optional(),
      vision: z.array(z.string()).optional(),
    })
    .optional(),
});

export interface EvalReport {
  timestamp: string;
  configName: string;
  subset: string;
  gitCommit: string;
  configHash: string;
  datasetHash: string;
  metrics: EvalMetrics;
  predictions: EvalPrediction[];
}

function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 12);
}

function getGitCommit(): string {
  try {
    return execSync("git rev-parse --short HEAD", { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function parseArgs(argv: string[]): {
  subset: "dev" | "test";
  configPath: string;
  limit?: number;
} {
  let subset: "dev" | "test" = "dev";
  let configPath = "evals/configs/baseline.json";
  let limit: number | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--subset" && argv[i + 1]) {
      const val = argv[++i];
      if (val !== "dev" && val !== "test") {
        throw new Error(`Invalid --subset "${val}". Expected dev or test.`);
      }
      subset = val;
    } else if (arg === "--config" && argv[i + 1]) {
      const val = argv[++i]!;
      configPath = val.startsWith("evals/") ? val : join("evals", val);
    } else if (arg === "--limit" && argv[i + 1]) {
      limit = Number(argv[++i]);
    }
  }

  return { subset, configPath, limit };
}

export function renderMarkdownReport(report: EvalReport): string {
  const { metrics } = report;
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  const m = metrics.confusionMatrix;

  const errors = report.predictions
    .filter((p) => collapseLabel(p.predictedLabel) !== p.goldLabel)
    .slice(0, 10);

  const lines = [
    `# Eval Report: ${report.configName} (${report.subset})`,
    "",
    `- Date: ${report.timestamp}`,
    `- Git commit: \`${report.gitCommit}\``,
    `- Config hash: \`${report.configHash}\``,
    `- Dataset hash: \`${report.datasetHash}\``,
    `- Total claims: ${metrics.total}`,
    "",
    "## Summary Metrics",
    "",
    "| Metric | Value |",
    "|--------|-------|",
    `| Accuracy (3-class) | ${pct(metrics.accuracy)} |`,
    `| Macro-F1 | ${pct(metrics.macroF1)} |`,
    `| False-support rate | ${pct(metrics.falseSupportRate)} |`,
    `| Abstain precision | ${pct(metrics.abstainPrecision)} |`,
    `| Citation validity | ${pct(metrics.citationValidityRate)} |`,
    `| Latency p50 / p95 | ${metrics.p50LatencyMs} ms / ${metrics.p95LatencyMs} ms |`,
    `| Cost median / p95 | $${metrics.medianCostUsd.toFixed(5)} / $${metrics.p95CostUsd.toFixed(5)} |`,
    "",
    "## Confusion Matrix (rows = gold, cols = predicted)",
    "",
    "| Gold \\ Predicted | SUPPORTED | REFUTED | INSUFFICIENT |",
    "|---|---|---|---|",
    `| SUPPORTED | ${m.SUPPORTED.SUPPORTED} | ${m.SUPPORTED.REFUTED} | ${m.SUPPORTED.INSUFFICIENT} |`,
    `| REFUTED | ${m.REFUTED.SUPPORTED} | ${m.REFUTED.REFUTED} | ${m.REFUTED.INSUFFICIENT} |`,
    `| INSUFFICIENT | ${m.INSUFFICIENT.SUPPORTED} | ${m.INSUFFICIENT.REFUTED} | ${m.INSUFFICIENT.INSUFFICIENT} |`,
    "",
    "## Top error categories",
    "",
    ...(errors.length === 0
      ? ["No misclassifications in this run."]
      : errors.map(
          (e) =>
            `- \`${e.id}\`: gold=${e.goldLabel}, pred=${e.predictedLabel} (${collapseLabel(e.predictedLabel)}) — ${e.claim}`,
        )),
    "",
  ];

  return lines.join("\n");
}

async function evaluateRecord(
  record: EvalRecord,
  roleModels: Partial<RoleModelMap> | undefined,
  store: ReplayStore,
): Promise<EvalPrediction> {
  try {
    const result = await runCheck(
      { type: "text", text: record.claim },
      {
        llm: getLLMProvider(),
        searchProviders: createSearchProviders(),
        roleModels,
        store: store.mode === "off" ? undefined : store,
        checkId: `eval-${record.id}`,
      },
    );

    const citationsTotal = result.claims.reduce(
      (sum, c) => sum + c.evidence.length + c.citationRejected,
      0,
    );
    const citationsValid = result.claims.reduce(
      (sum, c) => sum + c.evidence.length,
      0,
    );

    return {
      id: record.id,
      claim: record.claim,
      goldLabel: record.gold_label,
      predictedLabel: result.overall.label,
      confidence: result.overall.confidence,
      latencyMs: result.latencyMs,
      costUsd: result.costUsd,
      citationsTotal,
      citationsValid,
    };
  } catch (err) {
    return {
      id: record.id,
      claim: record.claim,
      goldLabel: record.gold_label,
      predictedLabel: "INSUFFICIENT",
      confidence: "low",
      latencyMs: 0,
      costUsd: 0,
      citationsTotal: 0,
      citationsValid: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function main(): Promise<void> {
  const { subset, configPath, limit } = parseArgs(process.argv.slice(2));
  const rawConfig = await readFile(configPath, "utf8");
  const config = configSchema.parse(JSON.parse(rawConfig));

  const datasetPath = join("evals", "dataset", `${subset}.jsonl`);
  const rawDataset = await readFile(datasetPath, "utf8");
  const allRecords = await loadDataset(datasetPath);
  const records = limit ? allRecords.slice(0, limit) : allRecords;

  const store = new ReplayStore({
    mode:
      (process.env["REPLAY_MODE"] as "off" | "record" | "replay" | undefined) ??
      "off",
    scope:
      (process.env["REPLAY_SCOPE"] as "all" | "search_fetch" | undefined) ??
      "search_fetch",
    dir: process.env["REPLAY_DIR"] ?? "evals/cache",
  });

  const predictions = await mapWithConcurrency(
    records,
    config.concurrency,
    (record: EvalRecord) => evaluateRecord(record, config.roleModels, store),
  );

  const metrics = computeEvalMetrics(predictions);
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const report: EvalReport = {
    timestamp,
    configName: config.name,
    subset,
    gitCommit: getGitCommit(),
    configHash: sha256(rawConfig),
    datasetHash: sha256(rawDataset),
    metrics,
    predictions,
  };

  await mkdir(join("evals", "results"), { recursive: true });
  const baseName = `${timestamp}-${config.name}`;
  const jsonPath = join("evals", "results", `${baseName}.json`);
  const mdPath = join("evals", "results", `${baseName}.md`);

  await writeFile(jsonPath, JSON.stringify(report, null, 2), "utf8");
  await writeFile(mdPath, renderMarkdownReport(report), "utf8");

  console.log(`Eval complete: ${jsonPath}`);
  console.log(
    `Accuracy=${(metrics.accuracy * 100).toFixed(1)}% Macro-F1=${(metrics.macroF1 * 100).toFixed(1)}% False-support=${(metrics.falseSupportRate * 100).toFixed(1)}%`,
  );
}

const isEntry = process.argv[1]?.endsWith("run.ts");
if (isEntry) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

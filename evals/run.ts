import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { loadEnvFile } from "node:process";
import { z } from "zod/v4";
import { getLLMProvider, type LLMProvider, type RoleModelMap } from "@/lib/llm";
import { mapWithConcurrency } from "@/lib/pipeline/concurrency";
import { runCheck } from "@/lib/pipeline/run";
import { ReplayStore } from "@/lib/replay";
import {
  findCuratedClaim,
  loadCuratedClaims,
  type CuratedClaim,
} from "@/lib/replay/curated";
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
  maxSources: z.number().int().min(1).max(20).optional(),
  searchProviders: z.array(z.enum(["tavily", "serper", "exa"])).optional(),
  llmProvider: z.enum(["openrouter", "anthropic", "openai", "groq"]).optional(),
  roleModels: z
    .object({
      fast: z.array(z.string()).optional(),
      strong: z.array(z.string()).optional(),
      vision: z.array(z.string()).optional(),
    })
    .optional(),
});

export type EvalConfig = z.infer<typeof configSchema>;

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

export function parseEvalArgs(argv: string[]): {
  subset: "dev" | "test" | "replay";
  configPath: string;
  limit?: number;
  replay: boolean;
} {
  let subset: "dev" | "test" | "replay" = "dev";
  let configPath = "evals/configs/baseline.json";
  let limit: number | undefined;
  let replay = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--subset" && argv[i + 1]) {
      const val = argv[++i];
      if (val !== "dev" && val !== "test" && val !== "replay") {
        throw new Error(`Invalid --subset "${val}". Expected dev, test, or replay.`);
      }
      subset = val;
      if (val === "replay") {
        replay = true;
      }
    } else if (arg === "--config" && argv[i + 1]) {
      const val = argv[i + 1];
      i += 1;
      if (val) {
        configPath = val.startsWith("evals/") ? val : join("evals", val);
      }
    } else if (arg === "--limit" && argv[i + 1]) {
      limit = Number(argv[++i]);
    } else if (arg === "--replay") {
      replay = true;
    }
  }

  return { subset, configPath, limit, replay };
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
    "## Calibration by Confidence",
    "",
    "| Confidence | Count | Correct | Accuracy |",
    "|------------|-------|---------|----------|",
    `| high | ${metrics.calibration.high.count} | ${metrics.calibration.high.correct} | ${pct(metrics.calibration.high.accuracy)} |`,
    `| medium | ${metrics.calibration.medium.count} | ${metrics.calibration.medium.correct} | ${pct(metrics.calibration.medium.accuracy)} |`,
    `| low | ${metrics.calibration.low.count} | ${metrics.calibration.low.correct} | ${pct(metrics.calibration.low.accuracy)} |`,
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
            `- \`${e.id}\`: gold=${e.goldLabel}, pred=${e.predictedLabel} (${collapseLabel(e.predictedLabel)})${e.error ? ` [err: ${e.error}]` : ""} — ${e.claim}`,
        )),
    "",
  ];

  return lines.join("\n");
}

async function evaluateRecord(
  record: EvalRecord,
  config: EvalConfig,
  store: ReplayStore,
  curatedClaims: readonly CuratedClaim[],
): Promise<EvalPrediction> {
  try {
    const allProviders = createSearchProviders(
      store.mode === "replay"
        ? { ...process.env, REPLAY_MODE: "replay" }
        : process.env,
    );
    const searchProviders = config.searchProviders
      ? allProviders.filter((p) =>
          config.searchProviders?.includes(p.name as "tavily" | "serper" | "exa"),
        )
      : allProviders;

    const replayLlm: LLMProvider = {
      name: config.llmProvider ?? "openrouter",
      supportsVision: true,
      async generateObject() {
        throw new Error("Network call attempted during replay");
      },
    };
    const curated =
      store.mode === "replay"
        ? findCuratedClaim(curatedClaims, record.claim)
        : undefined;

    const result = await runCheck(
      { type: "text", text: record.claim },
      {
        llm:
          store.mode === "replay" && store.scope === "all"
            ? replayLlm
            : getLLMProvider(config.llmProvider),
        searchProviders,
        fetchPage:
          store.mode === "replay"
            ? async () => {
                throw new Error("Live fetch attempted during replay");
              }
            : undefined,
        roleModels: config.roleModels as Partial<RoleModelMap> | undefined,
        maxSources: config.maxSources,
        store: store.mode === "off" ? undefined : store,
        now: curated ? () => new Date(curated.recordedAt) : undefined,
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

export async function runEval(args: {
  subset: "dev" | "test" | "replay";
  configPath: string;
  limit?: number;
  replay?: boolean;
  replayDir?: string;
}): Promise<{ report: EvalReport; jsonPath: string; mdPath: string }> {
  const rawConfig = await readFile(args.configPath, "utf8");
  const config = configSchema.parse(JSON.parse(rawConfig));

  const datasetPath = join("evals", "dataset", `${args.subset}.jsonl`);
  const rawDataset = await readFile(datasetPath, "utf8");
  const allRecords = await loadDataset(datasetPath);
  const records = args.limit ? allRecords.slice(0, args.limit) : allRecords;

  const isReplayAll = args.replay || args.subset === "replay";
  const replayDir =
    args.replayDir ??
    process.env["REPLAY_DIR"] ??
    (isReplayAll ? "fixtures/replay" : "evals/cache");

  const store = new ReplayStore({
    mode: isReplayAll
      ? "replay"
      : ((process.env["REPLAY_MODE"] as "off" | "record" | "replay" | undefined) ??
        "off"),
    scope: isReplayAll
      ? "all"
      : ((process.env["REPLAY_SCOPE"] as "all" | "search_fetch" | undefined) ??
        "search_fetch"),
    dir: replayDir,
  });

  const curatedClaims =
    store.mode === "replay" ? await loadCuratedClaims(replayDir) : [];

  const predictions = await mapWithConcurrency(
    records,
    config.concurrency,
    (record: EvalRecord) =>
      evaluateRecord(record, config, store, curatedClaims),
  );

  const metrics = computeEvalMetrics(predictions);
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const report: EvalReport = {
    timestamp,
    configName: config.name,
    subset: args.subset,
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

  return { report, jsonPath, mdPath };
}

export function loadLocalEnv(cwd: string = process.cwd()): void {
  for (const name of [".env.local", ".env"]) {
    const file = join(cwd, name);
    if (existsSync(file)) {
      loadEnvFile(file);
    }
  }
}

async function main(): Promise<void> {
  loadLocalEnv();
  const parsed = parseEvalArgs(process.argv.slice(2));
  const { report, jsonPath } = await runEval(parsed);
  const { metrics } = report;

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

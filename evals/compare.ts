import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { EvalReport } from "./run";

export function formatComparisonTable(reports: readonly EvalReport[]): string {
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  const lines = [
    "| Config | Subset | N | Accuracy | Macro-F1 | False-Support | Citation Valid | p95 Latency | Median Cost |",
    "|---|---|---:|---:|---:|---:|---:|---:|---:|",
    ...reports.map((r) => {
      const m = r.metrics;
      return `| ${r.configName} | ${r.subset} | ${m.total} | ${pct(m.accuracy)} | ${pct(m.macroF1)} | ${pct(m.falseSupportRate)} | ${pct(m.citationValidityRate)} | ${m.p95LatencyMs} ms | $${m.medianCostUsd.toFixed(5)} |`;
    }),
  ];
  return lines.join("\n");
}

async function main(): Promise<void> {
  const files = process.argv.slice(2);
  const resultsDir = join("evals", "results");
  const paths =
    files.length > 0
      ? files
      : (await readdir(resultsDir))
          .filter((f) => f.endsWith(".json"))
          .sort()
          .map((f) => join(resultsDir, f));

  if (paths.length === 0) {
    throw new Error("No eval report JSON files found.");
  }

  const reports = await Promise.all(
    paths.map(async (p) => JSON.parse(await readFile(p, "utf8")) as EvalReport),
  );
  console.log(formatComparisonTable(reports));
}

const isEntry = process.argv[1]?.endsWith("compare.ts");
if (isEntry) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

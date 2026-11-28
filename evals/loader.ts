import { readFile } from "node:fs/promises";
import { z } from "zod/v4";

export const goldLabelSchema = z.enum(["SUPPORTED", "REFUTED", "INSUFFICIENT"]);
export type GoldLabel = z.infer<typeof goldLabelSchema>;

export const subsetSchema = z.enum(["benchmark", "recent", "adversarial"]);
export type DatasetSubset = z.infer<typeof subsetSchema>;

export const evalRecordSchema = z.object({
  id: z.string().min(1),
  claim: z.string().min(10),
  gold_label: goldLabelSchema,
  subset: subsetSchema,
  gold_sources: z.array(z.string().url()).default([]),
  date_labeled: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "date_labeled must be YYYY-MM-DD"),
  notes: z.string().default(""),
});

export type EvalRecord = z.infer<typeof evalRecordSchema>;

export function parseDatasetJsonl(raw: string, sourceName = "dataset"): EvalRecord[] {
  const records: EvalRecord[] = [];
  const seenIds = new Set<string>();
  const lines = raw.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]?.trim() ?? "";
    if (line.length === 0) {
      continue;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(line);
    } catch (err) {
      throw new Error(
        `Invalid JSON in ${sourceName} at line ${i + 1}: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
    }

    const result = evalRecordSchema.safeParse(parsedJson);
    if (!result.success) {
      throw new Error(
        `Invalid eval record in ${sourceName} at line ${i + 1}: ${z.prettifyError(result.error)}`,
      );
    }

    if (seenIds.has(result.data.id)) {
      throw new Error(`Duplicate record id "${result.data.id}" in ${sourceName} at line ${i + 1}`);
    }
    seenIds.add(result.data.id);
    records.push(result.data);
  }

  if (records.length === 0) {
    throw new Error(`Dataset ${sourceName} is empty`);
  }

  return records;
}

export async function loadDataset(filePath: string): Promise<EvalRecord[]> {
  const raw = await readFile(filePath, "utf8");
  return parseDatasetJsonl(raw, filePath);
}

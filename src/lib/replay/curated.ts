import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod/v4";

export interface CuratedClaim {
  id: string;
  claim: string;
  recordedAt: string;
}

const entrySchema = z.object({
  id: z.string().min(1),
  claim: z.string().min(1),
  recorded_at: z.string().min(1),
});

const indexSchema = z.union([
  z.array(entrySchema),
  z.object({ claims: z.array(entrySchema) }),
]);

/**
 * Loads the curated replay index. A missing or malformed index is treated as
 * an empty list so the UI can explain that no recordings are available.
 */
export async function loadCuratedClaims(
  dir: string = process.env["REPLAY_DIR"] ?? "fixtures/replay",
): Promise<CuratedClaim[]> {
  try {
    const raw = await readFile(join(dir, "index.json"), "utf8");
    const parsed = indexSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      return [];
    }

    const entries = Array.isArray(parsed.data)
      ? parsed.data
      : parsed.data.claims;

    return entries.map((entry) => ({
      id: entry.id,
      claim: entry.claim,
      recordedAt: entry.recorded_at,
    }));
  } catch {
    return [];
  }
}

export function findCuratedClaim(
  claims: readonly CuratedClaim[],
  text: string,
): CuratedClaim | undefined {
  const normalized = text.trim();
  return claims.find((entry) => entry.claim.trim() === normalized);
}

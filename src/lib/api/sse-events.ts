import { z } from "zod/v4";

const labelSchema = z.enum([
  "SUPPORTED",
  "MOSTLY_SUPPORTED",
  "MIXED",
  "MOSTLY_REFUTED",
  "REFUTED",
  "INSUFFICIENT",
]);

const confidenceSchema = z.enum(["low", "medium", "high"]);

const evidenceSchema = z.object({
  id: z.string(),
  claimId: z.string(),
  sourceUrl: z.string(),
  domain: z.string(),
  tier: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  stance: z.enum(["supports", "refutes", "neutral"]),
  directness: z.enum(["direct", "indirect"]),
  quote: z.string(),
  rationale: z.string(),
  provider: z.string(),
  fullText: z.boolean(),
  retrievedAt: z.string(),
});

const stepEvent = z.object({
  event: z.literal("step"),
  data: z.object({
    step: z.string(),
    status: z.enum(["start", "done"]),
    ms: z.number().optional(),
  }),
});

const claimsEvent = z.object({
  event: z.literal("claims"),
  data: z.object({
    claims: z.array(
      z.object({
        id: z.string(),
        text: z.string(),
        centrality: z.union([z.literal(1), z.literal(2), z.literal(3)]),
        checkable: z.boolean(),
      }),
    ),
  }),
});

const claimResultEvent = z.object({
  event: z.literal("claim_result"),
  data: z.object({
    claimId: z.string(),
    score: z.number().nullable(),
    label: labelSchema,
    confidence: confidenceSchema,
    explanation: z.string().nullable(),
    evidence: z.array(evidenceSchema),
  }),
});

const doneEvent = z.object({
  event: z.literal("done"),
  data: z.object({
    slug: z.string(),
    overall: z.object({
      score: z.number().nullable(),
      label: labelSchema,
      confidence: confidenceSchema,
      partial: z.boolean(),
    }),
  }),
});

export const errorPayloadSchema = z.object({
  code: z.string(),
  message: z.string(),
  retryable: z.boolean(),
});

const errorEvent = z.object({
  event: z.literal("error"),
  data: errorPayloadSchema,
});

export const checkSseEventSchema = z.discriminatedUnion("event", [
  stepEvent,
  claimsEvent,
  claimResultEvent,
  doneEvent,
  errorEvent,
]);

export type CheckSseEvent = z.infer<typeof checkSseEventSchema>;

export function parseCheckSseEvent(
  event: string,
  data: string,
): CheckSseEvent | null {
  let payload: unknown;
  try {
    payload = JSON.parse(data);
  } catch {
    return null;
  }

  const result = checkSseEventSchema.safeParse({ event, data: payload });
  return result.success ? result.data : null;
}

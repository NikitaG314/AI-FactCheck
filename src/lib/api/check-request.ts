import { z } from "zod/v4";

export const CHECK_TEXT_MIN = 10;
export const CHECK_TEXT_MAX = 2000;

export const checkRequestSchema = z.object({
  text: z
    .string({ error: "Claim text is required" })
    .trim()
    .min(CHECK_TEXT_MIN, `Claim text must be at least ${CHECK_TEXT_MIN} characters`)
    .max(CHECK_TEXT_MAX, `Claim text must be at most ${CHECK_TEXT_MAX} characters`),
});

export type CheckRequest = z.infer<typeof checkRequestSchema>;

export type ParseCheckRequestResult =
  | { ok: true; data: CheckRequest }
  | { ok: false; message: string };

export function parseCheckRequest(input: unknown): ParseCheckRequestResult {
  const result = checkRequestSchema.safeParse(input);
  if (result.success) {
    return { ok: true, data: result.data };
  }

  const issue = result.error.issues[0];
  return {
    ok: false,
    message: issue?.message ?? "Invalid request body",
  };
}

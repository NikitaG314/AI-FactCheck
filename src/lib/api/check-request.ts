import { z } from "zod/v4";

export const CHECK_TEXT_MIN = 10;
export const CHECK_TEXT_MAX = 2000;
export const CHECK_URL_MAX = 2048;
export const LLM_MODEL_MAX = 120;

export const LLM_PROVIDERS = [
  "openrouter",
  "anthropic",
  "openai",
  "groq",
] as const;

export type LlmProviderName = (typeof LLM_PROVIDERS)[number];

const llmOverrides = {
  llmProvider: z.enum(LLM_PROVIDERS).optional(),
  llmModel: z
    .string()
    .trim()
    .min(1, "Model slug cannot be empty")
    .max(LLM_MODEL_MAX, `Model slug must be at most ${LLM_MODEL_MAX} characters`)
    .regex(/^[a-zA-Z0-9._:/-]+$/, "Model slug contains invalid characters")
    .optional(),
};

const textSchema = z.object({
  text: z
    .string({ error: "Claim text is required" })
    .trim()
    .min(CHECK_TEXT_MIN, `Claim text must be at least ${CHECK_TEXT_MIN} characters`)
    .max(CHECK_TEXT_MAX, `Claim text must be at most ${CHECK_TEXT_MAX} characters`),
  ...llmOverrides,
});

const urlSchema = z.object({
  url: z
    .string({ error: "URL is required" })
    .trim()
    .max(CHECK_URL_MAX, `URL must be at most ${CHECK_URL_MAX} characters`)
    .refine(
      (value) => {
        try {
          const parsed = new URL(value);
          return parsed.protocol === "http:" || parsed.protocol === "https:";
        } catch {
          return false;
        }
      },
      { error: "URL must be a valid http or https address" },
    ),
  ...llmOverrides,
});

export const checkRequestSchema = z.union([textSchema, urlSchema]);

export type CheckRequest = z.infer<typeof checkRequestSchema>;

export type ParseCheckRequestResult =
  | { ok: true; data: CheckRequest }
  | { ok: false; message: string };

export function parseCheckRequest(input: unknown): ParseCheckRequestResult {
  if (typeof input === "object" && input !== null && "url" in input) {
    const res = urlSchema.safeParse(input);
    if (res.success) {
      return { ok: true, data: res.data };
    }
    return {
      ok: false,
      message: res.error.issues[0]?.message ?? "Invalid URL",
    };
  }

  const result = textSchema.safeParse(input);
  if (result.success) {
    return { ok: true, data: result.data };
  }

  const issue = result.error.issues[0];
  return {
    ok: false,
    message: issue?.message ?? "Invalid request body",
  };
}

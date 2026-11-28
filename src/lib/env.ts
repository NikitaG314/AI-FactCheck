import { z } from "zod/v4";

const DEFAULT_MODELS =
  "openrouter/free,google/gemini-2.5-flash-lite,mistralai/mistral-nemo";

const envSchema = z.object({
  // Database
  DATABASE_URL: z.string().min(1),

  // LLM provider
  LLM_PROVIDER: z.enum(["openrouter", "anthropic", "openai", "groq"]).default("openrouter"),
  OPENROUTER_API_KEY: z.string().optional(),

  // Model slugs (comma-separated for ordered fallbacks)
  MODEL_FAST: z.string().default(DEFAULT_MODELS),
  MODEL_STRONG: z.string().default(DEFAULT_MODELS),
  MODEL_VISION: z.string().default(DEFAULT_MODELS),

  // Stub provider keys (not used in v1)
  ANTHROPIC_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),

  // Search providers
  TAVILY_API_KEY: z.string().optional(),
  SERPER_API_KEY: z.string().optional(),
  EXA_API_KEY: z.string().optional(),

  // Replay
  REPLAY_MODE: z.enum(["off", "record", "replay"]).default("off"),
  REPLAY_SCOPE: z.enum(["all", "search_fetch"]).default("all"),
  REPLAY_DIR: z.string().default("fixtures/replay"),

  // Budget
  DAILY_BUDGET_USD: z.coerce.number().positive().default(2),
  PER_CHECK_BUDGET_USD: z.coerce.number().positive().default(0.25),

  // Feature flags
  FEATURE_GEO: z.coerce.boolean().default(false),
  FEATURE_REVERSE_IMAGE: z.coerce.boolean().default(false),
  FEATURE_PRIOR_FACTCHECKS: z.coerce.boolean().default(false),
});

export type Env = z.infer<typeof envSchema>;

function validateEnv(): Env {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const formatted = z.prettifyError(result.error);
    console.error("Invalid environment variables:\n", formatted);
    process.exit(1);
  }
  return result.data;
}

export const env = validateEnv();

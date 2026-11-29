import { AnthropicProvider, GroqProvider, OpenAIProvider } from "./direct";
import { OpenRouterProvider } from "./openrouter";
import type { LLMProvider, LLMRole } from "./types";

export type RoleModelMap = Record<LLMRole, string[]>;

// Free models are tried first. The two paid models are cheap last resorts
// because free tiers are frequently rate-limited upstream.
const DEFAULT_MODELS =
  "openrouter/free,google/gemini-2.5-flash-lite,mistralai/mistral-nemo";

function parseModelList(raw: string | undefined, fallback: string): string[] {
  const value = raw && raw.trim().length > 0 ? raw : fallback;
  return value
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Reads role-to-model-slugs mapping from environment variables.
 * Comma-separated slugs define ordered fallbacks per role.
 */
export function getRoleModels(overrides?: Partial<RoleModelMap>): RoleModelMap {
  return {
    fast: overrides?.fast ?? parseModelList(process.env["MODEL_FAST"], DEFAULT_MODELS),
    strong: overrides?.strong ?? parseModelList(process.env["MODEL_STRONG"], DEFAULT_MODELS),
    vision: overrides?.vision ?? parseModelList(process.env["MODEL_VISION"], DEFAULT_MODELS),
  };
}

/**
 * Selects the LLMProvider instance based on LLM_PROVIDER env var.
 * Defaults to "openrouter".
 */
export function getLLMProvider(providerName?: string): LLMProvider {
  const name = (providerName ?? process.env["LLM_PROVIDER"] ?? "openrouter").toLowerCase();

  switch (name) {
    case "openrouter":
      return new OpenRouterProvider();
    case "anthropic":
      return new AnthropicProvider();
    case "openai":
      return new OpenAIProvider();
    case "groq":
      return new GroqProvider();
    default:
      return new OpenRouterProvider();
  }
}

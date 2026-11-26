import { OpenRouterProvider } from "./openrouter";
import { AnthropicStubProvider } from "./stubs/anthropic";
import { GroqStubProvider } from "./stubs/groq";
import { OpenAIStubProvider } from "./stubs/openai";
import type { LLMProvider, LLMRole } from "./types";

export type RoleModelMap = Record<LLMRole, string[]>;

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
    fast:
      overrides?.fast ??
      parseModelList(process.env["MODEL_FAST"], "google/gemini-2.0-flash-001"),
    strong:
      overrides?.strong ??
      parseModelList(process.env["MODEL_STRONG"], "google/gemini-2.5-pro-preview"),
    vision:
      overrides?.vision ??
      parseModelList(process.env["MODEL_VISION"], "google/gemini-2.0-flash-001"),
  };
}

/**
 * Selects the LLMProvider instance based on LLM_PROVIDER env var.
 * Defaults to "openrouter". Selecting a stub provider returns an instance
 * that throws ProviderNotImplementedError on use.
 */
export function getLLMProvider(providerName?: string): LLMProvider {
  const name = (providerName ?? process.env["LLM_PROVIDER"] ?? "openrouter").toLowerCase();

  switch (name) {
    case "openrouter":
      return new OpenRouterProvider();
    case "anthropic":
      return new AnthropicStubProvider();
    case "openai":
      return new OpenAIStubProvider();
    case "groq":
      return new GroqStubProvider();
    default:
      return new OpenRouterProvider();
  }
}

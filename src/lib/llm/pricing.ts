/**
 * Local price table for cost estimation fallback when the gateway
 * does not return cost metadata in the response.
 * Prices are in USD per 1,000,000 tokens.
 */

export interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
}

const MODEL_PRICE_TABLE: Record<string, ModelPricing> = {
  "google/gemini-2.5-flash-lite": { inputPerMillion: 0.1, outputPerMillion: 0.4 },
  "google/gemini-2.5-pro-preview": { inputPerMillion: 1.25, outputPerMillion: 10.0 },
  "google/gemini-4-hydrogen": { inputPerMillion: 1.5, outputPerMillion: 7.5 },
  "google/gemini-4-neon": { inputPerMillion: 3.0, outputPerMillion: 15.0 },
  "anthropic/claude-haiku-5.5": { inputPerMillion: 0.1, outputPerMillion: 0.5 },
  "anthropic/claude-sonnet-5.5": { inputPerMillion: 2.0, outputPerMillion: 10.0 },
  "anthropic/claude-opus-5.5": { inputPerMillion: 4.0, outputPerMillion: 20.0 },
  "anthropic/claude-fable-5.2": { inputPerMillion: 8.0, outputPerMillion: 40.0 },
  "openai/gpt-5.6-luna": { inputPerMillion: 0.2, outputPerMillion: 1.2 },
  "openai/gpt-5.6-terra": { inputPerMillion: 2.0, outputPerMillion: 12.0 },
  "openai/gpt-5.6-sol": { inputPerMillion: 4.0, outputPerMillion: 20.0 },
  "openai/gpt-6.1-sol": { inputPerMillion: 2.0, outputPerMillion: 10.0 },
  "openai/gpt-6.2-astra": { inputPerMillion: 8.0, outputPerMillion: 40.0 },
  "openai/gpt-4o-mini": { inputPerMillion: 0.15, outputPerMillion: 0.6 },
  "openai/gpt-4o": { inputPerMillion: 2.5, outputPerMillion: 10.0 },
  "mistralai/mistral-nemo": { inputPerMillion: 0.029, outputPerMillion: 0.03 },
  "meta-llama/llama-3.3-70b-instruct": { inputPerMillion: 0.12, outputPerMillion: 0.3 },
  "qwen/qwen-2.5-72b-instruct": { inputPerMillion: 0.12, outputPerMillion: 0.39 },
  "qwen/qwen3.8-max-prime": { inputPerMillion: 4.0, outputPerMillion: 12.0 },
};

const DEFAULT_FALLBACK_PRICING: ModelPricing = {
  inputPerMillion: 0.5,
  outputPerMillion: 1.5,
};

function isFreeModel(model: string): boolean {
  return model === "openrouter/free" || model.endsWith(":free");
}

/**
 * Estimate cost in USD from token counts and model slug.
 * Free-tier OpenRouter models and the `openrouter/free` router cost $0.
 */
export function estimateCostUsd(
  model: string,
  tokensIn: number,
  tokensOut: number,
): number {
  if (isFreeModel(model)) {
    return 0;
  }

  const pricing = MODEL_PRICE_TABLE[model] ?? DEFAULT_FALLBACK_PRICING;
  const inputCost = (tokensIn / 1_000_000) * pricing.inputPerMillion;
  const outputCost = (tokensOut / 1_000_000) * pricing.outputPerMillion;
  return Number((inputCost + outputCost).toFixed(8));
}

export function getKnownModelPricing(model: string): ModelPricing | undefined {
  return MODEL_PRICE_TABLE[model];
}

export function getKnownModels(): string[] {
  return Object.keys(MODEL_PRICE_TABLE);
}

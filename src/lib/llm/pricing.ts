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
  "google/gemini-2.0-flash-001": { inputPerMillion: 0.1, outputPerMillion: 0.4 },
  "google/gemini-2.5-flash-lite": { inputPerMillion: 0.1, outputPerMillion: 0.4 },
  "mistralai/mistral-nemo": { inputPerMillion: 0.029, outputPerMillion: 0.03 },
  "google/gemini-2.5-flash-preview": { inputPerMillion: 0.15, outputPerMillion: 0.6 },
  "google/gemini-2.5-pro-preview": { inputPerMillion: 1.25, outputPerMillion: 10.0 },
  "openai/gpt-4o-mini": { inputPerMillion: 0.15, outputPerMillion: 0.6 },
  "openai/gpt-4o": { inputPerMillion: 2.5, outputPerMillion: 10.0 },
  "anthropic/claude-3.5-haiku": { inputPerMillion: 0.8, outputPerMillion: 4.0 },
  "anthropic/claude-3.7-sonnet": { inputPerMillion: 3.0, outputPerMillion: 15.0 },
  "meta-llama/llama-3.3-70b-instruct": { inputPerMillion: 0.12, outputPerMillion: 0.3 },
  "qwen/qwen-2.5-72b-instruct": { inputPerMillion: 0.12, outputPerMillion: 0.39 },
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

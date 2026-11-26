/**
 * LLM provider abstraction layer.
 *
 * All pipeline steps call roles ("fast", "strong", "vision") through this
 * interface rather than coupling to a specific provider or model slug.
 * In v1, OpenRouter is the only implemented provider; direct provider adapters
 * exist as stubs throwing ProviderNotImplementedError.
 */

import type { z } from "zod/v4";

export type LLMRole = "fast" | "strong" | "vision";

export interface ImageInput {
  /** Base64-encoded image data or data URL */
  data: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
}

export interface PromptParts {
  system?: string;
  prompt: string;
  images?: ImageInput[];
}

export interface Usage {
  tokensIn: number;
  tokensOut: number;
}

export interface GenerateObjectArgs<T> {
  model: string;
  schema: z.ZodType<T>;
  schemaName?: string;
  prompt: PromptParts;
  signal?: AbortSignal;
}

export interface GenerateObjectResult<T> {
  data: T;
  usage: Usage;
  costUsd: number | null;
  model: string;
}

export interface LLMProvider {
  readonly name: string;
  readonly supportsVision: boolean;
  generateObject<T>(args: GenerateObjectArgs<T>): Promise<GenerateObjectResult<T>>;
}

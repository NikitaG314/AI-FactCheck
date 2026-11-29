import { generateText, Output, type LanguageModel } from "ai";
import { PipelineError } from "@/lib/errors";
import { estimateCostUsd } from "./pricing";
import type { GenerateObjectArgs, GenerateObjectResult } from "./types";

export async function generateWithAiSdk<T>(
  providerName: string,
  envKeyName: string,
  apiKey: string | undefined,
  model: LanguageModel,
  args: GenerateObjectArgs<T>,
): Promise<GenerateObjectResult<T>> {
  if (!apiKey) {
    throw new PipelineError({
      step: "llm",
      code: "LLM_FAILED",
      message: `${envKeyName} is required when LLM_PROVIDER=${providerName}`,
      retryable: false,
    });
  }

  const images = args.prompt.images ?? [];
  const result = await generateText({
    model,
    output: Output.object({ schema: args.schema, name: args.schemaName }),
    system: args.prompt.system,
    abortSignal: args.signal,
    // index.ts owns retries and model failover; skip the SDK's hidden retries.
    maxRetries: 0,
    messages: [
      {
        role: "user",
        content:
          images.length > 0
            ? [
                { type: "text", text: args.prompt.prompt },
                ...images.map((img) => ({
                  type: "image" as const,
                  image: img.data,
                  mediaType: img.mimeType,
                })),
              ]
            : args.prompt.prompt,
      },
    ],
  });

  const tokensIn = result.usage.inputTokens ?? 0;
  const tokensOut = result.usage.outputTokens ?? 0;
  const reportedCost = (
    result.providerMetadata?.openrouter?.usage as { cost?: number } | undefined
  )?.cost;

  return {
    data: result.output,
    usage: { tokensIn, tokensOut },
    costUsd:
      typeof reportedCost === "number"
        ? reportedCost
        : estimateCostUsd(args.model, tokensIn, tokensOut),
    model: args.model,
  };
}

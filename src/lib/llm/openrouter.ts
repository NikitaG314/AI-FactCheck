import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateObject } from "ai";
import { PipelineError } from "@/lib/errors";
import { estimateCostUsd } from "./pricing";
import type {
  GenerateObjectArgs,
  GenerateObjectResult,
  LLMProvider,
} from "./types";

interface OpenRouterMetadata {
  openrouter?: {
    usage?: {
      cost?: number;
      promptTokens?: number;
      completionTokens?: number;
    };
  };
}

export class OpenRouterProvider implements LLMProvider {
  readonly name = "openrouter";
  readonly supportsVision = true;
  private readonly apiKey: string | undefined;

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? process.env["OPENROUTER_API_KEY"];
  }

  async generateObject<T>(
    args: GenerateObjectArgs<T>,
  ): Promise<GenerateObjectResult<T>> {
    if (!this.apiKey) {
      throw new PipelineError({
        step: "llm",
        code: "LLM_FAILED",
        message: "OPENROUTER_API_KEY is required when LLM_PROVIDER=openrouter",
        retryable: false,
      });
    }

    const openrouter = createOpenRouter({ apiKey: this.apiKey });
    const model = openrouter(args.model, {
      usage: { include: true },
      provider: {
        data_collection: "deny",
        zdr: true,
      },
    });

    const hasImages = args.prompt.images && args.prompt.images.length > 0;

    const result = await generateObject({
      model,
      schema: args.schema,
      schemaName: args.schemaName,
      system: args.prompt.system,
      abortSignal: args.signal,
      ...(hasImages
        ? {
            messages: [
              {
                role: "user" as const,
                content: [
                  { type: "text" as const, text: args.prompt.prompt },
                  ...(args.prompt.images ?? []).map((img) => ({
                    type: "image" as const,
                    image: img.data,
                    mediaType: img.mimeType,
                  })),
                ],
              },
            ],
          }
        : {
            prompt: args.prompt.prompt,
          }),
    });

    const tokensIn = result.usage.inputTokens ?? 0;
    const tokensOut = result.usage.outputTokens ?? 0;

    const meta = result.providerMetadata as OpenRouterMetadata | undefined;
    const reportedCost = meta?.openrouter?.usage?.cost;
    const costUsd =
      typeof reportedCost === "number"
        ? reportedCost
        : estimateCostUsd(args.model, tokensIn, tokensOut);

    return {
      data: result.object,
      usage: { tokensIn, tokensOut },
      costUsd,
      model: args.model,
    };
  }
}

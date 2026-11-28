import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateText, Output } from "ai";
import { PipelineError } from "@/lib/errors";
import { estimateCostUsd } from "./pricing";
import type {
  GenerateObjectArgs,
  GenerateObjectResult,
  LLMProvider,
} from "./types";

export class OpenRouterProvider implements LLMProvider {
  readonly name = "openrouter";
  readonly supportsVision = true;
  private readonly apiKey: string | undefined;
  private readonly client: ReturnType<typeof createOpenRouter>;

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? process.env["OPENROUTER_API_KEY"];
    this.client = createOpenRouter({ apiKey: this.apiKey });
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

    const images = args.prompt.images ?? [];
    const isFree =
      args.model === "openrouter/free" || args.model.endsWith(":free");

    const result = await generateText({
      model: this.client(args.model, {
        usage: { include: true },
        ...(isFree ? {} : { provider: { data_collection: "deny", zdr: true } }),
      }),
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
}

import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { generateWithAiSdk } from "./ai-sdk";
import type { GenerateObjectArgs, GenerateObjectResult, LLMProvider } from "./types";

export class OpenRouterProvider implements LLMProvider {
  readonly name = "openrouter";
  readonly supportsVision = true;
  private readonly apiKey: string | undefined;
  private readonly client: ReturnType<typeof createOpenRouter>;

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? process.env["OPENROUTER_API_KEY"];
    this.client = createOpenRouter({ apiKey: this.apiKey });
  }

  generateObject<T>(
    args: GenerateObjectArgs<T>,
  ): Promise<GenerateObjectResult<T>> {
    const isFree =
      args.model === "openrouter/free" || args.model.endsWith(":free");

    return generateWithAiSdk(
      this.name,
      "OPENROUTER_API_KEY",
      this.apiKey,
      this.client(args.model, {
        usage: { include: true },
        ...(isFree ? {} : { provider: { data_collection: "deny", zdr: true } }),
      }),
      args,
    );
  }
}

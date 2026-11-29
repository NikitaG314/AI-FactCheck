import { createAnthropic } from "@ai-sdk/anthropic";
import { createGroq } from "@ai-sdk/groq";
import { createOpenAI } from "@ai-sdk/openai";
import { generateWithAiSdk } from "./ai-sdk";
import type { GenerateObjectArgs, GenerateObjectResult, LLMProvider } from "./types";

export class AnthropicProvider implements LLMProvider {
  readonly name = "anthropic";
  readonly supportsVision = true;
  private readonly apiKey: string | undefined;
  private readonly client: ReturnType<typeof createAnthropic>;

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? process.env["ANTHROPIC_API_KEY"];
    this.client = createAnthropic({ apiKey: this.apiKey });
  }

  generateObject<T>(args: GenerateObjectArgs<T>): Promise<GenerateObjectResult<T>> {
    return generateWithAiSdk(
      this.name,
      "ANTHROPIC_API_KEY",
      this.apiKey,
      this.client(args.model),
      args,
    );
  }
}

export class OpenAIProvider implements LLMProvider {
  readonly name = "openai";
  readonly supportsVision = true;
  private readonly apiKey: string | undefined;
  private readonly client: ReturnType<typeof createOpenAI>;

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? process.env["OPENAI_API_KEY"];
    this.client = createOpenAI({ apiKey: this.apiKey });
  }

  generateObject<T>(args: GenerateObjectArgs<T>): Promise<GenerateObjectResult<T>> {
    const modelId = args.model.replace(/^openai\//, "");
    return generateWithAiSdk(
      this.name,
      "OPENAI_API_KEY",
      this.apiKey,
      this.client(modelId),
      { ...args, model: modelId },
    );
  }
}

export class GroqProvider implements LLMProvider {
  readonly name = "groq";
  readonly supportsVision = false;
  private readonly apiKey: string | undefined;
  private readonly client: ReturnType<typeof createGroq>;

  constructor(apiKey?: string) {
    this.apiKey = apiKey ?? process.env["GROQ_API_KEY"];
    this.client = createGroq({ apiKey: this.apiKey });
  }

  generateObject<T>(args: GenerateObjectArgs<T>): Promise<GenerateObjectResult<T>> {
    return generateWithAiSdk(
      this.name,
      "GROQ_API_KEY",
      this.apiKey,
      this.client(args.model),
      args,
    );
  }
}

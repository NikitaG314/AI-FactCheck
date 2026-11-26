import { ProviderNotImplementedError } from "@/lib/errors";
import type { GenerateObjectArgs, GenerateObjectResult, LLMProvider } from "../types";

export class OpenAIStubProvider implements LLMProvider {
  readonly name = "openai";
  readonly supportsVision = true;

  async generateObject<T>(
    _args: GenerateObjectArgs<T>,
  ): Promise<GenerateObjectResult<T>> {
    throw new ProviderNotImplementedError(this.name);
  }
}

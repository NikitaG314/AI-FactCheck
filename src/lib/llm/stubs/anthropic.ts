import { ProviderNotImplementedError } from "@/lib/errors";
import type { GenerateObjectArgs, GenerateObjectResult, LLMProvider } from "../types";

export class AnthropicStubProvider implements LLMProvider {
  readonly name = "anthropic";
  readonly supportsVision = true;

  async generateObject<T>(
    _args: GenerateObjectArgs<T>,
  ): Promise<GenerateObjectResult<T>> {
    throw new ProviderNotImplementedError(this.name);
  }
}

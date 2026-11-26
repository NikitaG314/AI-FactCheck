import { ProviderNotImplementedError } from "@/lib/errors";
import type { GenerateObjectArgs, GenerateObjectResult, LLMProvider } from "../types";

export class GroqStubProvider implements LLMProvider {
  readonly name = "groq";
  readonly supportsVision = false;

  async generateObject<T>(
    _args: GenerateObjectArgs<T>,
  ): Promise<GenerateObjectResult<T>> {
    throw new ProviderNotImplementedError(this.name);
  }
}

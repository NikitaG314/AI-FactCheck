/**
 * Test helpers for pipeline tests. Not imported by production code.
 */

import type {
  GenerateObjectArgs,
  GenerateObjectResult,
  LLMProvider,
} from "@/lib/llm";

export interface MockLLMProvider extends LLMProvider {
  calls: GenerateObjectArgs<unknown>[];
}

export interface MockLLMOptions {
  respond: (args: GenerateObjectArgs<unknown>) => unknown;
  validateSchema?: boolean;
  costUsd?: number;
  tokensIn?: number;
  tokensOut?: number;
}

/**
 * Creates an LLM provider that validates responses against the requested Zod
 * schema, mirroring the behavior of the real provider.
 */
export function createMockLLM(options: MockLLMOptions): MockLLMProvider {
  const calls: GenerateObjectArgs<unknown>[] = [];
  const costUsd = options.costUsd ?? 0.001;
  const tokensIn = options.tokensIn ?? 10;
  const tokensOut = options.tokensOut ?? 5;

  return {
    name: "mock",
    supportsVision: false,
    calls,
    async generateObject<T>(
      args: GenerateObjectArgs<T>,
    ): Promise<GenerateObjectResult<T>> {
      calls.push(args as GenerateObjectArgs<unknown>);
      const raw = options.respond(args as GenerateObjectArgs<unknown>);

      if (options.validateSchema !== false) {
        const parsed = args.schema.safeParse(raw);
        if (!parsed.success) {
          throw parsed.error;
        }
        return {
          data: parsed.data,
          usage: { tokensIn, tokensOut },
          costUsd,
          model: args.model,
        };
      }

      return {
        data: raw as T,
        usage: { tokensIn, tokensOut },
        costUsd,
        model: args.model,
      };
    },
  };
}

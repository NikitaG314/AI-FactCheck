import { describe, it, expect, vi, beforeEach } from "vitest";
import { NoObjectGeneratedError } from "ai";
import { z } from "zod/v4";
import { PipelineError } from "@/lib/errors";
import {
  generateStructuredObject,
  getLLMProvider,
  getRoleModels,
  type LLMProvider,
} from "./index";
import { OpenRouterProvider } from "./openrouter";

vi.mock("ai", async (importOriginal) => {
  const actual = await importOriginal<typeof import("ai")>();
  return {
    ...actual,
    generateText: vi.fn(),
  };
});

const sampleSchema = z.object({
  claim: z.string(),
  checkable: z.boolean(),
});

describe("OpenRouterProvider", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("returns structured data, usage, and reported OpenRouter cost", async () => {
    const { generateText } = await import("ai");
    vi.mocked(generateText).mockResolvedValueOnce({
      output: { claim: "The Earth orbits the Sun", checkable: true },
      usage: {
        inputTokens: 120,
        outputTokens: 30,
        totalTokens: 150,
        inputTokenDetails: { noCacheTokens: 120, cacheReadTokens: 0, cacheWriteTokens: 0 },
        outputTokenDetails: { textTokens: 30, reasoningTokens: 0 },
      },
      providerMetadata: {
        openrouter: {
          usage: { cost: 0.00042 },
        },
      },
    } as never);

    const provider = new OpenRouterProvider("test-key");
    const result = await provider.generateObject({
      model: "google/gemini-2.0-flash-001",
      schema: sampleSchema,
      prompt: { prompt: "Test claim" },
    });

    expect(result.data).toEqual({
      claim: "The Earth orbits the Sun",
      checkable: true,
    });
    expect(result.usage).toEqual({ tokensIn: 120, tokensOut: 30 });
    expect(result.costUsd).toBe(0.00042);
    expect(result.model).toBe("google/gemini-2.0-flash-001");
  });

  it("falls back to local price table when OpenRouter cost is absent", async () => {
    const { generateText } = await import("ai");
    vi.mocked(generateText).mockResolvedValueOnce({
      output: { claim: "Water boils at 100C", checkable: true },
      usage: {
        inputTokens: 1000,
        outputTokens: 500,
        totalTokens: 1500,
        inputTokenDetails: { noCacheTokens: 1000, cacheReadTokens: 0, cacheWriteTokens: 0 },
        outputTokenDetails: { textTokens: 500, reasoningTokens: 0 },
      },
      providerMetadata: undefined,
    } as never);

    const provider = new OpenRouterProvider("test-key");
    const result = await provider.generateObject({
      model: "google/gemini-2.5-flash-lite",
      schema: sampleSchema,
      prompt: { prompt: "Test claim" },
    });

    // 1000 * 0.1 / 1M + 500 * 0.4 / 1M = 0.0001 + 0.0002 = 0.0003
    expect(result.costUsd).toBeCloseTo(0.0003, 6);
  });

  it("throws LLM_FAILED when OPENROUTER_API_KEY is missing", async () => {
    const prev = process.env["OPENROUTER_API_KEY"];
    delete process.env["OPENROUTER_API_KEY"];
    try {
      const provider = new OpenRouterProvider(undefined);
      await expect(
        provider.generateObject({
          model: "google/gemini-2.0-flash-001",
          schema: sampleSchema,
          prompt: { prompt: "Test" },
        }),
      ).rejects.toMatchObject({ code: "LLM_FAILED" });
    } finally {
      if (prev !== undefined) {
        process.env["OPENROUTER_API_KEY"] = prev;
      }
    }
  });
});

describe("generateStructuredObject failover and retry", () => {
  it("retries once with validation error on schema failure and succeeds", async () => {
    const calls: string[] = [];
    const mockProvider: LLMProvider = {
      name: "mock",
      supportsVision: true,
      async generateObject(args) {
        calls.push(args.prompt.prompt);
        if (calls.length === 1) {
          throw new NoObjectGeneratedError({
            message: "Invalid schema",
            text: "bad json",
            response: { id: "1", timestamp: new Date(), modelId: args.model },
            usage: {
              inputTokens: 10,
              outputTokens: 5,
              totalTokens: 15,
              inputTokenDetails: { noCacheTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 },
              outputTokenDetails: { textTokens: 5, reasoningTokens: 0 },
            },
            finishReason: "stop",
          });
        }
        return {
          data: { claim: "Fixed claim", checkable: true } as never,
          usage: { tokensIn: 20, tokensOut: 10 },
          costUsd: 0.0001,
          model: args.model,
        };
      },
    };

    const res = await generateStructuredObject({
      role: "fast",
      schema: sampleSchema,
      prompt: { prompt: "Extract claims" },
      provider: mockProvider,
      roleModels: { fast: ["model-a"] },
    });

    expect(calls).toHaveLength(2);
    expect(calls[1]).toContain("Previous attempt failed schema validation");
    expect(res.retries).toBe(1);
    expect(res.data).toEqual({ claim: "Fixed claim", checkable: true });
  });

  it("moves to next model on 429 or 5xx error", async () => {
    const triedModels: string[] = [];
    const mockProvider: LLMProvider = {
      name: "mock",
      supportsVision: true,
      async generateObject(args) {
        triedModels.push(args.model);
        if (args.model === "model-primary") {
          throw new Error("HTTP 429 rate limit exceeded");
        }
        return {
          data: { claim: "Fallback succeeded", checkable: true } as never,
          usage: { tokensIn: 15, tokensOut: 8 },
          costUsd: 0.0002,
          model: args.model,
        };
      },
    };

    const res = await generateStructuredObject({
      role: "fast",
      schema: sampleSchema,
      prompt: { prompt: "Test" },
      provider: mockProvider,
      roleModels: { fast: ["model-primary", "model-fallback"] },
    });

    expect(triedModels).toEqual(["model-primary", "model-fallback"]);
    expect(res.model).toBe("model-fallback");
    expect(res.retries).toBe(1);
  });

  it("moves to next model when the gateway refuses a model (404)", async () => {
    const triedModels: string[] = [];
    const mockProvider: LLMProvider = {
      name: "mock",
      supportsVision: true,
      async generateObject(args) {
        triedModels.push(args.model);
        if (args.model === "blocked-model") {
          throw new Error("404 0 endpoints available matching data policy");
        }
        return {
          data: { claim: "Fallback succeeded", checkable: true } as never,
          usage: { tokensIn: 15, tokensOut: 8 },
          costUsd: 0.0002,
          model: args.model,
        };
      },
    };

    const res = await generateStructuredObject({
      role: "fast",
      schema: sampleSchema,
      prompt: { prompt: "Test" },
      provider: mockProvider,
      roleModels: { fast: ["blocked-model", "model-fallback"] },
    });

    expect(triedModels).toEqual(["blocked-model", "model-fallback"]);
    expect(res.model).toBe("model-fallback");
  });

  it("moves to next model on OpenRouter in-flight credit 402 error", async () => {
    const triedModels: string[] = [];
    const mockProvider: LLMProvider = {
      name: "mock",
      supportsVision: true,
      async generateObject(args) {
        triedModels.push(args.model);
        if (args.model === "model-primary") {
          throw new Error(
            "This request would exceed your available credits given your current in-flight requests.",
          );
        }
        return {
          data: { claim: "Fallback succeeded", checkable: true } as never,
          usage: { tokensIn: 15, tokensOut: 8 },
          costUsd: 0.0002,
          model: args.model,
        };
      },
    };

    const res = await generateStructuredObject({
      role: "fast",
      schema: sampleSchema,
      prompt: { prompt: "Test" },
      provider: mockProvider,
      roleModels: { fast: ["model-primary", "model-fallback"] },
    });

    expect(triedModels).toEqual(["model-primary", "model-fallback"]);
    expect(res.model).toBe("model-fallback");
  });

  it("throws LLM_FAILED when all fallback models are exhausted", async () => {
    const mockProvider: LLMProvider = {
      name: "mock",
      supportsVision: true,
      async generateObject() {
        throw new Error("HTTP 503 service unavailable");
      },
    };

    await expect(
      generateStructuredObject({
        role: "strong",
        schema: sampleSchema,
        prompt: { prompt: "Test" },
        provider: mockProvider,
        roleModels: { strong: ["m1", "m2"] },
      }),
    ).rejects.toBeInstanceOf(PipelineError);
  });
});

describe("direct providers and config", () => {
  it.each([
    ["anthropic", "ANTHROPIC_API_KEY", "claude-3-5-haiku-latest"],
    ["openai", "OPENAI_API_KEY", "gpt-5.4-mini"],
    ["groq", "GROQ_API_KEY", "openai/gpt-oss-20b"],
  ] as const)(
    "configures %s provider, requires %s, and returns structured output",
    async (name, envKey, model) => {
      const prev = process.env[envKey];
      delete process.env[envKey];
      try {
        const missingKeyProvider = getLLMProvider(name);
        expect(missingKeyProvider.name).toBe(name);
        await expect(
          missingKeyProvider.generateObject({
            model,
            schema: sampleSchema,
            prompt: { prompt: "Test" },
          }),
        ).rejects.toMatchObject({ code: "LLM_FAILED" });

        process.env[envKey] = "test-direct-key";
        const { generateText } = await import("ai");
        vi.mocked(generateText).mockResolvedValueOnce({
          output: { claim: "Water freezes at 0C", checkable: true },
          usage: {
            inputTokens: 100,
            outputTokens: 25,
            totalTokens: 125,
            inputTokenDetails: {
              noCacheTokens: 100,
              cacheReadTokens: 0,
              cacheWriteTokens: 0,
            },
            outputTokenDetails: { textTokens: 25, reasoningTokens: 0 },
          },
          providerMetadata: undefined,
        } as never);

        const configuredProvider = getLLMProvider(name);
        const result = await configuredProvider.generateObject({
          model,
          schema: sampleSchema,
          prompt: { prompt: "Test" },
        });
        expect(result.data).toEqual({
          claim: "Water freezes at 0C",
          checkable: true,
        });
        expect(result.usage).toEqual({ tokensIn: 100, tokensOut: 25 });
        expect(result.model).toBe(model);
      } finally {
        if (prev === undefined) {
          delete process.env[envKey];
        } else {
          process.env[envKey] = prev;
        }
      }
    },
  );

  it("strips the openai/ prefix when OpenAIProvider receives an OpenRouter-style slug", async () => {
    const prev = process.env["OPENAI_API_KEY"];
    process.env["OPENAI_API_KEY"] = "test-openai-key";
    try {
      const { generateText } = await import("ai");
      vi.mocked(generateText).mockResolvedValueOnce({
        output: { claim: "Test", checkable: true },
        usage: {
          inputTokens: 10,
          outputTokens: 5,
          totalTokens: 15,
          inputTokenDetails: { noCacheTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 },
          outputTokenDetails: { textTokens: 5, reasoningTokens: 0 },
        },
        providerMetadata: undefined,
      } as never);

      const provider = getLLMProvider("openai");
      const result = await provider.generateObject({
        model: "openai/gpt-4o",
        schema: sampleSchema,
        prompt: { prompt: "Test" },
      });
      expect(result.model).toBe("gpt-4o");
    } finally {
      if (prev === undefined) {
        delete process.env["OPENAI_API_KEY"];
      } else {
        process.env["OPENAI_API_KEY"] = prev;
      }
    }
  });

  it("defaults every role to the free router when env is unset", () => {
    const keys = ["MODEL_FAST", "MODEL_STRONG", "MODEL_VISION"] as const;
    const prev = keys.map((key) => process.env[key]);
    for (const key of keys) delete process.env[key];
    try {
      const defaults = [
        "openrouter/free",
        "google/gemini-2.5-flash-lite",
        "mistralai/mistral-nemo",
      ];
      expect(getRoleModels()).toEqual({
        fast: defaults,
        strong: defaults,
        vision: defaults,
      });
    } finally {
      keys.forEach((key, i) => {
        if (prev[i] !== undefined) process.env[key] = prev[i];
      });
    }
  });

  it("parses comma-separated fallback models from env", () => {
    const prev = process.env["MODEL_FAST"];
    process.env["MODEL_FAST"] = "model-1, model-2, model-3";
    try {
      const map = getRoleModels();
      expect(map.fast).toEqual(["model-1", "model-2", "model-3"]);
    } finally {
      if (prev === undefined) {
        delete process.env["MODEL_FAST"];
      } else {
        process.env["MODEL_FAST"] = prev;
      }
    }
  });
});

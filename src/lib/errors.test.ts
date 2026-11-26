import { describe, it, expect } from "vitest";
import { PipelineError, ProviderNotImplementedError } from "./errors";

describe("PipelineError", () => {
  it("stores step, code, and retryable flag", () => {
    const err = new PipelineError({
      step: "search",
      code: "SEARCH_UNAVAILABLE",
      message: "All search providers failed",
      retryable: true,
    });
    expect(err.step).toBe("search");
    expect(err.code).toBe("SEARCH_UNAVAILABLE");
    expect(err.message).toBe("All search providers failed");
    expect(err.retryable).toBe(true);
    expect(err.name).toBe("PipelineError");
    expect(err).toBeInstanceOf(Error);
  });

  it("preserves cause", () => {
    const original = new Error("network timeout");
    const err = new PipelineError({
      step: "fetch",
      code: "FETCH_FAILED",
      message: "Page fetch failed",
      retryable: true,
      cause: original,
    });
    expect(err.cause).toBe(original);
  });
});

describe("ProviderNotImplementedError", () => {
  it("has correct code and is not retryable", () => {
    const err = new ProviderNotImplementedError("anthropic");
    expect(err.code).toBe("PROVIDER_NOT_IMPLEMENTED");
    expect(err.retryable).toBe(false);
    expect(err.step).toBe("llm");
    expect(err.message).toContain("anthropic");
    expect(err.name).toBe("ProviderNotImplementedError");
    expect(err).toBeInstanceOf(PipelineError);
  });
});

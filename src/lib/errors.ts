/**
 * Typed error for pipeline failures.
 * Each error includes the step where it occurred, a machine-readable code,
 * and whether the error is retryable.
 */
export class PipelineError extends Error {
  readonly step: string;
  readonly code: string;
  readonly retryable: boolean;

  constructor(args: {
    step: string;
    code: string;
    message: string;
    retryable: boolean;
    cause?: unknown;
  }) {
    super(args.message);
    this.name = "PipelineError";
    this.step = args.step;
    this.code = args.code;
    this.retryable = args.retryable;
    if (args.cause) {
      this.cause = args.cause;
    }
  }
}

/**
 * Thrown when a stub provider is selected.
 */
export class ProviderNotImplementedError extends PipelineError {
  constructor(providerName: string) {
    super({
      step: "llm",
      code: "PROVIDER_NOT_IMPLEMENTED",
      message: `Provider "${providerName}" is not implemented in v1. Use "openrouter" instead.`,
      retryable: false,
    });
    this.name = "ProviderNotImplementedError";
  }
}

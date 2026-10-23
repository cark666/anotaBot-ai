export type AiErrorCode =
  | "MISSING_API_KEY"
  | "UNAUTHORIZED"
  | "RATE_LIMIT"
  | "TIMEOUT"
  | "EMPTY_RESPONSE"
  | "INVALID_OUTPUT"
  | "HTTP_ERROR"
  | "ALL_PROVIDERS_FAILED";

export class AiError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string,
    override readonly cause?: unknown,
  ) {
    super(message);
    this.name = "AiError";
  }
}

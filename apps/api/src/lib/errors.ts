import type { ApiErrorBody, ErrorCode } from "@hirelens/shared";

const STATUS: Record<ErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  DEMO_READ_ONLY: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA: 415,
  RATE_LIMITED: 429,
  BUDGET_EXCEEDED: 429,
  INTERNAL: 500,
  UPSTREAM_ERROR: 502,
  PAYMENT_REQUIRED: 402,
};

export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "AppError";
    this.status = STATUS[code];
  }
}

export function toErrorBody(err: AppError, requestId: string): ApiErrorBody {
  return {
    error: {
      code: err.code,
      message: err.message,
      requestId,
      ...(err.details === undefined ? {} : { details: err.details }),
    },
  };
}

/** Errors worth retrying in the job queue (network, 5xx, 429 from the provider). */
export class RetryableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RetryableError";
  }
}

/** A dependency (e.g. a document still ingesting) isn't ready yet: retry soon, with a short fixed delay. */
export class NotReadyError extends RetryableError {
  constructor(message: string) {
    super(message);
    this.name = "NotReadyError";
  }
}

export interface ApiErrorPayload {
  readonly code: string;
  readonly message: string;
  readonly field?: string;
  readonly requestId?: string;
}

export interface ApiErrorOptions {
  readonly status: number;
  readonly code: string;
  readonly message: string;
  readonly field?: string;
  readonly requestId?: string;
}

/**
 * HTTP error returned by the backend API or reverse proxy.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly field: string | undefined;
  readonly requestId: string | undefined;

  constructor(options: ApiErrorOptions) {
    super(options.message);
    this.name = "ApiError";
    this.status = options.status;
    this.code = options.code;
    this.field = options.field;
    this.requestId = options.requestId;
  }
}

/**
 * Transport failure where no HTTP response was received (offline, DNS, or server unreachable).
 */
export class NetworkError extends Error {
  override readonly cause: unknown;

  constructor(
    message = "Unable to reach the server. Check your connection and try again.",
    cause?: unknown
  ) {
    super(message);
    this.name = "NetworkError";
    this.cause = cause;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function isNetworkError(error: unknown): error is NetworkError {
  return error instanceof NetworkError;
}

export function parseApiErrorBody(
  payload: unknown
): ApiErrorPayload | undefined {
  if (typeof payload !== "object" || payload === null) {
    return undefined;
  }

  const root = payload as Record<string, unknown>;
  const errorObj = root.error;
  if (typeof errorObj !== "object" || errorObj === null) {
    return undefined;
  }

  const record = errorObj as Record<string, unknown>;
  if (
    typeof record.code !== "string" ||
    typeof record.message !== "string" ||
    record.message.trim().length === 0
  ) {
    return undefined;
  }

  return {
    code: record.code,
    message: record.message,
    ...(typeof record.field === "string" && record.field.length > 0
      ? { field: record.field }
      : {}),
    ...(typeof record.requestId === "string" && record.requestId.length > 0
      ? { requestId: record.requestId }
      : {}),
  };
}

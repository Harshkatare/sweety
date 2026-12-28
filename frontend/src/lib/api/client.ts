import { ApiError, NetworkError, parseApiErrorBody } from "./errors";

export interface ApiRequestOptions {
  readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly body?: unknown;
  readonly signal?: AbortSignal;
}

function defaultStatusMessage(status: number): string {
  if (status >= 500) {
    return "The server encountered an unexpected error. Please try again.";
  }
  if (status === 429) {
    return "Too many requests. Please wait a moment and try again.";
  }
  if (status === 401) {
    return "Authentication is required.";
  }
  if (status === 403) {
    return "This request was blocked by security policy.";
  }
  return "The request could not be completed.";
}

async function readResponsePayload(response: Response): Promise<unknown> {
  if (response.status === 204 || response.status === 205) {
    return undefined;
  }

  const text = await response.text();
  if (text.trim().length === 0) {
    return undefined;
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) {
    return undefined;
  }

  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Performs a cookie-authenticated request against the relative /api origin.
 */
export async function apiRequest<TResponse>(
  path: `/api/${string}`,
  options: ApiRequestOptions = {}
): Promise<TResponse> {
  const { method = "GET", body, signal } = options;

  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  const init: RequestInit = {
    method,
    credentials: "include",
    headers,
    ...(signal !== undefined ? { signal } : {}),
  };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  let response: Response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    throw new NetworkError(undefined, error);
  }

  const payload = await readResponsePayload(response);

  if (!response.ok) {
    const parsed = parseApiErrorBody(payload);
    const headerRequestId = response.headers.get("x-request-id") ?? undefined;

    throw new ApiError({
      status: response.status,
      code: parsed?.code ?? "HTTP_ERROR",
      message: parsed?.message ?? defaultStatusMessage(response.status),
      ...(parsed?.field !== undefined ? { field: parsed.field } : {}),
      ...(parsed?.requestId !== undefined
        ? { requestId: parsed.requestId }
        : headerRequestId !== undefined
          ? { requestId: headerRequestId }
          : {}),
    });
  }

  return payload as TResponse;
}

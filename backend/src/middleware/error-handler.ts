import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { AppError, type ApiErrorBody } from "../lib/errors.js";

export function getRequestId(req: Request): string | undefined {
  return typeof req.id === "string" ? req.id : undefined;
}

function buildErrorBody(
  code: string,
  message: string,
  requestId?: string,
  field?: string
): ApiErrorBody {
  return {
    error: {
      code,
      message,
      ...(field !== undefined ? { field } : {}),
      ...(requestId !== undefined ? { requestId } : {}),
    },
  };
}

/**
 * Responds with a structured 404 payload for unmatched routes.
 */
export function notFoundHandler(req: Request, res: Response): void {
  res
    .status(404)
    .json(
      buildErrorBody(
        "NOT_FOUND",
        "The requested route was not found.",
        getRequestId(req)
      )
    );
}

function isMalformedJsonError(error: unknown): boolean {
  if (!(error instanceof SyntaxError)) {
    return false;
  }
  const record = error as SyntaxError & { status?: unknown; type?: unknown };
  return record.type === "entity.parse.failed" || record.status === 400;
}

function isMalformedUrlError(error: unknown): boolean {
  if (!(error instanceof URIError)) {
    return false;
  }
  const record = error as URIError & { status?: unknown; statusCode?: unknown };
  return record.status === 400 || record.statusCode === 400;
}

function isPayloadTooLargeError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const record = error as { status?: unknown; type?: unknown };
  return record.type === "entity.too.large" || record.status === 413;
}

function isUnsupportedMediaTypeError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) {
    return false;
  }
  const record = error as { type?: unknown };
  return (
    record.type === "charset.unsupported" ||
    record.type === "encoding.unsupported"
  );
}

/**
 * Centralized Express error handler that prevents leaking internal details.
 */
export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (res.headersSent) {
    next(err);
    return;
  }

  const requestId = getRequestId(req);

  if (err instanceof AppError) {
    const message = err.expose ? err.message : "An unexpected error occurred.";
    res
      .status(err.statusCode)
      .json(buildErrorBody(err.code, message, requestId, err.field));
    return;
  }

  if (isMalformedJsonError(err)) {
    res
      .status(400)
      .json(
        buildErrorBody(
          "INVALID_JSON",
          "Request body contains malformed JSON.",
          requestId
        )
      );
    return;
  }

  if (isMalformedUrlError(err)) {
    res
      .status(400)
      .json(
        buildErrorBody(
          "INVALID_URL",
          "Request URL contains malformed percent-encoding.",
          requestId
        )
      );
    return;
  }

  if (isPayloadTooLargeError(err)) {
    res
      .status(413)
      .json(
        buildErrorBody(
          "PAYLOAD_TOO_LARGE",
          "Request body exceeds the allowed size limit.",
          requestId
        )
      );
    return;
  }

  if (isUnsupportedMediaTypeError(err)) {
    res
      .status(415)
      .json(
        buildErrorBody(
          "UNSUPPORTED_MEDIA_TYPE",
          "Unsupported charset or content encoding.",
          requestId
        )
      );
    return;
  }

  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    const field =
      firstIssue && firstIssue.path.length > 0
        ? firstIssue.path.join(".")
        : undefined;
    const message = firstIssue?.message ?? "Request validation failed.";
    res
      .status(400)
      .json(buildErrorBody("VALIDATION_ERROR", message, requestId, field));
    return;
  }

  req.log?.error({ err }, "Unhandled request error");

  res
    .status(500)
    .json(
      buildErrorBody(
        "INTERNAL_ERROR",
        "An unexpected internal error occurred.",
        requestId
      )
    );
}

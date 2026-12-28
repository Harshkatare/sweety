import type { NextFunction, Request, Response } from "express";
import { AppError } from "../lib/errors.js";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function extractOriginFromReferer(refererHeader: string): string | null {
  try {
    return new URL(refererHeader).origin;
  } catch {
    return null;
  }
}

/**
 * Rejects state-changing requests coming from disallowed origins.
 */
export function createOriginValidationMiddleware(
  allowedOrigins: readonly string[]
) {
  const allowedOriginSet = new Set(allowedOrigins);

  return function validateRequestOrigin(
    req: Request,
    _res: Response,
    next: NextFunction
  ): void {
    if (!STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }

    const originHeader = req.headers.origin;
    if (typeof originHeader === "string") {
      if (!allowedOriginSet.has(originHeader)) {
        next(
          new AppError({
            statusCode: 403,
            code: "FORBIDDEN_ORIGIN",
            message: "Cross-origin state-changing request is not allowed.",
          })
        );
        return;
      }
      next();
      return;
    }

    const refererHeader = req.headers.referer;
    if (typeof refererHeader === "string") {
      const refererOrigin = extractOriginFromReferer(refererHeader);
      if (!refererOrigin || !allowedOriginSet.has(refererOrigin)) {
        next(
          new AppError({
            statusCode: 403,
            code: "FORBIDDEN_ORIGIN",
            message: "Cross-origin state-changing request is not allowed.",
          })
        );
        return;
      }
      next();
      return;
    }

    const secFetchSite = req.headers["sec-fetch-site"];
    if (secFetchSite === "cross-site") {
      next(
        new AppError({
          statusCode: 403,
          code: "FORBIDDEN_ORIGIN",
          message: "Cross-site state-changing request is not allowed.",
        })
      );
      return;
    }

    next();
  };
}

const BODY_METHODS = new Set(["POST", "PUT", "PATCH"]);

/**
 * Enforces application/json when a request specifies a Content-Type or carries a body.
 */
export function requireJsonContentType(
  req: Request,
  _res: Response,
  next: NextFunction
): void {
  if (!BODY_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const contentType = req.headers["content-type"];
  const contentLength = Number(req.headers["content-length"] ?? 0);
  const hasBody =
    (Number.isFinite(contentLength) && contentLength > 0) ||
    req.headers["transfer-encoding"] !== undefined;

  if (typeof contentType === "string") {
    if (!req.is("application/json")) {
      next(
        new AppError({
          statusCode: 415,
          code: "UNSUPPORTED_MEDIA_TYPE",
          message: "Content-Type must be application/json.",
        })
      );
      return;
    }
    next();
    return;
  }

  if (hasBody) {
    next(
      new AppError({
        statusCode: 415,
        code: "UNSUPPORTED_MEDIA_TYPE",
        message: "Content-Type must be application/json.",
      })
    );
    return;
  }

  next();
}

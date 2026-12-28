import type { NextFunction, Request, Response } from "express";
import { AppError } from "../lib/errors.js";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const ALLOWED_SEC_FETCH_SITES = new Set(["same-origin", "same-site"]);

function extractOriginFromReferer(refererHeader: string): string | null {
  try {
    const origin = new URL(refererHeader).origin;
    return origin === "null" ? null : origin;
  } catch {
    return null;
  }
}

function readSingleHeader(
  value: string | string[] | undefined
): { present: false } | { present: true; valid: false } | { present: true; valid: true; value: string } {
  if (value === undefined) {
    return { present: false };
  }
  if (typeof value !== "string") {
    return { present: true, valid: false };
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return { present: true, valid: false };
  }
  return { present: true, valid: true, value: trimmed };
}

function forbiddenOrigin(message: string): AppError {
  return new AppError({
    statusCode: 403,
    code: "FORBIDDEN_ORIGIN",
    message,
  });
}

/**
 * Rejects browser-originated state-changing requests with untrusted, conflicting, or missing origin signals.
 *
 * Non-browser HTTP clients (e.g. curl, server-to-server callers, test agents) that send no Origin,
 * Referer, or Sec-Fetch-* headers are intentionally permitted; requests carrying any browser Fetch
 * Metadata header without Origin/Referer are only accepted when Sec-Fetch-Site is "same-origin".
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

    const secFetchSite = readSingleHeader(req.headers["sec-fetch-site"]);
    if (secFetchSite.present) {
      if (!secFetchSite.valid || !ALLOWED_SEC_FETCH_SITES.has(secFetchSite.value)) {
        next(forbiddenOrigin("Untrusted or invalid Sec-Fetch-Site header."));
        return;
      }
    }

    const originHeader = readSingleHeader(req.headers.origin);
    if (originHeader.present) {
      if (
        !originHeader.valid ||
        originHeader.value === "null" ||
        !allowedOriginSet.has(originHeader.value)
      ) {
        next(forbiddenOrigin("Cross-origin state-changing request is not allowed."));
        return;
      }
    }

    const refererHeader = readSingleHeader(req.headers.referer);
    let refererOrigin: string | null = null;
    if (refererHeader.present) {
      refererOrigin = refererHeader.valid
        ? extractOriginFromReferer(refererHeader.value)
        : null;
      if (!refererOrigin || !allowedOriginSet.has(refererOrigin)) {
        next(forbiddenOrigin("Cross-origin state-changing request is not allowed."));
        return;
      }
    }

    if (originHeader.present && originHeader.valid && refererOrigin !== null) {
      if (originHeader.value !== refererOrigin) {
        next(forbiddenOrigin("Conflicting Origin and Referer headers."));
        return;
      }
    }

    if (!originHeader.present && !refererHeader.present) {
      const hasBrowserFetchMetadata =
        secFetchSite.present ||
        req.headers["sec-fetch-mode"] !== undefined ||
        req.headers["sec-fetch-dest"] !== undefined;

      if (
        hasBrowserFetchMetadata &&
        (!secFetchSite.present || !secFetchSite.valid || secFetchSite.value !== "same-origin")
      ) {
        next(forbiddenOrigin("Missing origin headers on browser state-changing request."));
        return;
      }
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

/**
 * Prevents browsers and intermediary caches from storing API responses.
 */
export function disableApiResponseCaching(
  _req: Request,
  res: Response,
  next: NextFunction
): void {
  res.setHeader("Cache-Control", "no-store");
  next();
}

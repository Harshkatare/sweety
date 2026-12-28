import { createHash } from "node:crypto";
import { isIP } from "node:net";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { rateLimit, ipKeyGenerator } from "express-rate-limit";
import { normalizeEmail } from "../../modules/auth/auth.schema.js";
import { AppError } from "../errors.js";

/**
 * Default authentication rate-limit policy (15-minute window per limiter):
 * - Registration IP limit: 5 requests per 15 minutes per client IP.
 * - Login IP limit: 10 requests per 15 minutes per client IP.
 * - Login account limit: 5 failed login attempts (status >= 400) per 15 minutes per normalized
 *   email (SHA-256 keyed), independent of IP. Successful logins do not consume or reset
 *   accumulated failed attempts; standardHeaders is disabled on this limiter so it does not
 *   overwrite loginIpLimiter's RateLimit-* headers or expose per-account remaining counts.
 *
 * Deliberate trade-off: repeated failed logins targeting a known email can temporarily lock out
 * that account for the remaining window (mitigated for normal usage by skipping 2xx logins).
 *
 * Single-instance limitation: uses express-rate-limit's default in-memory store, so counters
 * are local to each Node.js process and reset on server restart.
 */
export const AUTH_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
export const REGISTER_IP_LIMIT = 5;
export const LOGIN_IP_LIMIT = 10;
export const LOGIN_ACCOUNT_LIMIT = 5;

export interface AuthRateLimitOptions {
  readonly enabled?: boolean;
  readonly windowMs?: number;
  readonly registerIpLimit?: number;
  readonly loginIpLimit?: number;
  readonly loginAccountLimit?: number;
}

export interface AuthRateLimiters {
  readonly registerIpLimiter: RequestHandler;
  readonly loginIpLimiter: RequestHandler;
  readonly loginAccountLimiter: RequestHandler;
}

function normalizeIp(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const candidate = value.trim().replace(/^::ffff:/i, "");
  return isIP(candidate) ? candidate : null;
}

function clientIpKey(req: Request): string {
  const ip = normalizeIp(req.ip);
  return ip ? ipKeyGenerator(ip) : "unknown";
}

function extractNormalizedEmail(req: Request): string | null {
  if (typeof req.body !== "object" || req.body === null) {
    return null;
  }
  const rawEmail = (req.body as { email?: unknown }).email;
  if (typeof rawEmail !== "string") {
    return null;
  }
  const normalized = normalizeEmail(rawEmail);
  return normalized.length > 0 ? normalized : null;
}

function hashAccountKey(normalizedEmail: string): string {
  return createHash("sha256").update(normalizedEmail, "utf8").digest("hex");
}

function passthroughMiddleware(
  _req: Request,
  _res: Response,
  next: NextFunction
): void {
  next();
}

function createRateLimitErrorHandler(message: string) {
  return function handleRateLimitExceeded(
    _req: Request,
    _res: Response,
    next: NextFunction
  ): void {
    next(
      new AppError({
        statusCode: 429,
        code: "RATE_LIMIT_EXCEEDED",
        message,
      })
    );
  };
}

/**
 * Builds proportional IP and normalized-account rate limiters for authentication routes.
 */
export function createAuthRateLimiters(
  options: AuthRateLimitOptions = {}
): AuthRateLimiters {
  if (options.enabled === false) {
    return {
      registerIpLimiter: passthroughMiddleware,
      loginIpLimiter: passthroughMiddleware,
      loginAccountLimiter: passthroughMiddleware,
    };
  }

  const windowMs = options.windowMs ?? AUTH_RATE_LIMIT_WINDOW_MS;

  const registerIpLimiter = rateLimit({
    windowMs,
    limit: options.registerIpLimit ?? REGISTER_IP_LIMIT,
    keyGenerator: clientIpKey,
    standardHeaders: true,
    legacyHeaders: false,
    handler: createRateLimitErrorHandler(
      "Too many registration attempts. Please try again later."
    ),
  });

  const loginIpLimiter = rateLimit({
    windowMs,
    limit: options.loginIpLimit ?? LOGIN_IP_LIMIT,
    keyGenerator: clientIpKey,
    standardHeaders: true,
    legacyHeaders: false,
    handler: createRateLimitErrorHandler(
      "Too many login attempts. Please try again later."
    ),
  });

  const loginAccountLimiter = rateLimit({
    windowMs,
    limit: options.loginAccountLimit ?? LOGIN_ACCOUNT_LIMIT,
    skipSuccessfulRequests: true,
    skip: (req) => extractNormalizedEmail(req) === null,
    keyGenerator: (req) => {
      const normalizedEmail = extractNormalizedEmail(req);
      return normalizedEmail ? hashAccountKey(normalizedEmail) : "missing-email";
    },
    standardHeaders: false,
    legacyHeaders: false,
    handler: createRateLimitErrorHandler(
      "Too many login attempts for this account. Please try again later."
    ),
  });

  return {
    registerIpLimiter,
    loginIpLimiter,
    loginAccountLimiter,
  };
}

import jwt, { type JwtPayload } from "jsonwebtoken";
import { AppError } from "../../lib/errors.js";

export const AUTH_TOKEN_TTL_SECONDS = 24 * 60 * 60;
const AUTH_TOKEN_ALGORITHM = "HS256" as const;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface VerifiedAuthToken {
  readonly userId: string;
}

/**
 * Signs a 24-hour HS256 JWT carrying the authenticated user's ID in the standard `sub` claim.
 */
export function signAuthToken(userId: string, jwtSecret: string): string {
  return jwt.sign({}, jwtSecret, {
    algorithm: AUTH_TOKEN_ALGORITHM,
    subject: userId,
    expiresIn: AUTH_TOKEN_TTL_SECONDS,
  });
}

function invalidTokenError(message: string): AppError {
  return new AppError({
    statusCode: 401,
    code: "UNAUTHORIZED",
    message,
  });
}

/**
 * Verifies an HS256 JWT signature, expiration, and UUID `sub` identity claim.
 */
export function verifyAuthToken(
  token: string,
  jwtSecret: string
): VerifiedAuthToken {
  let decoded: string | JwtPayload;
  try {
    decoded = jwt.verify(token, jwtSecret, {
      algorithms: [AUTH_TOKEN_ALGORITHM],
    });
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      throw invalidTokenError("Authentication token has expired.");
    }
    throw invalidTokenError("Invalid authentication token.");
  }

  if (
    typeof decoded !== "object" ||
    decoded === null ||
    typeof decoded.sub !== "string" ||
    !UUID_REGEX.test(decoded.sub)
  ) {
    throw invalidTokenError("Invalid authentication token.");
  }

  return { userId: decoded.sub };
}

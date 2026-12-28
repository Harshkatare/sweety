import type { CookieOptions, Response } from "express";
import { AUTH_TOKEN_TTL_SECONDS } from "./auth.tokens.js";

export const AUTH_COOKIE_NAME = "sweety_session";
export const AUTH_COOKIE_PATH = "/api";
export const AUTH_COOKIE_MAX_AGE_MS = AUTH_TOKEN_TTL_SECONDS * 1000;

function baseAuthCookieOptions(isProduction: boolean): CookieOptions {
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: AUTH_COOKIE_PATH,
  };
}

/**
 * Sets the host-only HttpOnly authentication cookie aligned with the 24-hour JWT lifetime.
 */
export function setAuthCookie(
  res: Response,
  token: string,
  isProduction: boolean
): void {
  res.cookie(AUTH_COOKIE_NAME, token, {
    ...baseAuthCookieOptions(isProduction),
    maxAge: AUTH_COOKIE_MAX_AGE_MS,
  });
}

/**
 * Clears the authentication cookie using matching path and security attributes.
 */
export function clearAuthCookie(res: Response, isProduction: boolean): void {
  res.cookie(AUTH_COOKIE_NAME, "", {
    ...baseAuthCookieOptions(isProduction),
    maxAge: 0,
    expires: new Date(0),
  });
}

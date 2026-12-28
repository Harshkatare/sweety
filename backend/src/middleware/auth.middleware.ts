import { eq } from "drizzle-orm";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { users, type AppDatabase } from "../db/index.js";
import { AppError } from "../lib/errors.js";
import { AUTH_COOKIE_NAME } from "../modules/auth/auth.cookies.js";
import type { PublicUser } from "../modules/auth/auth.service.js";
import { verifyAuthToken } from "../modules/auth/auth.tokens.js";

declare global {
  namespace Express {
    interface Request {
      user?: PublicUser;
    }
  }
}

export interface AuthMiddlewareOptions {
  readonly db: AppDatabase;
  readonly jwtSecret: string;
}

function unauthorizedError(message = "Authentication required."): AppError {
  return new AppError({
    statusCode: 401,
    code: "UNAUTHORIZED",
    message,
  });
}

/**
 * Authenticates requests exclusively from the HttpOnly session cookie and loads the user identity.
 */
export function createAuthMiddleware(
  options: AuthMiddlewareOptions
): RequestHandler {
  return async function requireAuth(
    req: Request,
    _res: Response,
    next: NextFunction
  ): Promise<void> {
    try {
      const rawToken: unknown = req.cookies?.[AUTH_COOKIE_NAME];
      if (typeof rawToken !== "string" || rawToken.trim().length === 0) {
        next(unauthorizedError());
        return;
      }

      const { userId } = verifyAuthToken(rawToken, options.jwtSecret);

      const [user] = await options.db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      if (!user) {
        next(unauthorizedError());
        return;
      }

      req.user = user;
      next();
    } catch (error) {
      next(error);
    }
  };
}

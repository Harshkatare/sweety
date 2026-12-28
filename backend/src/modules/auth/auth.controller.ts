import type { Request, Response } from "express";
import { AppError } from "../../lib/errors.js";
import { clearAuthCookie, setAuthCookie } from "./auth.cookies.js";
import { loginSchema, registerSchema } from "./auth.schema.js";
import type { AuthService } from "./auth.service.js";

export interface AuthControllerOptions {
  readonly authService: AuthService;
  readonly isProduction: boolean;
}

/**
 * Creates HTTP handlers for registration, login, logout, and authenticated profile retrieval.
 */
export function createAuthController(options: AuthControllerOptions) {
  const { authService, isProduction } = options;

  async function register(req: Request, res: Response): Promise<void> {
    const input = registerSchema.parse(req.body);
    const { user, token } = await authService.register(input);

    setAuthCookie(res, token, isProduction);
    res.status(201).json({ user });
  }

  async function login(req: Request, res: Response): Promise<void> {
    const input = loginSchema.parse(req.body);
    const { user, token } = await authService.login(input);

    setAuthCookie(res, token, isProduction);
    res.status(200).json({ user });
  }

  async function logout(_req: Request, res: Response): Promise<void> {
    clearAuthCookie(res, isProduction);
    res.status(204).end();
  }

  async function me(req: Request, res: Response): Promise<void> {
    if (!req.user) {
      throw new AppError({
        statusCode: 401,
        code: "UNAUTHORIZED",
        message: "Authentication required.",
      });
    }

    res.status(200).json({ user: req.user });
  }

  return {
    register,
    login,
    logout,
    me,
  };
}

import { Router, type RequestHandler } from "express";
import type { AuthRateLimiters } from "../../lib/rate-limit/auth-rate-limit.js";
import { createAuthController } from "./auth.controller.js";
import type { AuthService } from "./auth.service.js";

export interface AuthRouterOptions {
  readonly authService: AuthService;
  readonly requireAuth: RequestHandler;
  readonly rateLimiters: AuthRateLimiters;
  readonly isProduction: boolean;
}

/**
 * Mounts /api/auth routes with validation, rate limiting, and cookie authentication.
 */
export function createAuthRouter(options: AuthRouterOptions): Router {
  const router = Router();
  const controller = createAuthController({
    authService: options.authService,
    isProduction: options.isProduction,
  });

  router.post(
    "/register",
    options.rateLimiters.registerIpLimiter,
    controller.register
  );
  router.post(
    "/login",
    options.rateLimiters.loginIpLimiter,
    options.rateLimiters.loginAccountLimiter,
    controller.login
  );
  router.post("/logout", controller.logout);
  router.get("/me", options.requireAuth, controller.me);

  return router;
}

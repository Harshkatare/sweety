import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import type { AppDatabase } from "./db/index.js";
import { createHttpLogger } from "./lib/logger.js";
import {
  createAuthRateLimiters,
  type AuthRateLimitOptions,
} from "./lib/rate-limit/auth-rate-limit.js";
import { createAuthMiddleware } from "./middleware/auth.middleware.js";
import {
  errorHandler,
  getRequestId,
  notFoundHandler,
} from "./middleware/error-handler.js";
import {
  createOriginValidationMiddleware,
  disableApiResponseCaching,
  requireJsonContentType,
} from "./middleware/security.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import { createAuthService } from "./modules/auth/auth.service.js";
import { createReadingsRouter } from "./modules/readings/readings.routes.js";
import { createReadingsService } from "./modules/readings/readings.service.js";
import { createReportsRouter } from "./modules/reports/reports.routes.js";
import { createReportsService } from "./modules/reports/reports.service.js";

export interface CreateAppOptions {
  readonly corsOrigins: readonly string[];
  readonly logger: Logger;
  readonly checkDatabase: () => Promise<void>;
  readonly db?: AppDatabase;
  readonly jwtSecret?: string;
  readonly isProduction?: boolean;
  readonly trustProxy?: boolean | number;
  readonly rateLimit?: AuthRateLimitOptions;
  readonly jsonLimit?: string;
  readonly now?: () => Date;
}

/**
 * Constructs the Express application without binding a listening socket.
 */
export function createApp(options: CreateAppOptions): Express {
  const app = express();
  const allowedOriginSet = new Set(options.corsOrigins);

  app.disable("x-powered-by");
  if (options.trustProxy !== undefined) {
    app.set("trust proxy", options.trustProxy);
  }

  app.use(createHttpLogger(options.logger));
  app.use(helmet());
  app.use(
    cors({
      origin(requestOrigin, callback) {
        if (!requestOrigin) {
          callback(null, true);
          return;
        }
        callback(null, allowedOriginSet.has(requestOrigin));
      },
      credentials: true,
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "X-Request-Id"],
      exposedHeaders: ["X-Request-Id"],
    })
  );
  app.use("/api", disableApiResponseCaching);
  app.use(createOriginValidationMiddleware(options.corsOrigins));
  app.use(requireJsonContentType);
  app.use(express.json({ limit: options.jsonLimit ?? "64kb" }));
  app.use(cookieParser());

  app.get("/health", async (req: Request, res: Response) => {
    try {
      await options.checkDatabase();
      res.status(200).json({
        status: "ok",
        database: "connected",
        timestamp: new Date().toISOString(),
      });
    } catch (error) {
      req.log?.warn({ err: error }, "Database health check failed");
      const requestId = getRequestId(req);
      res.status(503).json({
        status: "error",
        database: "unavailable",
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Database connectivity check failed.",
          ...(requestId !== undefined ? { requestId } : {}),
        },
      });
    }
  });

  if (options.db !== undefined || options.jwtSecret !== undefined) {
    if (!options.db || !options.jwtSecret) {
      throw new Error(
        "Both db and jwtSecret are required to mount API routes."
      );
    }

    const authService = createAuthService({
      db: options.db,
      jwtSecret: options.jwtSecret,
    });
    const requireAuth = createAuthMiddleware({
      db: options.db,
      jwtSecret: options.jwtSecret,
    });
    const rateLimiters = createAuthRateLimiters(options.rateLimit);
    const readingsService = createReadingsService({
      db: options.db,
      ...(options.now !== undefined ? { now: options.now } : {}),
    });
    const reportsService = createReportsService({
      db: options.db,
      ...(options.now !== undefined ? { now: options.now } : {}),
    });

    app.use(
      "/api/auth",
      createAuthRouter({
        authService,
        requireAuth,
        rateLimiters,
        isProduction: options.isProduction ?? false,
      })
    );

    app.use(
      "/api/readings",
      createReadingsRouter({
        readingsService,
        requireAuth,
      })
    );

    app.use(
      "/api/reports",
      createReportsRouter({
        reportsService,
        requireAuth,
      })
    );
  }

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

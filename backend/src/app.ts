import cookieParser from "cookie-parser";
import cors from "cors";
import express, { type Express, type Request, type Response } from "express";
import helmet from "helmet";
import type { Logger } from "pino";
import { createHttpLogger } from "./lib/logger.js";
import {
  errorHandler,
  getRequestId,
  notFoundHandler,
} from "./middleware/error-handler.js";
import {
  createOriginValidationMiddleware,
  requireJsonContentType,
} from "./middleware/security.js";

export interface CreateAppOptions {
  readonly corsOrigins: readonly string[];
  readonly logger: Logger;
  readonly checkDatabase: () => Promise<void>;
  readonly jsonLimit?: string;
}

/**
 * Constructs the Express application without binding a listening socket.
 */
export function createApp(options: CreateAppOptions): Express {
  const app = express();
  const allowedOriginSet = new Set(options.corsOrigins);

  app.disable("x-powered-by");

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

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

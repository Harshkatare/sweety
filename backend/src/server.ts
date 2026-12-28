import { realpathSync } from "node:fs";
import { createServer, type Server } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Logger } from "pino";
import { createApp } from "./app.js";
import { loadEnv, type AppEnv } from "./config/env.js";
import {
  createDatabase,
  type DatabaseClient,
  type DatabaseOptions,
} from "./db/index.js";
import { createLogger } from "./lib/logger.js";

const SHUTDOWN_TIMEOUT_MS = 10_000;

export interface StartServerOptions {
  readonly loadEnv?: () => AppEnv;
  readonly logger?: Logger;
  readonly createDb?: (
    connectionString: string,
    options: DatabaseOptions
  ) => DatabaseClient;
  readonly onExit?: (code: number) => void;
  readonly registerSignals?: boolean;
}

export interface RunningServer {
  readonly env: AppEnv;
  readonly logger: Logger;
  readonly server: Server;
  readonly dbClient: DatabaseClient;
  readonly shutdown: (reason: string, exitCode?: number) => Promise<void>;
}

function listenHttpServer(server: Server, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };

    const onListening = () => {
      server.off("error", onError);
      resolve();
    };

    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port);
  });
}

function closeHttpServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!server.listening) {
      resolve();
      return;
    }

    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });

    server.closeIdleConnections?.();
  });
}

/**
 * Starts the HTTP server and PostgreSQL pool with coordinated cleanup and lifecycle logging.
 */
export async function startServer(
  options: StartServerOptions = {}
): Promise<RunningServer> {
  const exit = options.onExit ?? ((code: number) => process.exit(code));
  let logger: Logger | undefined = options.logger;
  let configuredPort: number | undefined;
  let dbClient: DatabaseClient | undefined;
  let server: Server | undefined;
  let cleanupPromise: Promise<void> | undefined;

  function cleanupResources(): Promise<void> {
    if (!cleanupPromise) {
      cleanupPromise = (async () => {
        if (server) {
          await closeHttpServer(server);
        }
        if (dbClient) {
          await dbClient.close();
        }
      })();
    }
    return cleanupPromise;
  }

  try {
    const env = (options.loadEnv ?? loadEnv)();
    configuredPort = env.port;
    logger = options.logger ?? createLogger({ level: env.logLevel });
    const activeLogger = logger;

    dbClient = (options.createDb ?? createDatabase)(env.databaseUrl, {
      onPoolError(error) {
        activeLogger.error({ err: error }, "PostgreSQL pool error");
      },
    });

    const app = createApp({
      corsOrigins: env.corsOrigins,
      logger: activeLogger,
      checkDatabase: dbClient.verifyConnection,
      db: dbClient.db,
      jwtSecret: env.jwtSecret,
      isProduction: env.isProduction,
    });

    server = createServer(app);
    await listenHttpServer(server, env.port);

    const addr = server.address();
    const boundPort =
      typeof addr === "object" && addr !== null ? addr.port : env.port;

    activeLogger.info(
      { port: boundPort, nodeEnv: env.nodeEnv },
      "Sweety backend listening"
    );

    let shuttingDown = false;

    async function shutdown(reason: string, exitCode = 0): Promise<void> {
      if (shuttingDown) {
        await cleanupPromise;
        return;
      }
      shuttingDown = true;

      activeLogger.info({ reason }, "Shutting down backend server");

      const forceTimer = setTimeout(() => {
        activeLogger.error("Forced shutdown after timeout");
        exit(1);
      }, SHUTDOWN_TIMEOUT_MS);
      forceTimer.unref();

      try {
        await cleanupResources();
        clearTimeout(forceTimer);
        activeLogger.info("Backend server and PostgreSQL pool closed");
        exit(exitCode);
      } catch (error) {
        clearTimeout(forceTimer);
        activeLogger.error({ err: error }, "Error during graceful shutdown");
        exit(1);
      }
    }

    server.on("error", (error) => {
      if (shuttingDown) {
        return;
      }
      activeLogger.error({ err: error }, "HTTP server error");
      void shutdown("server_error", 1);
    });

    if (options.registerSignals !== false) {
      process.once("SIGINT", () => {
        void shutdown("SIGINT", 0);
      });
      process.once("SIGTERM", () => {
        void shutdown("SIGTERM", 0);
      });
    }

    return {
      env,
      logger: activeLogger,
      server,
      dbClient,
      shutdown,
    };
  } catch (startupError) {
    const errorLogger = logger ?? createLogger({ level: "error" });
    errorLogger.error(
      {
        err: startupError,
        ...(configuredPort !== undefined ? { port: configuredPort } : {}),
      },
      "Failed to start backend server"
    );

    try {
      await cleanupResources();
    } catch (cleanupError) {
      errorLogger.error(
        { err: cleanupError },
        "Error cleaning up after failed startup"
      );
    }

    exit(1);
    throw startupError;
  }
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  try {
    return (
      realpathSync(path.resolve(entry)) ===
      realpathSync(fileURLToPath(import.meta.url))
    );
  } catch {
    return false;
  }
}

export async function runCli(): Promise<void> {
  try {
    await startServer();
  } catch {
    // startServer already logged a sanitized error, closed partial resources, and exited.
    process.exitCode = 1;
  }
}

if (isMainModule()) {
  void runCli();
}

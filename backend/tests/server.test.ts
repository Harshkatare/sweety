import { createServer as createNetServer } from "node:net";
import { Writable } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { EnvValidationError, type AppEnv } from "../src/config/env.js";
import { createDatabase, type DatabaseClient } from "../src/db/index.js";
import { createLogger } from "../src/lib/logger.js";
import { startServer } from "../src/server.js";

function createMemoryLogStream() {
  const chunks: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  return {
    stream,
    readLogs: () => chunks.join(""),
    readRecords: () =>
      chunks
        .join("")
        .split(/\r?\n/)
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

function makeTestEnv(
  port: number,
  databaseUrl = "postgresql://sweety:pass@127.0.0.1:5433/sweety_test"
): AppEnv {
  return {
    nodeEnv: "test",
    isDevelopment: false,
    isTest: true,
    isProduction: false,
    port,
    logLevel: "info",
    databaseUrl,
    testDatabaseUrl: databaseUrl,
    jwtSecret: "a_very_long_test_jwt_secret_at_least_32_characters",
    corsOrigins: ["http://localhost:5174"],
  };
}

function createStubDbClient(): DatabaseClient {
  return {
    pool: {} as DatabaseClient["pool"],
    db: {} as DatabaseClient["db"],
    verifyConnection: vi.fn(async () => undefined),
    close: vi.fn(async () => undefined),
  };
}

async function getClosedEphemeralPort(): Promise<number> {
  const blocker = createNetServer();
  await new Promise<void>((resolve) => {
    blocker.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = blocker.address();
  const port = typeof addr === "object" && addr !== null ? addr.port : 0;
  await new Promise<void>((resolve) => {
    blocker.close(() => resolve());
  });
  return port;
}

describe("server lifecycle and failure handling", () => {
  it("handles HTTP bind port conflict cleanly with port and EADDRINUSE diagnostics and single cleanup", async () => {
    const occupiedServer = createNetServer();
    await new Promise<void>((resolve) => {
      occupiedServer.listen(0, () => resolve());
    });

    const address = occupiedServer.address();
    const occupiedPort =
      typeof address === "object" && address !== null ? address.port : 0;
    expect(occupiedPort).toBeGreaterThan(0);

    const { stream, readLogs, readRecords } = createMemoryLogStream();
    const logger = createLogger({ level: "info", destination: stream });
    const dbClient = createStubDbClient();
    const onExit = vi.fn();

    try {
      await expect(
        startServer({
          loadEnv: () => makeTestEnv(occupiedPort),
          logger,
          createDb: () => dbClient,
          onExit,
          registerSignals: false,
        })
      ).rejects.toThrow();
    } finally {
      await new Promise<void>((resolve) => {
        occupiedServer.close(() => resolve());
      });
    }

    const logs = readLogs();
    expect(logs).not.toContain("Sweety backend listening");

    const records = readRecords();
    const failRecord = records.find(
      (record) => record.msg === "Failed to start backend server"
    );
    expect(failRecord).toBeDefined();
    expect(failRecord?.port).toBe(occupiedPort);
    expect(failRecord?.err).toMatchObject({
      name: "Error",
      code: "EADDRINUSE",
    });

    expect(dbClient.close).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(1);
  });

  it("identifies invalid configuration keys without exposing secret values or raw exception messages", async () => {
    const { stream, readLogs, readRecords } = createMemoryLogStream();
    const logger = createLogger({ level: "info", destination: stream });
    const createDb = vi.fn();
    const onExit = vi.fn();

    await expect(
      startServer({
        loadEnv: () => {
          throw new EnvValidationError(
            "Invalid environment configuration:\n- JWT_SECRET: invalid SENTINEL_ENV_MSG",
            ["PORT", "JWT_SECRET"]
          );
        },
        logger,
        createDb,
        onExit,
        registerSignals: false,
      })
    ).rejects.toThrow(EnvValidationError);

    expect(createDb).not.toHaveBeenCalled();
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(1);

    const logs = readLogs();
    expect(logs).not.toContain("Sweety backend listening");
    expect(logs).not.toContain("SENTINEL_ENV_MSG");

    const failRecord = readRecords().find(
      (record) => record.msg === "Failed to start backend server"
    );
    expect(failRecord?.err).toEqual({
      name: "EnvValidationError",
      invalidKeys: ["PORT", "JWT_SECRET"],
    });
  });

  it("preserves lazy database readiness (starts when PostgreSQL is unavailable and returns 503 on /health)", async () => {
    const unreachablePort = await getClosedEphemeralPort();
    const dbUrl = `postgresql://sweety:SENTINEL_UNREACHABLE_PW@127.0.0.1:${unreachablePort}/sweety_test`;

    const { stream, readLogs, readRecords } = createMemoryLogStream();
    const logger = createLogger({ level: "info", destination: stream });
    const onExit = vi.fn();

    const running = await startServer({
      loadEnv: () => makeTestEnv(0, dbUrl),
      logger,
      createDb: (url, opts) => createDatabase(url, opts),
      onExit,
      registerSignals: false,
    });

    try {
      const addr = running.server.address();
      const port = typeof addr === "object" && addr !== null ? addr.port : 0;
      const healthRes = await fetch(`http://127.0.0.1:${port}/health`);
      expect(healthRes.status).toBe(503);
      const body = (await healthRes.json()) as {
        status: string;
        database: string;
      };
      expect(body.status).toBe("error");
      expect(body.database).toBe("unavailable");
    } finally {
      await Promise.all([
        running.shutdown("SIGINT", 0),
        running.shutdown("SIGTERM", 0),
      ]);
    }

    const logs = readLogs();
    expect(logs).toContain("Sweety backend listening");
    expect(logs).not.toContain("SENTINEL_UNREACHABLE_PW");

    const shutdownLogs = readRecords().filter(
      (r) => r.msg === "Shutting down backend server"
    );
    expect(shutdownLogs).toHaveLength(1);
    expect(onExit).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(0);
  });

  it("logs runtime server and pool error codes without raw exception messages or duplicate cleanup", async () => {
    const { stream, readLogs, readRecords } = createMemoryLogStream();
    const logger = createLogger({ level: "info", destination: stream });
    let capturedOnPoolError: ((err: Error) => void) | undefined;
    const dbClient = createStubDbClient();
    const onExit = vi.fn();

    const running = await startServer({
      loadEnv: () => makeTestEnv(0),
      logger,
      createDb: (_url, opts) => {
        capturedOnPoolError = opts.onPoolError;
        return dbClient;
      },
      onExit,
      registerSignals: false,
    });

    const poolErr = new Error(
      "SENTINEL_POOL_MSG postgresql://sweety:SENTINEL_POOL_PW@127.0.0.1:5433/sweety_test"
    ) as Error & { code?: string };
    poolErr.code = "57P01";
    capturedOnPoolError?.(poolErr);

    const serverErr = new Error("SENTINEL_SOCKET_MSG") as Error & { code?: string };
    serverErr.code = "ECONNRESET";
    running.server.emit("error", serverErr);

    await vi.waitFor(() => {
      expect(onExit).toHaveBeenCalledTimes(1);
    });

    expect(dbClient.close).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledWith(1);

    const logs = readLogs();
    expect(logs).not.toContain("SENTINEL_POOL_MSG");
    expect(logs).not.toContain("SENTINEL_POOL_PW");
    expect(logs).not.toContain("SENTINEL_SOCKET_MSG");

    const records = readRecords();
    expect(
      records.find((r) => r.msg === "PostgreSQL pool error")?.err
    ).toEqual({
      name: "Error",
      code: "57P01",
    });
    expect(
      records.find((r) => r.msg === "HTTP server error")?.err
    ).toEqual({
      name: "Error",
      code: "ECONNRESET",
    });
  });
});

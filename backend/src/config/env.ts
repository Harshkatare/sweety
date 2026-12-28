import dotenv from "dotenv";
import { Client } from "pg";
import { z } from "zod";
import { fileURLToPath } from "node:url";

export const ROOT_ENV_PATH = fileURLToPath(
  new URL("../../../.env", import.meta.url)
);

export const REQUIRED_TEST_DB_NAME = "sweety_test";
export const DESIGNATED_TEST_DB_HOST = "127.0.0.1";
export const DESIGNATED_TEST_DB_PORT = 5433;

const LOG_LEVELS = [
  "fatal",
  "error",
  "warn",
  "info",
  "debug",
  "trace",
  "silent",
] as const;

const NODE_ENVS = ["development", "test", "production"] as const;

const PLACEHOLDER_SECRETS = new Set([
  "change_me",
  "replace_with_a_long_random_secret_at_least_32_chars",
]);

export type NodeEnv = (typeof NODE_ENVS)[number];
export type LogLevel = (typeof LOG_LEVELS)[number];

export interface AppEnv {
  readonly nodeEnv: NodeEnv;
  readonly isDevelopment: boolean;
  readonly isTest: boolean;
  readonly isProduction: boolean;
  readonly port: number;
  readonly logLevel: LogLevel;
  readonly databaseUrl: string;
  readonly testDatabaseUrl: string | undefined;
  readonly jwtSecret: string;
  readonly corsOrigins: readonly string[];
}

export class EnvValidationError extends Error {
  readonly invalidKeys: readonly string[];

  constructor(message: string, invalidKeys: readonly string[] = []) {
    super(message);
    this.name = "EnvValidationError";
    this.invalidKeys = Object.freeze([...new Set(invalidKeys)]);
  }
}

/**
 * Extracts the database name from a PostgreSQL connection URL without exposing credentials
 * or throwing uncaught URIError exceptions on malformed percent-encoding.
 */
export function extractPostgresDatabaseName(connectionString: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(connectionString);
  } catch {
    return null;
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    return null;
  }

  if (!parsed.hostname) {
    return null;
  }

  if (!parsed.pathname.startsWith("/")) {
    return null;
  }

  const rawPath = parsed.pathname.slice(1);
  if (rawPath.length === 0 || rawPath.includes("/")) {
    return null;
  }

  if (/%(?![0-9a-fA-F]{2})/.test(rawPath)) {
    return null;
  }

  let decoded: string;
  try {
    // Match pg-connection-string's decodeURI(pathname) semantics.
    decoded = decodeURI(rawPath);
  } catch {
    return null;
  }

  if (
    decoded.trim().length === 0 ||
    decoded.includes("/") ||
    decoded.includes("\0")
  ) {
    return null;
  }

  return decoded;
}

function parseCorsOrigins(raw: string): string[] | null {
  const parts = raw
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  if (parts.length === 0) {
    return null;
  }

  const normalized: string[] = [];
  for (const part of parts) {
    if (part === "*") {
      return null;
    }

    let parsed: URL;
    try {
      parsed = new URL(part);
    } catch {
      return null;
    }

    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }

    if (
      parsed.username !== "" ||
      parsed.password !== "" ||
      /^https?:\/\/[^/]*@/i.test(part)
    ) {
      return null;
    }

    if ((parsed.pathname !== "" && parsed.pathname !== "/") || parsed.search || parsed.hash) {
      return null;
    }

    if (!normalized.includes(parsed.origin)) {
      normalized.push(parsed.origin);
    }
  }

  return normalized;
}

const portSchema = z
  .string()
  .optional()
  .transform((val, ctx) => {
    if (val === undefined) {
      return 4000;
    }

    const trimmed = val.trim();
    if (!/^\d+$/.test(trimmed)) {
      ctx.addIssue({
        code: "custom",
        message: "Must be an integer between 1 and 65535",
      });
      return z.NEVER;
    }

    const portNum = Number(trimmed);
    if (portNum < 1 || portNum > 65535) {
      ctx.addIssue({
        code: "custom",
        message: "Must be an integer between 1 and 65535",
      });
      return z.NEVER;
    }

    return portNum;
  });

type DatabaseUrlCheck =
  | { ok: true; databaseUrl: string }
  | {
      ok: false;
      path: "DATABASE_URL" | "TEST_DATABASE_URL";
      message: string;
    };

export type TestDatabaseTargetResult =
  | { ok: true; databaseUrl: string }
  | { ok: false; message: string };

/**
 * Validates that a test database URL targets the fixed local sweety_test instance
 * and agrees with the installed PostgreSQL driver's effective host, port, and database.
 */
export function validateTestDatabaseTarget(
  testDatabaseUrl: string | undefined,
  databaseUrl?: string | undefined
): TestDatabaseTargetResult {
  const trimmedTestUrl = testDatabaseUrl?.trim();
  if (!trimmedTestUrl) {
    return {
      ok: false,
      message:
        "TEST_DATABASE_URL is required in test mode and never falls back to DATABASE_URL",
    };
  }

  const trimmedDbUrl = databaseUrl?.trim();
  if (trimmedDbUrl && trimmedTestUrl === trimmedDbUrl) {
    return {
      ok: false,
      message: "TEST_DATABASE_URL must not match DATABASE_URL",
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmedTestUrl);
  } catch {
    return {
      ok: false,
      message: "TEST_DATABASE_URL must be a valid PostgreSQL connection URL",
    };
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    return {
      ok: false,
      message: "TEST_DATABASE_URL must use the postgres:// or postgresql:// scheme",
    };
  }

  if (
    parsed.search !== "" ||
    parsed.hash !== "" ||
    trimmedTestUrl.includes("?") ||
    trimmedTestUrl.includes("#")
  ) {
    return {
      ok: false,
      message: "TEST_DATABASE_URL must not include query parameters or fragments",
    };
  }

  if (
    parsed.hostname !== DESIGNATED_TEST_DB_HOST ||
    parsed.port !== String(DESIGNATED_TEST_DB_PORT)
  ) {
    return {
      ok: false,
      message: `TEST_DATABASE_URL must target the designated local PostgreSQL instance (${DESIGNATED_TEST_DB_HOST}:${DESIGNATED_TEST_DB_PORT})`,
    };
  }

  const testDbName = extractPostgresDatabaseName(trimmedTestUrl);
  if (testDbName === null) {
    return {
      ok: false,
      message: "Must be a valid PostgreSQL connection URL including a single database name",
    };
  }

  if (testDbName !== REQUIRED_TEST_DB_NAME) {
    return {
      ok: false,
      message: `TEST_DATABASE_URL database name must be exactly "${REQUIRED_TEST_DB_NAME}"`,
    };
  }

  // Verify the installed pg driver's effective connection parameters without opening a socket.
  let driverClient: Client;
  try {
    driverClient = new Client({ connectionString: trimmedTestUrl });
  } catch {
    return {
      ok: false,
      message: "TEST_DATABASE_URL could not be parsed by the PostgreSQL driver",
    };
  }

  if (
    driverClient.host !== DESIGNATED_TEST_DB_HOST ||
    driverClient.port !== DESIGNATED_TEST_DB_PORT
  ) {
    return {
      ok: false,
      message: `TEST_DATABASE_URL driver target must resolve to ${DESIGNATED_TEST_DB_HOST}:${DESIGNATED_TEST_DB_PORT}`,
    };
  }

  if (driverClient.database !== REQUIRED_TEST_DB_NAME) {
    return {
      ok: false,
      message: `TEST_DATABASE_URL driver database must resolve to "${REQUIRED_TEST_DB_NAME}"`,
    };
  }

  return { ok: true, databaseUrl: trimmedTestUrl };
}

function checkDatabaseUrls(
  nodeEnv: NodeEnv,
  databaseUrl: string | undefined,
  testDatabaseUrl: string | undefined
): DatabaseUrlCheck {
  if (nodeEnv === "test") {
    const testTarget = validateTestDatabaseTarget(testDatabaseUrl, databaseUrl);
    if (!testTarget.ok) {
      return {
        ok: false,
        path: "TEST_DATABASE_URL",
        message: testTarget.message,
      };
    }

    return { ok: true, databaseUrl: testTarget.databaseUrl };
  }

  if (!databaseUrl) {
    return {
      ok: false,
      path: "DATABASE_URL",
      message: "DATABASE_URL is required in development and production",
    };
  }

  const dbName = extractPostgresDatabaseName(databaseUrl);
  if (dbName === null) {
    return {
      ok: false,
      path: "DATABASE_URL",
      message: "Must be a valid PostgreSQL connection URL including a single database name",
    };
  }

  if (dbName === REQUIRED_TEST_DB_NAME) {
    return {
      ok: false,
      path: "DATABASE_URL",
      message: `DATABASE_URL must not target "${REQUIRED_TEST_DB_NAME}" outside test mode`,
    };
  }

  return { ok: true, databaseUrl };
}

const rawEnvSchema = z
  .object({
    NODE_ENV: z.enum(NODE_ENVS).default("development"),
    PORT: portSchema,
    LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
    DATABASE_URL: z.string().trim().min(1, "Must not be empty").optional(),
    TEST_DATABASE_URL: z.string().trim().min(1, "Must not be empty").optional(),
    JWT_SECRET: z
      .string({ error: "Must be a non-empty string of at least 32 characters" })
      .refine((val) => val.length >= 32 && val.trim().length >= 32, {
        message: "Must be at least 32 non-whitespace characters",
      }),
    CORS_ORIGIN: z.string().trim().min(1, "Must specify at least one allowed origin"),
  })
  .superRefine((data, ctx) => {
    if (parseCorsOrigins(data.CORS_ORIGIN) === null) {
      ctx.addIssue({
        code: "custom",
        path: ["CORS_ORIGIN"],
        message:
          "Must be one or more comma-separated http/https origins without credentials, paths, or wildcards",
      });
    }

    const dbCheck = checkDatabaseUrls(
      data.NODE_ENV,
      data.DATABASE_URL,
      data.TEST_DATABASE_URL
    );
    if (!dbCheck.ok) {
      ctx.addIssue({
        code: "custom",
        path: [dbCheck.path],
        message: dbCheck.message,
      });
    }

    if (
      data.NODE_ENV === "production" &&
      PLACEHOLDER_SECRETS.has(data.JWT_SECRET.trim())
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["JWT_SECRET"],
        message: "Placeholder JWT_SECRET values are not allowed in production",
      });
    }
  });

/**
 * Resolves the active database URL for CLI tooling (such as migrations) without requiring HTTP/auth secrets.
 */
export function resolveDatabaseUrl(
  rawEnv: Record<string, string | undefined> = process.env
): string {
  const nodeEnvResult = z
    .enum(NODE_ENVS)
    .default("development")
    .safeParse(rawEnv.NODE_ENV === "" ? undefined : rawEnv.NODE_ENV);

  if (!nodeEnvResult.success) {
    throw new EnvValidationError(
      "Invalid environment configuration:\n- NODE_ENV: Must be development, test, or production",
      ["NODE_ENV"]
    );
  }

  const databaseUrl = rawEnv.DATABASE_URL?.trim() || undefined;
  const testDatabaseUrl = rawEnv.TEST_DATABASE_URL?.trim() || undefined;
  const dbCheck = checkDatabaseUrls(nodeEnvResult.data, databaseUrl, testDatabaseUrl);

  if (!dbCheck.ok) {
    throw new EnvValidationError(
      `Invalid environment configuration:\n- ${dbCheck.path}: ${dbCheck.message}`,
      [dbCheck.path]
    );
  }

  return dbCheck.databaseUrl;
}

/**
 * Loads the root .env file without overriding already-defined environment variables.
 */
export function loadRootEnv(envPath: string = ROOT_ENV_PATH): void {
  dotenv.config({
    path: envPath,
    override: false,
    quiet: true,
  });
}

/**
 * Validates and normalizes an environment object without exposing secret values in errors.
 */
export function parseEnv(rawEnv: Record<string, string | undefined>): AppEnv {
  const normalizedInput: Record<string, string | undefined> = {
    NODE_ENV: rawEnv.NODE_ENV === "" ? undefined : rawEnv.NODE_ENV,
    PORT: rawEnv.PORT,
    LOG_LEVEL: rawEnv.LOG_LEVEL === "" ? undefined : rawEnv.LOG_LEVEL,
    DATABASE_URL: rawEnv.DATABASE_URL,
    TEST_DATABASE_URL: rawEnv.TEST_DATABASE_URL,
    JWT_SECRET: rawEnv.JWT_SECRET,
    CORS_ORIGIN: rawEnv.CORS_ORIGIN,
  };

  const result = rawEnvSchema.safeParse(normalizedInput);
  if (!result.success) {
    const invalidKeys = result.error.issues.map((issue) =>
      issue.path.length > 0 ? issue.path.join(".") : "ENV"
    );
    const details = result.error.issues
      .map((issue, index) => `- ${invalidKeys[index]}: ${issue.message}`)
      .join("\n");

    throw new EnvValidationError(
      `Invalid environment configuration:\n${details}`,
      invalidKeys
    );
  }

  const data = result.data;
  const corsOrigins = parseCorsOrigins(data.CORS_ORIGIN);
  if (!corsOrigins) {
    throw new EnvValidationError(
      "Invalid environment configuration:\n- CORS_ORIGIN: Invalid origins",
      ["CORS_ORIGIN"]
    );
  }

  const activeDatabaseUrl =
    data.NODE_ENV === "test" ? data.TEST_DATABASE_URL! : data.DATABASE_URL!;
  const logLevel: LogLevel =
    data.LOG_LEVEL ?? (data.NODE_ENV === "test" ? "silent" : "info");

  return Object.freeze({
    nodeEnv: data.NODE_ENV,
    isDevelopment: data.NODE_ENV === "development",
    isTest: data.NODE_ENV === "test",
    isProduction: data.NODE_ENV === "production",
    port: data.PORT,
    logLevel,
    databaseUrl: activeDatabaseUrl,
    testDatabaseUrl: data.TEST_DATABASE_URL,
    jwtSecret: data.JWT_SECRET,
    corsOrigins: Object.freeze(corsOrigins),
  });
}

/**
 * Loads root .env and validates process.env.
 */
export function loadEnv(): AppEnv {
  loadRootEnv();
  return parseEnv(process.env);
}

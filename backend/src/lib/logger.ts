import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import pino, { type DestinationStream, type Logger } from "pino";
import { pinoHttp, type HttpLogger } from "pino-http";
import { EnvValidationError, type LogLevel } from "../config/env.js";
import { AppError } from "./errors.js";

const SAFE_IDENTIFIER = /^[A-Za-z0-9_.:-]{1,64}$/;

const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  "req.headers['set-cookie']",
  "res.headers['set-cookie']",
  "req.body",
  "password",
  "*.password",
  "passwordHash",
  "*.passwordHash",
  "password_hash",
  "*.password_hash",
  "token",
  "*.token",
  "jwt",
  "*.jwt",
  "secret",
  "*.secret",
  "jwtSecret",
  "*.jwtSecret",
  "databaseUrl",
  "*.databaseUrl",
  "testDatabaseUrl",
  "*.testDatabaseUrl",
  "connectionString",
  "*.connectionString",
  "glucoseValue",
  "*.glucoseValue",
  "glucose_value",
  "*.glucose_value",
];

export interface LoggerOptions {
  readonly level?: LogLevel;
  readonly destination?: DestinationStream;
}

export interface SerializedErrorInfo {
  readonly name: string;
  readonly code?: string | number;
  readonly syscall?: string;
  readonly port?: number;
  readonly statusCode?: number;
  readonly invalidKeys?: readonly string[];
}

function readSafeStringCode(value: unknown): string | number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === "string" && SAFE_IDENTIFIER.test(value)) {
    return value;
  }
  return undefined;
}

/**
 * Serializes errors to explicitly allowlisted diagnostics without exposing raw messages or stacks.
 */
export function serializeError(error: unknown): SerializedErrorInfo {
  if (error instanceof EnvValidationError) {
    return {
      name: "EnvValidationError",
      invalidKeys: error.invalidKeys,
    };
  }

  if (error instanceof AppError) {
    const code = readSafeStringCode(error.code);
    return {
      name: "AppError",
      ...(code !== undefined ? { code } : {}),
      statusCode: error.statusCode,
    };
  }

  if (error instanceof Error) {
    const name = error.constructor?.name || "Error";
    let code = readSafeStringCode((error as { code?: unknown }).code);

    if (
      code === undefined &&
      "errors" in error &&
      Array.isArray(error.errors) &&
      error.errors.length > 0 &&
      error.errors[0] instanceof Error
    ) {
      code = readSafeStringCode((error.errors[0] as { code?: unknown }).code);
    }

    const rawSyscall = (error as { syscall?: unknown }).syscall;
    const syscall =
      typeof rawSyscall === "string" && SAFE_IDENTIFIER.test(rawSyscall)
        ? rawSyscall
        : undefined;

    const rawPort = (error as { port?: unknown }).port;
    const port =
      typeof rawPort === "number" && Number.isInteger(rawPort)
        ? rawPort
        : undefined;

    return {
      name,
      ...(code !== undefined ? { code } : {}),
      ...(syscall !== undefined ? { syscall } : {}),
      ...(port !== undefined ? { port } : {}),
    };
  }

  return { name: "Error" };
}

function serializeRequest(
  req: IncomingMessage & {
    id?: unknown;
    route?: { path?: unknown };
  }
) {
  const routePath =
    typeof req.route?.path === "string" ? req.route.path : undefined;

  return {
    id: req.id,
    method: req.method,
    ...(routePath !== undefined ? { route: routePath } : {}),
  };
}

/**
 * Creates the shared Pino logger with defense-in-depth redaction and allowlisted error serialization.
 */
export function createLogger(options: LoggerOptions = {}): Logger {
  const pinoOptions: pino.LoggerOptions = {
    level: options.level ?? "info",
    redact: {
      paths: REDACT_PATHS,
      censor: "[REDACTED]",
    },
    serializers: {
      err: serializeError,
    },
    base: undefined,
  };

  return options.destination
    ? pino(pinoOptions, options.destination)
    : pino(pinoOptions);
}

/**
 * Creates the pino-http request logger with locally generated correlation IDs and trusted route templates.
 */
export function createHttpLogger(logger: Logger): HttpLogger {
  return pinoHttp({
    logger,
    wrapSerializers: false,
    quietReqLogger: true,
    quietResLogger: true,
    genReqId(_req: IncomingMessage, res: ServerResponse): string {
      const requestId = randomUUID();
      res.setHeader("X-Request-Id", requestId);
      return requestId;
    },
    serializers: {
      res(res: ServerResponse) {
        return {
          statusCode: res.statusCode,
        };
      },
      err: serializeError,
    },
    customSuccessObject(req, _res, val: Record<string, unknown>) {
      return {
        ...val,
        req: serializeRequest(req),
      };
    },
    customErrorObject(req, _res, _error, val: Record<string, unknown>) {
      return {
        ...val,
        req: serializeRequest(req),
      };
    },
    customLogLevel(_req, res, error) {
      if (error || res.statusCode >= 500) {
        return "error";
      }
      if (res.statusCode >= 400) {
        return "warn";
      }
      return "info";
    },
  });
}

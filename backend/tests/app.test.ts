import { Writable } from "node:stream";
import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createApp } from "../src/app.js";
import { AppError } from "../src/lib/errors.js";
import { createHttpLogger, createLogger } from "../src/lib/logger.js";
import { errorHandler, notFoundHandler } from "../src/middleware/error-handler.js";

const ALLOWED_ORIGIN = "http://localhost:5174";
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    readRecords: () =>
      chunks
        .join("")
        .split(/\r?\n/)
        .filter((line) => line.trim().length > 0)
        .map((line) => JSON.parse(line) as Record<string, unknown>),
  };
}

function buildTestApp(options: {
  checkDatabase?: () => Promise<void>;
  logLevel?: "silent" | "info";
  stream?: Writable;
  jsonLimit?: string;
} = {}) {
  const logger = createLogger({
    level: options.logLevel ?? "silent",
    destination: options.stream,
  });

  return createApp({
    corsOrigins: [ALLOWED_ORIGIN],
    logger,
    checkDatabase: options.checkDatabase ?? (async () => undefined),
    jsonLimit: options.jsonLimit,
  });
}

describe("express application foundation", () => {
  describe("GET /health", () => {
    it("returns 200 with connected database status and locally generated correlation ID", async () => {
      const checkDatabase = vi.fn(async () => undefined);
      const app = buildTestApp({ checkDatabase });

      const response = await request(app).get("/health");

      expect(response.status).toBe(200);
      expect(checkDatabase).toHaveBeenCalledTimes(1);
      expect(response.headers["x-request-id"]).toMatch(UUID_PATTERN);
      expect(response.body).toEqual({
        status: "ok",
        database: "connected",
        timestamp: expect.any(String),
      });
    });

    it("ignores arbitrary incoming X-Request-Id headers and generates a local UUID", async () => {
      const app = buildTestApp();
      const incomingId = "untrusted-client-header-SENTINEL_REQ_ID";
      const response = await request(app)
        .get("/health")
        .set("X-Request-Id", incomingId);

      expect(response.status).toBe(200);
      expect(response.headers["x-request-id"]).toMatch(UUID_PATTERN);
      expect(response.headers["x-request-id"]).not.toBe(incomingId);
    });

    it("returns 503 and logs allowlisted diagnostics without raw exception messages on failure", async () => {
      const { stream, readRecords } = createMemoryLogStream();
      const app = buildTestApp({
        logLevel: "info",
        stream,
        checkDatabase: async () => {
          const err = new Error(
            "SENTINEL_RAW_HEALTH_ERR postgresql://sweety:SENTINEL_HEALTH_PW@127.0.0.1:5433/sweety"
          ) as Error & { code?: string };
          err.code = "ECONNREFUSED";
          throw err;
        },
      });

      const response = await request(app).get("/health");

      expect(response.status).toBe(503);
      expect(response.headers["x-request-id"]).toMatch(UUID_PATTERN);
      expect(response.body).toEqual({
        status: "error",
        database: "unavailable",
        error: {
          code: "SERVICE_UNAVAILABLE",
          message: "Database connectivity check failed.",
          requestId: response.headers["x-request-id"],
        },
      });

      const records = readRecords();
      const serialized = JSON.stringify(records);
      expect(serialized).not.toContain("SENTINEL_RAW_HEALTH_ERR");
      expect(serialized).not.toContain("SENTINEL_HEALTH_PW");

      const warnLog = records.find(
        (record) => record.msg === "Database health check failed"
      );
      expect(warnLog).toBeDefined();
      expect(warnLog?.level).toBe(40);
      expect(warnLog?.err).toEqual({
        name: "Error",
        code: "ECONNREFUSED",
      });
    });
  });

  describe("404 and request parsing errors", () => {
    it("returns structured 404 for unknown routes and applies Cache-Control: no-store under /api", async () => {
      const app = buildTestApp();
      const response = await request(app).get("/api/does-not-exist");

      expect(response.status).toBe(404);
      expect(response.headers["cache-control"]).toBe("no-store");
      expect(response.body).toEqual({
        error: {
          code: "NOT_FOUND",
          message: "The requested route was not found.",
          requestId: response.headers["x-request-id"],
        },
      });
    });

    it("returns 400 INVALID_JSON for malformed JSON bodies", async () => {
      const app = buildTestApp();
      const response = await request(app)
        .post("/api/does-not-exist")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Content-Type", "application/json")
        .send("{malformed");

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("INVALID_JSON");
    });

    it("returns 413 PAYLOAD_TOO_LARGE when JSON exceeds configured limit", async () => {
      const app = buildTestApp({ jsonLimit: "100b" });
      const response = await request(app)
        .post("/api/does-not-exist")
        .set("Origin", ALLOWED_ORIGIN)
        .send({ data: "x".repeat(500) });

      expect(response.status).toBe(413);
      expect(response.body.error.code).toBe("PAYLOAD_TOO_LARGE");
    });

    it.each([
      {
        label: "non-JSON Content-Type",
        contentType: "text/plain",
        contentEncoding: undefined,
      },
      {
        label: "unsupported charset (charset.unsupported)",
        contentType: "application/json; charset=iso-8859-1",
        contentEncoding: undefined,
      },
      {
        label: "unsupported Content-Encoding (encoding.unsupported)",
        contentType: "application/json",
        contentEncoding: "unsupported-encoding",
      },
    ])(
      "returns 415 UNSUPPORTED_MEDIA_TYPE for $label",
      async ({ contentType, contentEncoding }) => {
        const app = buildTestApp();
        const req = request(app)
          .post("/api/does-not-exist")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Content-Type", contentType);

        if (contentEncoding) {
          req.set("Content-Encoding", contentEncoding);
        }

        const response = await req.send('{"ok":true}');

        expect(response.status).toBe(415);
        expect(response.body).toEqual({
          error: {
            code: "UNSUPPORTED_MEDIA_TYPE",
            message: expect.any(String),
            requestId: response.headers["x-request-id"],
          },
        });
      }
    );
  });

  describe("security middleware", () => {
    it("applies Helmet headers and disables x-powered-by", async () => {
      const app = buildTestApp();
      const response = await request(app).get("/health");

      expect(response.headers["x-powered-by"]).toBeUndefined();
      expect(response.headers["x-content-type-options"]).toBe("nosniff");
      expect(response.headers["x-frame-options"]).toBe("SAMEORIGIN");
    });

    it("allows configured CORS origin with credentials and omits disallowed origins", async () => {
      const app = buildTestApp();

      const allowed = await request(app)
        .get("/health")
        .set("Origin", ALLOWED_ORIGIN);
      expect(allowed.headers["access-control-allow-origin"]).toBe(ALLOWED_ORIGIN);
      expect(allowed.headers["access-control-allow-credentials"]).toBe("true");

      const disallowed = await request(app)
        .get("/health")
        .set("Origin", "https://evil.example");
      expect(disallowed.headers["access-control-allow-origin"]).toBeUndefined();
    });

    it("rejects state-changing requests from disallowed Origin, null Origin, disallowed Referer, and cross-site Sec-Fetch-Site", async () => {
      const app = buildTestApp();

      const badOrigin = await request(app)
        .post("/api/readings")
        .set("Origin", "https://evil.example")
        .send({ value: 110 });
      expect(badOrigin.status).toBe(403);
      expect(badOrigin.body.error.code).toBe("FORBIDDEN_ORIGIN");

      const nullOrigin = await request(app)
        .delete("/api/readings/123")
        .set("Origin", "null");
      expect(nullOrigin.status).toBe(403);
      expect(nullOrigin.body.error.code).toBe("FORBIDDEN_ORIGIN");

      const badReferer = await request(app)
        .put("/api/readings/123")
        .set("Referer", "https://evil.example/form")
        .send({ value: 110 });
      expect(badReferer.status).toBe(403);
      expect(badReferer.body.error.code).toBe("FORBIDDEN_ORIGIN");

      const crossSite = await request(app)
        .patch("/api/readings/123")
        .set("Sec-Fetch-Site", "cross-site")
        .send({ value: 110 });
      expect(crossSite.status).toBe(403);
      expect(crossSite.body.error.code).toBe("FORBIDDEN_ORIGIN");
    });

    it("permits state-changing requests from the allowed Origin", async () => {
      const app = buildTestApp();
      const response = await request(app)
        .post("/api/unimplemented")
        .set("Origin", ALLOWED_ORIGIN)
        .send({});

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe("NOT_FOUND");
    });
  });

  describe("centralized error handler", () => {
    function buildErrorTestApp(stream?: Writable) {
      const app = express();
      if (stream) {
        const logger = createLogger({ level: "info", destination: stream });
        app.use(createHttpLogger(logger));
      }
      app.use(express.json());
      app.get("/app-error", () => {
        throw new AppError({
          statusCode: 409,
          code: "DUPLICATE_SLOT",
          message: "You already have an After lunch reading for this date.",
          field: "slot",
        });
      });
      app.get("/zod-error", () => {
        z.object({ glucoseValue: z.number().int() }).parse({ glucoseValue: "bad" });
      });
      app.get("/items/:id", (req, res) => {
        res.status(200).json({ id: req.params.id });
      });
      app.get("/uri-error", () => {
        throw new URIError("SENTINEL_INTERNAL_URI_ERR");
      });
      app.get("/unexpected-error", () => {
        const err = new Error(
          "SENTINEL_UNEXPECTED_MSG postgresql://sweety:SENTINEL_500_SECRET@127.0.0.1:5433/sweety"
        ) as Error & { code?: string; extraSensitive?: string };
        err.code = "ECONNRESET";
        err.extraSensitive = "SENTINEL_EXTRA_PROP";
        throw err;
      });
      app.use(notFoundHandler);
      app.use(errorHandler);
      return app;
    }

    it("formats AppError with statusCode, code, message and optional field", async () => {
      const response = await request(buildErrorTestApp()).get("/app-error");
      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error: {
          code: "DUPLICATE_SLOT",
          message: "You already have an After lunch reading for this date.",
          field: "slot",
        },
      });
    });

    it("formats ZodError as 400 VALIDATION_ERROR", async () => {
      const response = await request(buildErrorTestApp()).get("/zod-error");
      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe("VALIDATION_ERROR");
      expect(response.body.error.field).toBe("glucoseValue");
    });

    it("maps status-400 router URIError to 400 INVALID_URL without echoing malformed input", async () => {
      const response = await request(buildErrorTestApp()).get("/items/%E0%A4%A");
      expect(response.status).toBe(400);
      expect(response.body).toEqual({
        error: {
          code: "INVALID_URL",
          message: "Request URL contains malformed percent-encoding.",
        },
      });
      expect(response.text).not.toContain("%E0%A4%A");
      expect(response.text).not.toContain("decode param");
    });

    it("keeps unrelated URIError failures as 500 INTERNAL_ERROR without leaking error messages", async () => {
      const { stream, readRecords } = createMemoryLogStream();
      const response = await request(buildErrorTestApp(stream)).get("/uri-error");

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: {
          code: "INTERNAL_ERROR",
          message: "An unexpected internal error occurred.",
          requestId: response.headers["x-request-id"],
        },
      });

      const records = readRecords();
      expect(JSON.stringify(records)).not.toContain("SENTINEL_INTERNAL_URI_ERR");
    });

    it("masks unexpected 500 responses and logs only allowlisted error diagnostics", async () => {
      const { stream, readRecords } = createMemoryLogStream();
      const response = await request(buildErrorTestApp(stream)).get(
        "/unexpected-error"
      );

      expect(response.status).toBe(500);
      expect(response.body).toEqual({
        error: {
          code: "INTERNAL_ERROR",
          message: "An unexpected internal error occurred.",
          requestId: response.headers["x-request-id"],
        },
      });

      const records = readRecords();
      const serialized = JSON.stringify(records);
      expect(serialized).not.toContain("SENTINEL_UNEXPECTED_MSG");
      expect(serialized).not.toContain("SENTINEL_500_SECRET");
      expect(serialized).not.toContain("SENTINEL_EXTRA_PROP");

      const errLog = records.find(
        (record) => record.msg === "Unhandled request error"
      );
      expect(errLog).toBeDefined();
      expect(errLog?.level).toBe(500 - 450); // Pino error level 50
      expect(errLog?.err).toEqual({
        name: "Error",
        code: "ECONNRESET",
      });
    });
  });

  describe("logging privacy and diagnostic contracts", () => {
    it("logs trusted route templates on matched routes, omits unknown paths, and excludes sensitive headers, cookies, bodies, and query parameters", async () => {
      const { stream, readRecords } = createMemoryLogStream();
      const app = buildTestApp({ logLevel: "info", stream });

      await request(app)
        .get(
          "/health?token=SENTINEL_QS_TOKEN&email=sentinel.user@example.com&glucoseValue=SENTINEL_GLUCOSE_987"
        )
        .set("Cookie", "sweety_session=SENTINEL_COOKIE_GET")
        .set("Authorization", "Bearer SENTINEL_AUTH_GET");

      await request(app)
        .post("/api/SENTINEL_UNKNOWN_PATH?secret=SENTINEL_QS_SECRET")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", "sweety_session=SENTINEL_COOKIE_POST")
        .set("Authorization", "Bearer SENTINEL_AUTH_POST")
        .send({
          password: "SENTINEL_BODY_PASSWORD",
          glucoseValue: "SENTINEL_BODY_GLUCOSE",
          token: "SENTINEL_BODY_TOKEN",
        });

      const records = readRecords();
      const serialized = JSON.stringify(records);

      expect(serialized).not.toContain("SENTINEL_QS_TOKEN");
      expect(serialized).not.toContain("sentinel.user@example.com");
      expect(serialized).not.toContain("SENTINEL_GLUCOSE_987");
      expect(serialized).not.toContain("SENTINEL_COOKIE_GET");
      expect(serialized).not.toContain("SENTINEL_AUTH_GET");
      expect(serialized).not.toContain("SENTINEL_UNKNOWN_PATH");
      expect(serialized).not.toContain("SENTINEL_QS_SECRET");
      expect(serialized).not.toContain("SENTINEL_COOKIE_POST");
      expect(serialized).not.toContain("SENTINEL_AUTH_POST");
      expect(serialized).not.toContain("SENTINEL_BODY_PASSWORD");
      expect(serialized).not.toContain("SENTINEL_BODY_GLUCOSE");
      expect(serialized).not.toContain("SENTINEL_BODY_TOKEN");

      const healthRecord = records.find(
        (r) => (r.req as { route?: string } | undefined)?.route === "/health"
      );
      expect(healthRecord).toBeDefined();
      expect(healthRecord?.level).toBe(30);
      expect(healthRecord?.responseTime).toEqual(expect.any(Number));
      expect(healthRecord?.req).toEqual({
        id: expect.stringMatching(UUID_PATTERN),
        method: "GET",
        route: "/health",
      });
      expect(healthRecord?.res).toEqual({ statusCode: 200 });

      const unknownRecord = records.find(
        (r) => (r.req as { method?: string } | undefined)?.method === "POST"
      );
      expect(unknownRecord).toBeDefined();
      expect(Object.keys(unknownRecord ?? {}).sort()).toEqual([
        "level",
        "msg",
        "req",
        "reqId",
        "res",
        "responseTime",
        "time",
      ]);
      expect(unknownRecord?.level).toBe(40);
      expect(unknownRecord?.responseTime).toEqual(expect.any(Number));
      expect(unknownRecord?.req).toEqual({
        id: expect.stringMatching(UUID_PATTERN),
        method: "POST",
      });
      expect(unknownRecord?.res).toEqual({ statusCode: 404 });
    });

    it("logs only the leaf route template and omits resolved router-mount parameters", async () => {
      const { stream, readRecords } = createMemoryLogStream();
      const logger = createLogger({ level: "info", destination: stream });

      const app = express();
      app.use(createHttpLogger(logger));

      const nestedRouter = express.Router();
      nestedRouter.get("/readings/:readingId", (_req, res) => {
        res.status(200).json({ ok: true });
      });
      app.use("/api/patients/:patientId", nestedRouter);

      const response = await request(app).get(
        "/api/patients/SENTINEL_MOUNT_PATIENT_ID/readings/SENTINEL_LEAF_READING_ID"
      );

      expect(response.status).toBe(200);
      expect(response.headers["x-request-id"]).toMatch(UUID_PATTERN);

      const records = readRecords();
      const serialized = JSON.stringify(records);
      expect(serialized).not.toContain("SENTINEL_MOUNT_PATIENT_ID");
      expect(serialized).not.toContain("SENTINEL_LEAF_READING_ID");

      expect(records).toHaveLength(1);
      expect(records[0]?.req).toEqual({
        id: response.headers["x-request-id"],
        method: "GET",
        route: "/readings/:readingId",
      });
      expect(records[0]?.res).toEqual({ statusCode: 200 });
    });

    it("redacts sensitive keys via Pino defense-in-depth when passed directly to logger", () => {
      const { stream, readRecords } = createMemoryLogStream();
      const logger = createLogger({ level: "info", destination: stream });

      logger.info(
        {
          password: "SENTINEL_DIRECT_PASSWORD",
          nested: {
            token: "SENTINEL_DIRECT_TOKEN",
            glucoseValue: "SENTINEL_DIRECT_GLUCOSE",
          },
          event: "diagnostic_check",
        },
        "operational event"
      );

      const records = readRecords();
      const serialized = JSON.stringify(records);
      expect(serialized).not.toContain("SENTINEL_DIRECT_PASSWORD");
      expect(serialized).not.toContain("SENTINEL_DIRECT_TOKEN");
      expect(serialized).not.toContain("SENTINEL_DIRECT_GLUCOSE");
      expect(records[0]?.event).toBe("diagnostic_check");
    });
  });
});

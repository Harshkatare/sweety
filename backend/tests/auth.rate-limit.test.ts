import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createLogger } from "../src/lib/logger.js";
import {
  AUTH_RATE_LIMIT_WINDOW_MS,
  LOGIN_ACCOUNT_LIMIT,
  LOGIN_IP_LIMIT,
  REGISTER_IP_LIMIT,
  createAuthRateLimiters,
} from "../src/lib/rate-limit/auth-rate-limit.js";
import { errorHandler } from "../src/middleware/error-handler.js";

function buildRateLimitTestApp(options?: {
  registerIpLimit?: number;
  loginIpLimit?: number;
  loginAccountLimit?: number;
}) {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json());

  const limiters = createAuthRateLimiters(options);

  app.post("/api/auth/register", limiters.registerIpLimiter, (_req, res) => {
    res.status(201).json({ ok: true });
  });

  app.post(
    "/api/auth/login",
    limiters.loginIpLimiter,
    limiters.loginAccountLimiter,
    (req, res) => {
      if (typeof req.body?.email !== "string" || req.body.email.trim() === "") {
        res.status(400).json({ error: { code: "VALIDATION_ERROR" } });
        return;
      }
      if (req.body?.fail === true) {
        res.status(401).json({ error: { code: "INVALID_CREDENTIALS" } });
        return;
      }
      res.status(200).json({ ok: true });
    }
  );

  app.use(errorHandler);
  return app;
}

describe("authentication rate limiting", () => {
  it("exposes proportional default thresholds for registration IP, login IP, and login account", () => {
    expect(AUTH_RATE_LIMIT_WINDOW_MS).toBe(15 * 60 * 1000);
    expect(REGISTER_IP_LIMIT).toBe(5);
    expect(LOGIN_IP_LIMIT).toBe(10);
    expect(LOGIN_ACCOUNT_LIMIT).toBe(5);
  });

  it("enforces the registration IP limit and isolates distinct IPs", async () => {
    const app = buildRateLimitTestApp();

    for (let i = 0; i < REGISTER_IP_LIMIT; i++) {
      const res = await request(app)
        .post("/api/auth/register")
        .set("X-Forwarded-For", "198.51.100.10")
        .send({ email: `user${i}@example.com` });
      expect(res.status).toBe(201);
      expect(res.headers["ratelimit-limit"]).toBe(String(REGISTER_IP_LIMIT));
      expect(res.headers["ratelimit-remaining"]).toBe(
        String(REGISTER_IP_LIMIT - i - 1)
      );
    }

    const blocked = await request(app)
      .post("/api/auth/register")
      .set("X-Forwarded-For", "198.51.100.10")
      .send({ email: "user-blocked@example.com" });

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many registration attempts. Please try again later.",
      },
    });

    const otherIp = await request(app)
      .post("/api/auth/register")
      .set("X-Forwarded-For", "198.51.100.11")
      .send({ email: "other@example.com" });
    expect(otherIp.status).toBe(201);
  });

  it("enforces the login IP limit independently across different accounts", async () => {
    const app = buildRateLimitTestApp();

    for (let i = 0; i < LOGIN_IP_LIMIT; i++) {
      const res = await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", "198.51.100.20")
        .send({ email: `account-${i}@example.com` });
      expect(res.status).toBe(200);
    }

    const blocked = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.20")
      .send({ email: "brand-new@example.com" });

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many login attempts. Please try again later.",
      },
    });
  });

  it("excludes successful logins from account quota without resetting accumulated failures and avoids conflicting headers", async () => {
    const app = buildRateLimitTestApp({ loginIpLimit: 20 });
    const variants = [
      "Target.User+tag@Example.COM",
      "  target.user+tag@example.com  ",
      "TARGET.USER+TAG@example.com",
      "target.user+tag@EXAMPLE.COM",
      " target.user+tag@Example.com",
    ];

    // 4 failed login attempts across casing/whitespace variants and IPs leave 1 failure remaining.
    for (let i = 0; i < LOGIN_ACCOUNT_LIMIT - 1; i++) {
      const res = await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", `198.51.100.${30 + i}`)
        .send({ email: variants[i], fail: true });
      expect(res.status).toBe(401);
      expect(res.headers["ratelimit-limit"]).toBe("20");
    }

    // Repeated successful logins do not consume account quota or reset the 4 accumulated failures.
    for (let i = 0; i < 3; i++) {
      const okRes = await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", `198.51.100.${40 + i}`)
        .send({ email: "target.user+tag@example.com", fail: false });
      expect(okRes.status).toBe(200);
      expect(okRes.headers["ratelimit-limit"]).toBe("20");
    }

    // 5th failed login still reaches auth handler (401); 6th failed login is blocked with 429.
    const fifthFailure = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.49")
      .send({ email: variants[4], fail: true });
    expect(fifthFailure.status).toBe(401);

    const blocked = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.99")
      .send({ email: "target.user+tag@example.com", fail: true });

    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many login attempts for this account. Please try again later.",
      },
    });

    // Different account from one of the earlier IPs is unaffected by Target.User's bucket.
    const unaffectedAccount = await request(app)
      .post("/api/auth/login")
      .set("X-Forwarded-For", "198.51.100.30")
      .send({ email: "other.user@example.com", fail: true });
    expect(unaffectedAccount.status).toBe(401);
  });

  it("ignores spoofed X-Forwarded-For headers when default trustProxy is disabled", async () => {
    const app = createApp({
      corsOrigins: ["http://localhost:5174"],
      logger: createLogger({ level: "silent" }),
      checkDatabase: async () => undefined,
      db: {} as Parameters<typeof createApp>[0]["db"],
      jwtSecret: "test_jwt_secret_value_with_at_least_32_characters",
      rateLimit: {
        loginIpLimit: 3,
        loginAccountLimit: 10,
      },
    });

    for (let i = 0; i < 3; i++) {
      const res = await request(app)
        .post("/api/auth/login")
        .set("Origin", "http://localhost:5174")
        .set("X-Forwarded-For", `198.51.100.${100 + i}`)
        .send({ email: "not-an-email", password: "short" });
      expect(res.status).toBe(400);
    }

    const blocked = await request(app)
      .post("/api/auth/login")
      .set("Origin", "http://localhost:5174")
      .set("X-Forwarded-For", "203.0.113.250")
      .send({ email: "not-an-email", password: "short" });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe("RATE_LIMIT_EXCEEDED");
  });

  it("skips the account limiter when email is missing or blank so validation errors remain distinct", async () => {
    const app = buildRateLimitTestApp();

    for (let i = 0; i < LOGIN_ACCOUNT_LIMIT + 2; i++) {
      const res = await request(app)
        .post("/api/auth/login")
        .set("X-Forwarded-For", `198.51.100.${50 + i}`)
        .send({ email: "   " });
      expect(res.status).toBe(400);
    }
  });

  it("returns structured 429 error with requestId through full createApp middleware", async () => {
    const app = createApp({
      corsOrigins: ["http://localhost:5174"],
      logger: createLogger({ level: "silent" }),
      checkDatabase: async () => undefined,
      db: {} as Parameters<typeof createApp>[0]["db"],
      jwtSecret: "test_jwt_secret_value_with_at_least_32_characters",
      trustProxy: 1,
      rateLimit: {
        registerIpLimit: 1,
        loginIpLimit: 2,
        loginAccountLimit: 2,
      },
    });

    const first = await request(app)
      .post("/api/auth/register")
      .set("Origin", "http://localhost:5174")
      .set("X-Forwarded-For", "203.0.113.1")
      .send({ name: "Bad", email: "invalid-email", password: "short" });
    expect(first.status).toBe(400);

    const limited = await request(app)
      .post("/api/auth/register")
      .set("Origin", "http://localhost:5174")
      .set("X-Forwarded-For", "203.0.113.1")
      .send({ name: "Bad", email: "invalid-email", password: "short" });
    expect(limited.status).toBe(429);
    expect(limited.body).toEqual({
      error: {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many registration attempts. Please try again later.",
        requestId: limited.headers["x-request-id"],
      },
    });
  });
});

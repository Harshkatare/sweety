import { Writable } from "node:stream";
import { eq } from "drizzle-orm";
import jwt from "jsonwebtoken";
import request from "supertest";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { createApp } from "../src/app.js";
import { users } from "../src/db/index.js";
import { createLogger } from "../src/lib/logger.js";
import {
  AUTH_COOKIE_NAME,
  AUTH_COOKIE_PATH,
} from "../src/modules/auth/auth.cookies.js";
import {
  createTestDatabase,
  type TestDatabaseContext,
} from "./helpers/test-db.js";

const ALLOWED_ORIGIN = "http://localhost:5174";
const TEST_JWT_SECRET = "sweety_integration_test_secret_at_least_32_chars";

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
  };
}

function findSessionCookie(
  setCookieHeader: string | string[] | undefined
): string {
  expect(setCookieHeader).toBeDefined();
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : [setCookieHeader!];
  const cookie = list.find((entry) => entry.startsWith(`${AUTH_COOKIE_NAME}=`));
  expect(cookie).toBeDefined();
  return cookie!;
}

function extractCookieToken(rawCookie: string): string {
  const rawValue = rawCookie.slice(`${AUTH_COOKIE_NAME}=`.length).split(";")[0];
  return decodeURIComponent(rawValue ?? "");
}

function assertValidSessionCookie(
  setCookieHeader: string | string[] | undefined,
  options: { isProduction: boolean }
): string {
  const rawCookie = findSessionCookie(setCookieHeader);
  expect(rawCookie).toContain("HttpOnly");
  expect(rawCookie).toContain("SameSite=Lax");
  expect(rawCookie).toContain(`Path=${AUTH_COOKIE_PATH}`);
  expect(rawCookie).toContain("Max-Age=86400");
  expect(rawCookie).not.toMatch(/Domain=/i);

  if (options.isProduction) {
    expect(rawCookie).toContain("Secure");
  } else {
    expect(rawCookie).not.toContain("Secure");
  }

  return extractCookieToken(rawCookie);
}

function assertClearedSessionCookie(
  setCookieHeader: string | string[] | undefined,
  options: { isProduction: boolean }
): void {
  const rawCookie = findSessionCookie(setCookieHeader);
  expect(rawCookie).toContain(`${AUTH_COOKIE_NAME}=;`);
  expect(rawCookie).toContain("HttpOnly");
  expect(rawCookie).toContain("SameSite=Lax");
  expect(rawCookie).toContain(`Path=${AUTH_COOKIE_PATH}`);
  expect(rawCookie).toContain("Max-Age=0");
  expect(rawCookie).not.toMatch(/Domain=/i);

  if (options.isProduction) {
    expect(rawCookie).toContain("Secure");
  } else {
    expect(rawCookie).not.toContain("Secure");
  }
}

describe("M1 authentication integration tests", () => {
  let testDb: TestDatabaseContext;

  beforeAll(async () => {
    testDb = await createTestDatabase();
  });

  beforeEach(async () => {
    await testDb.reset();
  });

  afterAll(async () => {
    await testDb.close();
  });

  function buildAuthApp(options: {
    isProduction?: boolean;
    rateLimitEnabled?: boolean;
    logLevel?: "silent" | "info";
    stream?: Writable;
  } = {}) {
    return createApp({
      corsOrigins: [ALLOWED_ORIGIN],
      logger: createLogger({
        level: options.logLevel ?? "silent",
        destination: options.stream,
      }),
      checkDatabase: testDb.verifyConnection,
      db: testDb.db,
      jwtSecret: TEST_JWT_SECRET,
      isProduction: options.isProduction ?? false,
      rateLimit: {
        enabled: options.rateLimitEnabled ?? false,
      },
    });
  }

  describe("POST /api/auth/register", () => {
    it("registers a user with normalized email, cost-12 bcrypt hash, HttpOnly cookie, and no leaked secrets", async () => {
      const app = buildAuthApp();
      const rawPassword = "  my quiet morning walk  ";

      const res = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "  Aarav.Patel  ",
          email: "  Aarav.Patel+diary@Example.COM ",
          password: rawPassword,
        });

      expect(res.status).toBe(201);
      expect(res.headers["cache-control"]).toBe("no-store");
      expect(res.body.user).toEqual({
        id: expect.any(String),
        name: "Aarav.Patel",
        email: "aarav.patel+diary@example.com",
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });
      expect(res.body.user).not.toHaveProperty("passwordHash");
      expect(res.body.user).not.toHaveProperty("password");
      expect(res.body).not.toHaveProperty("token");
      expect(res.body).not.toHaveProperty("accessToken");
      expect(res.body).not.toHaveProperty("refreshToken");

      const token = assertValidSessionCookie(res.headers["set-cookie"], {
        isProduction: false,
      });
      const decoded = jwt.verify(token, TEST_JWT_SECRET, {
        algorithms: ["HS256"],
      }) as jwt.JwtPayload;
      expect(decoded.sub).toBe(res.body.user.id);
      expect((decoded.exp as number) - (decoded.iat as number)).toBe(86_400);

      const [stored] = await testDb.db
        .select()
        .from(users)
        .where(eq(users.id, res.body.user.id));
      expect(stored).toBeDefined();
      expect(stored?.email).toBe("aarav.patel+diary@example.com");
      expect(stored?.passwordHash).toMatch(/^\$2[abxy]\$12\$/);
      expect(stored?.passwordHash).not.toBe(rawPassword);
    });

    it("rejects sequential duplicate registrations including case/whitespace variants while keeping dot and plus-tag identities distinct", async () => {
      const app = buildAuthApp();

      const first = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "Meera",
          email: "meera.rao+health@example.com",
          password: "unique passphrase 1",
        });
      expect(first.status).toBe(201);

      const duplicateVariant = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "Meera Duplicate",
          email: "  MEERA.RAO+HEALTH@Example.COM ",
          password: "unique passphrase 2",
        });
      expect(duplicateVariant.status).toBe(409);
      expect(duplicateVariant.body.error).toMatchObject({
        code: "EMAIL_ALREADY_EXISTS",
        field: "email",
      });
      expect(duplicateVariant.headers["set-cookie"]).toBeUndefined();

      // Dots and plus tags remain distinct addresses per PRD 14.3.
      const withoutDot = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "Meera NoDot",
          email: "meerarao+health@example.com",
          password: "unique passphrase 3",
        });
      expect(withoutDot.status).toBe(201);

      const withoutPlus = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "Meera Base",
          email: "meera.rao@example.com",
          password: "unique passphrase 4",
        });
      expect(withoutPlus.status).toBe(201);
    });

    it("enforces email uniqueness consistently under concurrent duplicate registrations", async () => {
      const app = buildAuthApp();

      const results = await Promise.all(
        Array.from({ length: 5 }, (_, index) =>
          request(app)
            .post("/api/auth/register")
            .set("Origin", ALLOWED_ORIGIN)
            .send({
              name: `Concurrent ${index}`,
              email: index % 2 === 0 ? "concurrent@example.com" : " CONCURRENT@EXAMPLE.COM ",
              password: "unique concurrent phrase",
            })
        )
      );

      const created = results.filter((res) => res.status === 201);
      const conflicts = results.filter((res) => res.status === 409);

      expect(created).toHaveLength(1);
      expect(conflicts).toHaveLength(4);
      for (const conflict of conflicts) {
        expect(conflict.body.error).toMatchObject({
          code: "EMAIL_ALREADY_EXISTS",
          field: "email",
        });
        expect(conflict.headers["set-cookie"]).toBeUndefined();
      }

      const rows = await testDb.db
        .select()
        .from(users)
        .where(eq(users.email, "concurrent@example.com"));
      expect(rows).toHaveLength(1);
    });

    it("validates required fields, common passwords, and UTF-8 byte boundaries", async () => {
      const app = buildAuthApp();

      const missingName = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "   ",
          email: "valid@example.com",
          password: "unique passphrase",
        });
      expect(missingName.status).toBe(400);
      expect(missingName.body.error).toMatchObject({
        code: "VALIDATION_ERROR",
        field: "name",
      });

      const invalidEmail = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "Valid Name",
          email: "not-an-email",
          password: "unique passphrase",
        });
      expect(invalidEmail.status).toBe(400);
      expect(invalidEmail.body.error).toMatchObject({
        code: "VALIDATION_ERROR",
        field: "email",
      });

      const commonPw = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "Valid Name",
          email: "valid@example.com",
          password: "Password123",
        });
      expect(commonPw.status).toBe(400);
      expect(commonPw.body.error).toMatchObject({
        code: "VALIDATION_ERROR",
        field: "password",
      });

      const over72Bytes = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "Valid Name",
          email: "valid@example.com",
          password: "😀".repeat(19),
        });
      expect(over72Bytes.status).toBe(400);
      expect(over72Bytes.body.error).toMatchObject({
        code: "VALIDATION_ERROR",
        field: "password",
      });
    });
  });

  describe("POST /api/auth/login and production cookie security", () => {
    it("authenticates normalized email with exact spaced password and sets Secure cookie in production", async () => {
      const app = buildAuthApp({ isProduction: true });
      const password = "  plain lowercase words  ";

      const regRes = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "Kiran",
          email: "Kiran.Verma+tracker@Example.COM",
          password,
        });
      expect(regRes.status).toBe(201);
      assertValidSessionCookie(regRes.headers["set-cookie"], {
        isProduction: true,
      });

      const loginRes = await request(app)
        .post("/api/auth/login")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          email: "  kiran.verma+tracker@example.com ",
          password,
        });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.user).toEqual(regRes.body.user);
      expect(loginRes.body.user).not.toHaveProperty("passwordHash");
      expect(loginRes.body).not.toHaveProperty("token");
      assertValidSessionCookie(loginRes.headers["set-cookie"], {
        isProduction: true,
      });
    });

    it("returns generic 401 INVALID_CREDENTIALS for wrong password, whitespace-altered password, or unknown email", async () => {
      const app = buildAuthApp();
      const password = "  spaced password 1  ";

      await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "Kiran",
          email: "kiran@example.com",
          password,
        });

      const wrongPw = await request(app)
        .post("/api/auth/login")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          email: "kiran@example.com",
          password: "spaced password 1",
        });

      const unknownEmail = await request(app)
        .post("/api/auth/login")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          email: "nobody@example.com",
          password: "any-password-here",
        });

      for (const res of [wrongPw, unknownEmail]) {
        expect(res.status).toBe(401);
        expect(res.body.error).toEqual({
          code: "INVALID_CREDENTIALS",
          message: "Invalid email or password.",
          requestId: res.headers["x-request-id"],
        });
        expect(res.headers["set-cookie"]).toBeUndefined();
      }
    });
  });

  describe("cookie-only authentication middleware and /api/auth/me", () => {
    it("accepts valid cookie JWT, rejects Bearer-only auth, and rejects invalid, expired, or deleted-user tokens", async () => {
      const app = buildAuthApp();

      const regRes = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "Devika",
          email: "devika@example.com",
          password: "secure diary phrase",
        });
      expect(regRes.status).toBe(201);
      const token = assertValidSessionCookie(regRes.headers["set-cookie"], {
        isProduction: false,
      });

      const meRes = await request(app)
        .get("/api/auth/me")
        .set("Cookie", `${AUTH_COOKIE_NAME}=${token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.user).toEqual(regRes.body.user);
      expect(meRes.body.user).not.toHaveProperty("passwordHash");

      // Bearer header alone must NOT grant access.
      const bearerRes = await request(app)
        .get("/api/auth/me")
        .set("Authorization", `Bearer ${token}`);
      expect(bearerRes.status).toBe(401);
      expect(bearerRes.body.error.code).toBe("UNAUTHORIZED");

      // Missing cookie.
      const missingRes = await request(app).get("/api/auth/me");
      expect(missingRes.status).toBe(401);
      expect(missingRes.body.error.code).toBe("UNAUTHORIZED");

      // Malformed cookie.
      const malformedRes = await request(app)
        .get("/api/auth/me")
        .set("Cookie", `${AUTH_COOKIE_NAME}=malformed-jwt`);
      expect(malformedRes.status).toBe(401);
      expect(malformedRes.body.error.code).toBe("UNAUTHORIZED");

      // Wrong signature.
      const wrongSigToken = jwt.sign({}, "other_secret_key_at_least_32_characters", {
        algorithm: "HS256",
        subject: regRes.body.user.id,
        expiresIn: 60,
      });
      const wrongSigRes = await request(app)
        .get("/api/auth/me")
        .set("Cookie", `${AUTH_COOKIE_NAME}=${wrongSigToken}`);
      expect(wrongSigRes.status).toBe(401);
      expect(wrongSigRes.body.error.code).toBe("UNAUTHORIZED");

      // Expired JWT.
      const expiredToken = jwt.sign({}, TEST_JWT_SECRET, {
        algorithm: "HS256",
        subject: regRes.body.user.id,
        expiresIn: -5,
      });
      const expiredRes = await request(app)
        .get("/api/auth/me")
        .set("Cookie", `${AUTH_COOKIE_NAME}=${expiredToken}`);
      expect(expiredRes.status).toBe(401);
      expect(expiredRes.body.error.code).toBe("UNAUTHORIZED");

      // User deleted after token issuance.
      await testDb.db.delete(users).where(eq(users.id, regRes.body.user.id));
      const deletedUserRes = await request(app)
        .get("/api/auth/me")
        .set("Cookie", `${AUTH_COOKIE_NAME}=${token}`);
      expect(deletedUserRes.status).toBe(401);
      expect(deletedUserRes.body.error.code).toBe("UNAUTHORIZED");
    });
  });

  describe("login-to-logout lifecycle with cookie-preserving agent", () => {
    it("authenticates /me after login, clears cookie on logout, and rejects /me afterward", async () => {
      // Supertest agent runs over plain HTTP; Secure cookie flags are verified separately in production-mode tests.
      const app = buildAuthApp({ isProduction: false });
      const password = "my morning glucose password";

      const registerRes = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "Rohan",
          email: "rohan@example.com",
          password,
        });
      expect(registerRes.status).toBe(201);

      const agent = request.agent(app);

      const unauthBefore = await agent.get("/api/auth/me");
      expect(unauthBefore.status).toBe(401);
      expect(unauthBefore.headers["cache-control"]).toBe("no-store");

      const loginRes = await agent
        .post("/api/auth/login")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          email: "rohan@example.com",
          password,
        });
      expect(loginRes.status).toBe(200);
      expect(loginRes.headers["cache-control"]).toBe("no-store");
      assertValidSessionCookie(loginRes.headers["set-cookie"], {
        isProduction: false,
      });

      const meWhileLoggedIn = await agent.get("/api/auth/me");
      expect(meWhileLoggedIn.status).toBe(200);
      expect(meWhileLoggedIn.headers["cache-control"]).toBe("no-store");
      expect(meWhileLoggedIn.body.user.email).toBe("rohan@example.com");

      const logoutRes = await agent
        .post("/api/auth/logout")
        .set("Origin", ALLOWED_ORIGIN);
      expect(logoutRes.status).toBe(204);
      expect(logoutRes.headers["cache-control"]).toBe("no-store");
      expect(logoutRes.text).toBe("");
      assertClearedSessionCookie(logoutRes.headers["set-cookie"], {
        isProduction: false,
      });

      const meAfterLogout = await agent.get("/api/auth/me");
      expect(meAfterLogout.status).toBe(401);
      expect(meAfterLogout.body.error.code).toBe("UNAUTHORIZED");
    });

    it("clears the session cookie with Secure in production mode", async () => {
      const prodApp = buildAuthApp({ isProduction: true });
      const logoutRes = await request(prodApp)
        .post("/api/auth/logout")
        .set("Origin", ALLOWED_ORIGIN);

      expect(logoutRes.status).toBe(204);
      assertClearedSessionCookie(logoutRes.headers["set-cookie"], {
        isProduction: true,
      });
    });
  });

  describe("origin protection edge cases on auth mutations", () => {
    it("rejects untrusted, conflicting, and browser-missing-origin auth mutations while allowing trusted Origin+Referer", async () => {
      const app = buildAuthApp();

      const conflictingOriginReferer = await request(app)
        .post("/api/auth/login")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Referer", "https://evil.example/phish")
        .send({ email: "a@example.com", password: "password1234" });
      expect(conflictingOriginReferer.status).toBe(403);
      expect(conflictingOriginReferer.body.error.code).toBe("FORBIDDEN_ORIGIN");

      const crossSiteWithAllowedOrigin = await request(app)
        .post("/api/auth/logout")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Sec-Fetch-Site", "cross-site");
      expect(crossSiteWithAllowedOrigin.status).toBe(403);
      expect(crossSiteWithAllowedOrigin.body.error.code).toBe("FORBIDDEN_ORIGIN");

      const untrustedOriginTrustedReferer = await request(app)
        .post("/api/auth/login")
        .set("Origin", "https://evil.example")
        .set("Referer", `${ALLOWED_ORIGIN}/login`)
        .send({ email: "a@example.com", password: "password1234" });
      expect(untrustedOriginTrustedReferer.status).toBe(403);
      expect(untrustedOriginTrustedReferer.body.error.code).toBe("FORBIDDEN_ORIGIN");

      for (const badReferer of ["not-a-valid-url", "javascript:alert(1)"]) {
        const res = await request(app)
          .post("/api/auth/logout")
          .set("Referer", badReferer);
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe("FORBIDDEN_ORIGIN");
      }

      for (const badSecFetchSite of [
        "unknown-site",
        "none",
        "same-origin, cross-site",
        "same-origin, same-site",
      ]) {
        const res = await request(app)
          .post("/api/auth/logout")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Sec-Fetch-Site", badSecFetchSite);
        expect(res.status).toBe(403);
        expect(res.body.error.code).toBe("FORBIDDEN_ORIGIN");
      }

      const browserMissingOrigin = await request(app)
        .post("/api/auth/register")
        .set("Sec-Fetch-Mode", "cors")
        .set("Sec-Fetch-Site", "same-site")
        .send({
          name: "Test",
          email: "test@example.com",
          password: "unique passphrase",
        });
      expect(browserMissingOrigin.status).toBe(403);
      expect(browserMissingOrigin.body.error.code).toBe("FORBIDDEN_ORIGIN");

      const browserSameOriginNoOriginHeader = await request(app)
        .post("/api/auth/logout")
        .set("Sec-Fetch-Site", "same-origin");
      expect(browserSameOriginNoOriginHeader.status).toBe(204);

      const matchingOriginAndReferer = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Referer", `${ALLOWED_ORIGIN}/register?next=/`)
        .set("Sec-Fetch-Site", "same-origin")
        .send({
          name: "Valid",
          email: "origin.ok@example.com",
          password: "unique passphrase",
        });
      expect(matchingOriginAndReferer.status).toBe(201);
    });
  });

  describe("logging privacy across auth flows", () => {
    it("never writes passwords, password hashes, cookies, JWTs, or user emails to logs", async () => {
      const { stream, readLogs } = createMemoryLogStream();
      const app = buildAuthApp({ logLevel: "info", stream });

      const sentinelEmail = "sentinel.patient+private@example.com";
      const sentinelPassword = "SENTINEL_AUTH_PASSWORD_VALUE";

      const regRes = await request(app)
        .post("/api/auth/register")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          name: "Sentinel Patient",
          email: sentinelEmail,
          password: sentinelPassword,
        });
      expect(regRes.status).toBe(201);

      const token = extractCookieToken(
        findSessionCookie(regRes.headers["set-cookie"])
      );

      await request(app)
        .post("/api/auth/login")
        .set("Origin", ALLOWED_ORIGIN)
        .send({
          email: sentinelEmail,
          password: "SENTINEL_WRONG_PASSWORD",
        });

      await request(app)
        .get("/api/auth/me")
        .set("Cookie", `${AUTH_COOKIE_NAME}=${token}`);

      await request(app)
        .post("/api/auth/logout")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", `${AUTH_COOKIE_NAME}=${token}`);

      const logs = readLogs();
      expect(logs.length).toBeGreaterThan(0);
      expect(logs).not.toContain(sentinelEmail);
      expect(logs).not.toContain(sentinelPassword);
      expect(logs).not.toContain("SENTINEL_WRONG_PASSWORD");
      expect(logs).not.toContain(token);
      expect(logs).not.toContain(AUTH_COOKIE_NAME);
      expect(logs).not.toContain("$2b$12$");
    });
  });
});

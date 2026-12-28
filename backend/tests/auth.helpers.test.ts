import type { Response } from "express";
import jwt, { type JwtPayload } from "jsonwebtoken";
import { describe, expect, it, vi } from "vitest";
import { AppError } from "../src/lib/errors.js";
import {
  AUTH_COOKIE_MAX_AGE_MS,
  AUTH_COOKIE_NAME,
  AUTH_COOKIE_PATH,
  clearAuthCookie,
  setAuthCookie,
} from "../src/modules/auth/auth.cookies.js";
import {
  BCRYPT_COST,
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
} from "../src/modules/auth/auth.password.js";
import {
  loginSchema,
  normalizeEmail,
  registerSchema,
} from "../src/modules/auth/auth.schema.js";
import {
  AUTH_TOKEN_TTL_SECONDS,
  signAuthToken,
  verifyAuthToken,
} from "../src/modules/auth/auth.tokens.js";

const TEST_SECRET = "test_jwt_secret_value_with_at_least_32_characters";
const TEST_USER_ID = "11111111-2222-4333-8444-555555555555";

function createMockResponse() {
  const cookie = vi.fn();
  return {
    response: { cookie } as unknown as Response,
    cookie,
  };
}

describe("auth validation and normalization", () => {
  it("trims and lowercases email while preserving dots and plus tags", () => {
    expect(normalizeEmail("  Alice.Smith+sweety@Example.COM  ")).toBe(
      "alice.smith+sweety@example.com"
    );

    const parsed = registerSchema.parse({
      name: "  Alice Smith  ",
      email: "  Alice.Smith+tag@Example.COM ",
      password: "all lowercase words",
    });

    expect(parsed.name).toBe("Alice Smith");
    expect(parsed.email).toBe("alice.smith+tag@example.com");
    expect(parsed.password).toBe("all lowercase words");
  });

  it("preserves leading, trailing, and internal spaces in passwords without composition rules", () => {
    const spacedPassword = "  my simple passphrase  ";
    const parsed = registerSchema.parse({
      name: "Patient",
      email: "patient@example.com",
      password: spacedPassword,
    });

    expect(parsed.password).toBe(spacedPassword);
  });

  it("rejects passwords shorter than 8 characters including multibyte characters", () => {
    expect(() =>
      registerSchema.parse({
        name: "Patient",
        email: "patient@example.com",
        password: "1234567",
      })
    ).toThrow(/8 characters/);

    // 7 four-byte emojis is 14 UTF-16 code units, but still only 7 Unicode characters.
    expect(() =>
      registerSchema.parse({
        name: "Patient",
        email: "patient@example.com",
        password: "😀😀😀😀😀😀😀",
      })
    ).toThrow(/8 characters/);

    const validEightChars = registerSchema.parse({
      name: "Patient",
      email: "patient@example.com",
      password: "😀😀😀😀😀😀😀😀",
    });
    expect(validEightChars.password).toBe("😀😀😀😀😀😀😀😀");
  });

  it("enforces 72 UTF-8 byte maximum on ASCII and multibyte passwords without silent truncation", () => {
    expect(
      registerSchema.parse({
        name: "Patient",
        email: "patient@example.com",
        password: "a".repeat(72),
      }).password
    ).toHaveLength(72);

    expect(() =>
      registerSchema.parse({
        name: "Patient",
        email: "patient@example.com",
        password: "a".repeat(73),
      })
    ).toThrow(/72 UTF-8 bytes/);

    // "é" is 2 UTF-8 bytes: 36 * 2 = 72 bytes (valid), 37 * 2 = 74 bytes (rejected).
    expect(
      registerSchema.parse({
        name: "Patient",
        email: "patient@example.com",
        password: "é".repeat(36),
      }).password
    ).toBe("é".repeat(36));

    expect(() =>
      registerSchema.parse({
        name: "Patient",
        email: "patient@example.com",
        password: "é".repeat(37),
      })
    ).toThrow(/72 UTF-8 bytes/);

    // "😀" is 4 UTF-8 bytes: 18 * 4 = 72 bytes (valid), 19 * 4 = 76 bytes (rejected).
    expect(
      registerSchema.parse({
        name: "Patient",
        email: "patient@example.com",
        password: "😀".repeat(18),
      }).password
    ).toBe("😀".repeat(18));

    expect(() =>
      registerSchema.parse({
        name: "Patient",
        email: "patient@example.com",
        password: "😀".repeat(19),
      })
    ).toThrow(/72 UTF-8 bytes/);

    // Mixed boundary: 70 ASCII bytes + 2-byte char = 72 bytes (valid); 71 + 2 = 73 (rejected).
    expect(
      registerSchema.parse({
        name: "Patient",
        email: "patient@example.com",
        password: `${"a".repeat(70)}é`,
      }).password
    ).toBe(`${"a".repeat(70)}é`);

    expect(() =>
      registerSchema.parse({
        name: "Patient",
        email: "patient@example.com",
        password: `${"a".repeat(71)}é`,
      })
    ).toThrow(/72 UTF-8 bytes/);

    // Login also rejects > 72 UTF-8 bytes so bcrypt never silently truncates.
    expect(() =>
      loginSchema.parse({
        email: "patient@example.com",
        password: "a".repeat(73),
      })
    ).toThrow(/72 UTF-8 bytes/);
  });

  it("rejects common passwords case-insensitively during registration", () => {
    for (const weak of ["password", "Password123", "QWERTY123", "12345678"]) {
      expect(() =>
        registerSchema.parse({
          name: "Patient",
          email: "patient@example.com",
          password: weak,
        })
      ).toThrow(/too common/i);
    }
  });
});

describe("bcrypt password hashing", () => {
  it("hashes with cost factor 12 in practical time and verifies exact passwords including spaces", async () => {
    expect(BCRYPT_COST).toBe(12);
    const password = "  correct horse battery staple  ";

    const start = performance.now();
    const hash = await hashPassword(password);
    const elapsedMs = performance.now() - start;

    expect(hash).toMatch(/^\$2[abxy]\$12\$/);
    expect(elapsedMs).toBeLessThan(2000);
    expect(await verifyPassword(password, hash)).toBe(true);
    expect(await verifyPassword(password.trim(), hash)).toBe(false);
    expect(await verifyPassword("wrong password", hash)).toBe(false);

    await expect(verifyDummyPassword("any-password")).resolves.toBeUndefined();
  });
});

describe("JWT token helpers", () => {
  it("signs a 24-hour HS256 JWT with userId in sub and verifies it", () => {
    expect(AUTH_TOKEN_TTL_SECONDS).toBe(86_400);

    const token = signAuthToken(TEST_USER_ID, TEST_SECRET);
    const decoded = jwt.verify(token, TEST_SECRET, {
      algorithms: ["HS256"],
    }) as JwtPayload;

    expect(decoded.sub).toBe(TEST_USER_ID);
    expect(decoded.iat).toBeTypeOf("number");
    expect(decoded.exp).toBeTypeOf("number");
    expect((decoded.exp as number) - (decoded.iat as number)).toBe(86_400);

    expect(verifyAuthToken(token, TEST_SECRET)).toEqual({
      userId: TEST_USER_ID,
    });
  });

  it("rejects expired, wrong-secret, unsigned, non-HS256, malformed, and invalid-sub tokens with 401 AppError", () => {
    const expiredToken = jwt.sign({}, TEST_SECRET, {
      algorithm: "HS256",
      subject: TEST_USER_ID,
      expiresIn: -10,
    });
    const wrongSecretToken = signAuthToken(
      TEST_USER_ID,
      "different_secret_value_at_least_32_characters"
    );
    const unsignedToken = `${Buffer.from(
      JSON.stringify({ alg: "none", typ: "JWT" })
    ).toString("base64url")}.${Buffer.from(
      JSON.stringify({ sub: TEST_USER_ID })
    ).toString("base64url")}.`;
    const hs512Token = jwt.sign({}, TEST_SECRET, {
      algorithm: "HS512",
      subject: TEST_USER_ID,
      expiresIn: 60,
    });
    const nonUuidSubToken = jwt.sign({}, TEST_SECRET, {
      algorithm: "HS256",
      subject: "not-a-uuid",
      expiresIn: 60,
    });
    const missingSubToken = jwt.sign({ userId: TEST_USER_ID }, TEST_SECRET, {
      algorithm: "HS256",
      expiresIn: 60,
    });

    for (const badToken of [
      "not.a.jwt",
      expiredToken,
      wrongSecretToken,
      unsignedToken,
      hs512Token,
      nonUuidSubToken,
      missingSubToken,
    ]) {
      expect(() => verifyAuthToken(badToken, TEST_SECRET)).toThrow(AppError);
      try {
        verifyAuthToken(badToken, TEST_SECRET);
      } catch (err) {
        expect((err as AppError).statusCode).toBe(401);
        expect((err as AppError).code).toBe("UNAUTHORIZED");
      }
    }
  });
});

describe("auth cookie helpers", () => {
  it("sets host-only HttpOnly SameSite=Lax cookie aligned with 24h lifetime and clears it with matching flags", () => {
    expect(AUTH_COOKIE_NAME).toBe("sweety_session");
    expect(AUTH_COOKIE_PATH).toBe("/api");
    expect(AUTH_COOKIE_MAX_AGE_MS).toBe(86_400_000);

    const devMock = createMockResponse();
    setAuthCookie(devMock.response, "jwt-token-value", false);
    expect(devMock.cookie).toHaveBeenCalledWith(
      AUTH_COOKIE_NAME,
      "jwt-token-value",
      {
        httpOnly: true,
        secure: false,
        sameSite: "lax",
        path: AUTH_COOKIE_PATH,
        maxAge: AUTH_COOKIE_MAX_AGE_MS,
      }
    );
    expect(devMock.cookie.mock.calls[0]?.[2]).not.toHaveProperty("domain");

    const prodMock = createMockResponse();
    setAuthCookie(prodMock.response, "jwt-token-value", true);
    expect(prodMock.cookie.mock.calls[0]?.[2]).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: AUTH_COOKIE_PATH,
      maxAge: AUTH_COOKIE_MAX_AGE_MS,
    });

    const clearMock = createMockResponse();
    clearAuthCookie(clearMock.response, true);
    expect(clearMock.cookie).toHaveBeenCalledWith(AUTH_COOKIE_NAME, "", {
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: AUTH_COOKIE_PATH,
      maxAge: 0,
      expires: new Date(0),
    });
    expect(clearMock.cookie.mock.calls[0]?.[2]).not.toHaveProperty("domain");
  });
});

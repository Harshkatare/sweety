import path from "node:path";
import { Client } from "pg";
import { describe, expect, it, vi } from "vitest";
import {
  DESIGNATED_TEST_DB_HOST,
  DESIGNATED_TEST_DB_PORT,
  EnvValidationError,
  REQUIRED_TEST_DB_NAME,
  ROOT_ENV_PATH,
  extractPostgresDatabaseName,
  parseEnv,
  resolveDatabaseUrl,
  validateTestDatabaseTarget,
} from "../src/config/env.js";

const VALID_SECRET = "a_very_long_test_jwt_secret_at_least_32_characters";
const DEV_DB_URL = "postgresql://sweety:dev_pass@127.0.0.1:5433/sweety";
const TEST_DB_URL = "postgresql://sweety:test_pass@127.0.0.1:5433/sweety_test";

function baseDevEnv(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return {
    NODE_ENV: "development",
    PORT: "4000",
    DATABASE_URL: DEV_DB_URL,
    JWT_SECRET: VALID_SECRET,
    CORS_ORIGIN: "http://localhost:5174",
    ...overrides,
  };
}

function baseTestEnv(
  overrides: Record<string, string | undefined> = {}
): Record<string, string | undefined> {
  return {
    NODE_ENV: "test",
    PORT: "4000",
    TEST_DATABASE_URL: TEST_DB_URL,
    JWT_SECRET: VALID_SECRET,
    CORS_ORIGIN: "http://localhost:5174",
    ...overrides,
  };
}

describe("environment configuration", () => {
  it("does not mutate process.env when importing env utilities (M-1)", async () => {
    const prevCorsOrigin = process.env.CORS_ORIGIN;
    const prevJwtSecret = process.env.JWT_SECRET;
    try {
      delete process.env.CORS_ORIGIN;
      process.env.JWT_SECRET = "preexisting_process_env_secret_value_32ch";

      vi.resetModules();
      const envModule = await import("../src/config/env.js");

      expect(process.env.CORS_ORIGIN).toBeUndefined();
      expect(process.env.JWT_SECRET).toBe("preexisting_process_env_secret_value_32ch");

      envModule.loadRootEnv();
      expect(process.env.JWT_SECRET).toBe("preexisting_process_env_secret_value_32ch");
    } finally {
      if (prevCorsOrigin === undefined) {
        delete process.env.CORS_ORIGIN;
      } else {
        process.env.CORS_ORIGIN = prevCorsOrigin;
      }
      if (prevJwtSecret === undefined) {
        delete process.env.JWT_SECRET;
      } else {
        process.env.JWT_SECRET = prevJwtSecret;
      }
    }
  });

  it("resolves root .env path independent of process.cwd()", () => {
    expect(path.basename(ROOT_ENV_PATH)).toBe(".env");
    expect(ROOT_ENV_PATH).not.toContain(`${path.sep}backend${path.sep}.env`);
  });

  it("extracts PostgreSQL database names safely and rejects malformed/ambiguous URLs (M-2)", () => {
    expect(extractPostgresDatabaseName(DEV_DB_URL)).toBe("sweety");
    expect(extractPostgresDatabaseName(TEST_DB_URL)).toBe("sweety_test");
    expect(
      extractPostgresDatabaseName("postgresql://user:pass@127.0.0.1:5433/%73weety%5Ftest")
    ).toBe("sweety_test");
    expect(
      extractPostgresDatabaseName("postgresql://user:pass@127.0.0.1:5433/sweety%2Ftest")
    ).toBe("sweety%2Ftest");

    expect(
      extractPostgresDatabaseName("postgresql://user:pass@127.0.0.1:5433//sweety_test")
    ).toBeNull();
    expect(
      extractPostgresDatabaseName("postgresql://user:pass@127.0.0.1:5433/sweety_test/")
    ).toBeNull();
    expect(
      extractPostgresDatabaseName("postgresql://user:pass@127.0.0.1:5433/sweety_test/extra")
    ).toBeNull();
    expect(
      extractPostgresDatabaseName("postgresql://user:pass@127.0.0.1:5433/bad%ZZ")
    ).toBeNull();
    expect(
      extractPostgresDatabaseName("postgresql://user:pass@127.0.0.1:5433/bad%2")
    ).toBeNull();
    expect(
      extractPostgresDatabaseName("postgresql://user:pass@127.0.0.1:5433/bad%E0%A4%A")
    ).toBeNull();
    expect(
      extractPostgresDatabaseName("postgresql://user:pass@127.0.0.1:5433/%20%20")
    ).toBeNull();
    expect(
      extractPostgresDatabaseName("postgresql://user:pass@127.0.0.1:5433/?database=sweety_test")
    ).toBeNull();
    expect(extractPostgresDatabaseName("mysql://user:pass@localhost/sweety")).toBeNull();
    expect(extractPostgresDatabaseName("postgresql://user:pass@localhost:5433")).toBeNull();
    expect(extractPostgresDatabaseName("not-a-url")).toBeNull();
  });

  it("parses valid development environment", () => {
    const env = parseEnv(baseDevEnv());
    expect(env.nodeEnv).toBe("development");
    expect(env.isDevelopment).toBe(true);
    expect(env.isTest).toBe(false);
    expect(env.isProduction).toBe(false);
    expect(env.port).toBe(4000);
    expect(env.logLevel).toBe("info");
    expect(env.databaseUrl).toBe(DEV_DB_URL);
    expect(env.corsOrigins).toEqual(["http://localhost:5174"]);
  });

  it("parses valid test environment using TEST_DATABASE_URL exclusively", () => {
    const env = parseEnv(
      baseTestEnv({
        DATABASE_URL: DEV_DB_URL,
      })
    );
    expect(env.nodeEnv).toBe("test");
    expect(env.isTest).toBe(true);
    expect(env.logLevel).toBe("silent");
    expect(env.databaseUrl).toBe(TEST_DB_URL);
    expect(env.testDatabaseUrl).toBe(TEST_DB_URL);
  });

  it("accepts validly percent-encoded credentials and sweety_test database names that agree with pg driver (M-2/H1)", () => {
    const validEncodedUrls = [
      "postgresql://sweety:test_pass@127.0.0.1:5433/%73weety%5Ftest",
      "postgresql://sweety:my%20pass@127.0.0.1:5433/%73weety%5Ftest",
      "postgresql://sweety:p%23ss%3Fword@127.0.0.1:5433/sweety%5Ftest",
    ];

    for (const encodedUrl of validEncodedUrls) {
      const driverClient = new Client({ connectionString: encodedUrl });
      expect(driverClient.host).toBe(DESIGNATED_TEST_DB_HOST);
      expect(driverClient.port).toBe(DESIGNATED_TEST_DB_PORT);
      expect(driverClient.database).toBe(REQUIRED_TEST_DB_NAME);

      const env = parseEnv(
        baseTestEnv({
          TEST_DATABASE_URL: encodedUrl,
        })
      );
      expect(env.databaseUrl).toBe(encodedUrl);
      expect(
        resolveDatabaseUrl({
          NODE_ENV: "test",
          TEST_DATABASE_URL: encodedUrl,
        })
      ).toBe(encodedUrl);
    }
  });

  it("rejects literal-space credentials paired with percent-encoded database name where pg driver disagrees (H1)", () => {
    const parserDisagreementUrl =
      "postgresql://sweety:my pass@127.0.0.1:5433/%73weety%5Ftest";

    // Confirm parser disagreement without opening a connection.
    expect(extractPostgresDatabaseName(parserDisagreementUrl)).toBe(
      REQUIRED_TEST_DB_NAME
    );
    const driverClient = new Client({ connectionString: parserDisagreementUrl });
    expect(driverClient.database).toBe("sweety%5Ftest");

    const check = validateTestDatabaseTarget(parserDisagreementUrl);
    expect(check).toEqual({
      ok: false,
      message: expect.stringContaining(REQUIRED_TEST_DB_NAME),
    });

    expect(() =>
      parseEnv(baseTestEnv({ TEST_DATABASE_URL: parserDisagreementUrl }))
    ).toThrow(EnvValidationError);

    expect(() =>
      resolveDatabaseUrl({
        NODE_ENV: "test",
        TEST_DATABASE_URL: parserDisagreementUrl,
      })
    ).toThrow(EnvValidationError);
  });

  it("rejects effective driver host, port, and database mismatches on TEST_DATABASE_URL (H1)", () => {
    const mismatchedTargets = [
      "postgresql://sweety:pass@localhost:5433/sweety_test",
      "postgresql://sweety:pass@127.0.0.2:5433/sweety_test",
      "postgresql://sweety:pass@[::1]:5433/sweety_test",
      "postgresql://sweety:pass@127.0.0.1:5432/sweety_test",
      "postgresql://sweety:pass@127.0.0.1/sweety_test",
      "postgresql://sweety:pass@127.0.0.1:/sweety_test",
      "postgresql://sweety:pass@127.0.0.1:5433/sweety",
      "postgresql://sweety:pass@127.0.0.1:5433/other_test",
      "postgresql://sweety:pass@127.0.0.1:5433/sweety%2Ftest",
      "postgresql://sweety:pass@127.0.0.1:5433/sweety_test%20",
    ];

    for (const url of mismatchedTargets) {
      expect(validateTestDatabaseTarget(url).ok).toBe(false);
      expect(() =>
        parseEnv(baseTestEnv({ TEST_DATABASE_URL: url }))
      ).toThrow(EnvValidationError);
      expect(() =>
        resolveDatabaseUrl({
          NODE_ENV: "test",
          TEST_DATABASE_URL: url,
        })
      ).toThrow(EnvValidationError);
    }
  });

  it("rejects malformed percent-encoding and ambiguous multi-slash URLs with EnvValidationError (M-2)", () => {
    const badUrls = [
      "postgresql://sweety:secret_pw@127.0.0.1:5433/bad%ZZ",
      "postgresql://sweety:secret_pw@127.0.0.1:5433/bad%2",
      "postgresql://sweety:secret_pw@127.0.0.1:5433/bad%E0%A4%A",
      "postgresql://sweety:secret_pw@127.0.0.1:5433//sweety_test",
      "postgresql://sweety:secret_pw@127.0.0.1:5433/sweety_test/",
      "postgresql://sweety:secret_pw@127.0.0.1:5433/sweety_test/extra",
      "postgresql://sweety:secret_pw@127.0.0.1:5433/%20%20",
      "postgresql://sweety:secret_pw@127.0.0.1:5433/?database=sweety_test",
    ];

    for (const url of badUrls) {
      expect(() => parseEnv(baseTestEnv({ TEST_DATABASE_URL: url }))).toThrow(
        EnvValidationError
      );
      expect(() => parseEnv(baseDevEnv({ DATABASE_URL: url }))).toThrow(
        EnvValidationError
      );
    }

    expect(() =>
      parseEnv(
        baseTestEnv({
          TEST_DATABASE_URL: "postgresql://sweety:secret_pw@127.0.0.1:5433/sweety%2Ftest",
        })
      )
    ).toThrow(EnvValidationError);
  });

  it("parses valid production environment with multiple normalized CORS origins", () => {
    const env = parseEnv(
      baseDevEnv({
        NODE_ENV: "production",
        PORT: "8080",
        CORS_ORIGIN: "https://sweety.example.com/, https://www.sweety.example.com",
      })
    );
    expect(env.isProduction).toBe(true);
    expect(env.port).toBe(8080);
    expect(env.corsOrigins).toEqual([
      "https://sweety.example.com",
      "https://www.sweety.example.com",
    ]);
  });

  it("prevents test mode from falling back to DATABASE_URL when TEST_DATABASE_URL is missing", () => {
    expect(() =>
      parseEnv(
        baseTestEnv({
          TEST_DATABASE_URL: undefined,
          DATABASE_URL: DEV_DB_URL,
        })
      )
    ).toThrow(EnvValidationError);
  });

  it("requires exact database name sweety_test in test mode, rejecting _test suffix variants", () => {
    expect(REQUIRED_TEST_DB_NAME).toBe("sweety_test");

    expect(() =>
      parseEnv(
        baseTestEnv({
          TEST_DATABASE_URL: "postgresql://sweety:pass@127.0.0.1:5433/sweety",
        })
      )
    ).toThrow(/sweety_test/);

    expect(() =>
      parseEnv(
        baseTestEnv({
          TEST_DATABASE_URL: "postgresql://sweety:pass@127.0.0.1:5433/other_test",
        })
      )
    ).toThrow(/sweety_test/);
  });

  it("rejects query parameter and fragment overrides on TEST_DATABASE_URL in parseEnv and resolveDatabaseUrl", () => {
    const queryOverrideUrls = [
      `${TEST_DB_URL}?host=evil.example`,
      `${TEST_DB_URL}?port=5432`,
      `${TEST_DB_URL}?dbname=sweety`,
      `${TEST_DB_URL}?database=sweety`,
      `${TEST_DB_URL}?sslmode=disable`,
      `${TEST_DB_URL}?options=-c%20search_path%3Dpublic`,
      `${TEST_DB_URL}?`,
      `${TEST_DB_URL}#fragment`,
    ];

    for (const url of queryOverrideUrls) {
      expect(() =>
        parseEnv(
          baseTestEnv({
            TEST_DATABASE_URL: url,
          })
        )
      ).toThrow(EnvValidationError);

      expect(() =>
        resolveDatabaseUrl({
          NODE_ENV: "test",
          TEST_DATABASE_URL: url,
        })
      ).toThrow(EnvValidationError);
    }
  });

  it("prevents development or production from targeting sweety_test", () => {
    expect(() =>
      parseEnv(
        baseDevEnv({
          DATABASE_URL: TEST_DB_URL,
        })
      )
    ).toThrow(/sweety_test/);

    expect(() =>
      parseEnv(
        baseDevEnv({
          DATABASE_URL: "postgresql://sweety:pass@127.0.0.1:5433/%73weety%5Ftest",
        })
      )
    ).toThrow(/sweety_test/);
  });

  it("rejects whitespace-only or insufficient JWT secrets while preserving valid secrets verbatim (M-4)", () => {
    expect(() => parseEnv(baseDevEnv({ JWT_SECRET: " ".repeat(32) }))).toThrow(
      EnvValidationError
    );
    expect(() => parseEnv(baseDevEnv({ JWT_SECRET: "\t\n ".repeat(16) }))).toThrow(
      EnvValidationError
    );
    expect(() =>
      parseEnv(baseDevEnv({ JWT_SECRET: `${" ".repeat(20)}short_part` }))
    ).toThrow(EnvValidationError);

    const secretWithSpaces = "  a valid secret passphrase that exceeds 32 chars  ";
    const env = parseEnv(baseDevEnv({ JWT_SECRET: secretWithSpaces }));
    expect(env.jwtSecret).toBe(secretWithSpaces);
  });

  it("rejects CORS origin URLs containing embedded credentials (M-4)", () => {
    expect(() =>
      parseEnv(baseDevEnv({ CORS_ORIGIN: "http://user:pass@localhost:5174" }))
    ).toThrow(EnvValidationError);
    expect(() =>
      parseEnv(baseDevEnv({ CORS_ORIGIN: "http://user@localhost:5174" }))
    ).toThrow(EnvValidationError);
    expect(() =>
      parseEnv(baseDevEnv({ CORS_ORIGIN: "http://@localhost:5174" }))
    ).toThrow(EnvValidationError);
  });

  it("produces single non-duplicated validation error messages for empty or invalid PORT (L-4)", () => {
    for (const invalidPort of ["", "   ", "abc", "0", "70000"]) {
      let caught: unknown;
      try {
        parseEnv(baseDevEnv({ PORT: invalidPort }));
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(EnvValidationError);
      const message = (caught as Error).message;
      const portLines = message
        .split("\n")
        .filter((line) => line.startsWith("- PORT:"));
      expect(portLines).toHaveLength(1);
    }
  });

  it("rejects missing required fields and invalid values", () => {
    expect(() => parseEnv(baseDevEnv({ DATABASE_URL: undefined }))).toThrow(
      EnvValidationError
    );
    expect(() => parseEnv(baseDevEnv({ JWT_SECRET: "short" }))).toThrow(
      EnvValidationError
    );
    expect(() => parseEnv(baseDevEnv({ NODE_ENV: "staging" }))).toThrow(
      EnvValidationError
    );
    expect(() => parseEnv(baseDevEnv({ CORS_ORIGIN: "*" }))).toThrow(
      EnvValidationError
    );
    expect(() =>
      parseEnv(baseDevEnv({ CORS_ORIGIN: "http://localhost:5174/path" }))
    ).toThrow(EnvValidationError);
  });

  it("rejects placeholder JWT_SECRET in production", () => {
    expect(() =>
      parseEnv(
        baseDevEnv({
          NODE_ENV: "production",
          JWT_SECRET: "replace_with_a_long_random_secret_at_least_32_chars",
        })
      )
    ).toThrow(EnvValidationError);
  });

  it("never exposes sensitive values in validation error messages", () => {
    const secret = "top_secret_jwt_value_123";
    const dbPassword = "super_secret_pg_password";
    const badUrl = `postgresql://sweety:${dbPassword}@127.0.0.1:5433/bad%ZZ`;

    let caught: unknown;
    try {
      parseEnv(
        baseTestEnv({
          JWT_SECRET: secret,
          TEST_DATABASE_URL: badUrl,
        })
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EnvValidationError);
    const message = (caught as Error).message;
    expect(message).toContain("JWT_SECRET");
    expect(message).toContain("TEST_DATABASE_URL");
    expect(message).not.toContain(secret);
    expect(message).not.toContain(dbPassword);
    expect(message).not.toContain(badUrl);
  });

  it("resolves environment-appropriate database URLs for migrations without requiring auth secrets", () => {
    expect(
      resolveDatabaseUrl({
        NODE_ENV: "development",
        DATABASE_URL: DEV_DB_URL,
      })
    ).toBe(DEV_DB_URL);

    expect(
      resolveDatabaseUrl({
        NODE_ENV: "test",
        DATABASE_URL: DEV_DB_URL,
        TEST_DATABASE_URL: TEST_DB_URL,
      })
    ).toBe(TEST_DB_URL);

    expect(() =>
      resolveDatabaseUrl({
        NODE_ENV: "test",
        DATABASE_URL: DEV_DB_URL,
      })
    ).toThrow(EnvValidationError);

    expect(() =>
      resolveDatabaseUrl({
        NODE_ENV: "development",
        DATABASE_URL: TEST_DB_URL,
      })
    ).toThrow(EnvValidationError);
  });
});

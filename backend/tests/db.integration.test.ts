import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import { Client, type Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { REQUIRED_TEST_DB_NAME } from "../src/config/env.js";
import {
  GLUCOSE_MAX_VALUE,
  GLUCOSE_MIN_VALUE,
  READING_SLOTS,
  readings,
  users,
} from "../src/db/index.js";
import {
  createTestDatabase,
  getPgError,
  insertTestReading,
  insertTestUser,
  resetTestDatabase,
  validateTestDatabaseEnv,
  verifyConnectedTestDatabase,
  type TestDatabaseContext,
} from "./helpers/test-db.js";

const VALID_TEST_URL = "postgresql://sweety:pass@127.0.0.1:5433/sweety_test";
const VALID_DEV_URL = "postgresql://sweety:pass@127.0.0.1:5433/sweety";

describe("test database isolation and cleanup safeguards", () => {
  it("requires NODE_ENV=test and TEST_DATABASE_URL without DATABASE_URL fallback", () => {
    expect(() =>
      validateTestDatabaseEnv({
        NODE_ENV: undefined,
        TEST_DATABASE_URL: VALID_TEST_URL,
      })
    ).toThrow(/NODE_ENV=test/);

    expect(() =>
      validateTestDatabaseEnv({
        NODE_ENV: "development",
        TEST_DATABASE_URL: VALID_TEST_URL,
      })
    ).toThrow(/NODE_ENV=test/);

    expect(() =>
      validateTestDatabaseEnv({
        NODE_ENV: "production",
        TEST_DATABASE_URL: VALID_TEST_URL,
      })
    ).toThrow(/NODE_ENV=test/);

    expect(() =>
      validateTestDatabaseEnv({
        NODE_ENV: "test",
        DATABASE_URL: VALID_DEV_URL,
      })
    ).toThrow(/TEST_DATABASE_URL is required/);

    expect(() =>
      validateTestDatabaseEnv({
        NODE_ENV: "test",
        DATABASE_URL: VALID_TEST_URL,
        TEST_DATABASE_URL: VALID_TEST_URL,
      })
    ).toThrow(/must not match DATABASE_URL/);

    expect(() =>
      validateTestDatabaseEnv({
        NODE_ENV: "test",
        TEST_DATABASE_URL: VALID_DEV_URL,
      })
    ).toThrow(/sweety_test/);

    expect(() =>
      validateTestDatabaseEnv({
        NODE_ENV: "test",
        TEST_DATABASE_URL: "postgresql://sweety:pass@localhost:5433/sweety_test",
      })
    ).toThrow(/127\.0\.0\.1:5433/);

    expect(() =>
      validateTestDatabaseEnv({
        NODE_ENV: "test",
        TEST_DATABASE_URL: "postgresql://sweety:pass@127.0.0.1:5432/sweety_test",
      })
    ).toThrow(/127\.0\.0\.1:5433/);

    expect(
      validateTestDatabaseEnv({
        NODE_ENV: "test",
        DATABASE_URL: VALID_DEV_URL,
        TEST_DATABASE_URL: VALID_TEST_URL,
      })
    ).toBe(VALID_TEST_URL);
  });

  it("rejects query parameter and fragment overrides on TEST_DATABASE_URL before connecting", () => {
    const queryOverrideUrls = [
      `${VALID_TEST_URL}?host=evil.example`,
      `${VALID_TEST_URL}?host=/var/run/postgresql`,
      `${VALID_TEST_URL}?hostaddr=192.0.2.1`,
      `${VALID_TEST_URL}?port=5432`,
      `${VALID_TEST_URL}?dbname=sweety`,
      `${VALID_TEST_URL}?database=sweety`,
      `${VALID_TEST_URL}?host=127.0.0.1&port=5432&dbname=sweety`,
      `${VALID_TEST_URL}?sslmode=disable`,
      `${VALID_TEST_URL}?options=-c%20statement_timeout%3D1`,
      `${VALID_TEST_URL}?`,
      `${VALID_TEST_URL}#fragment`,
    ];

    for (const url of queryOverrideUrls) {
      expect(() =>
        validateTestDatabaseEnv({
          NODE_ENV: "test",
          TEST_DATABASE_URL: url,
        })
      ).toThrow(/query parameters or fragments/);
    }
  });

  it("enforces pg driver effective target agreement across validateTestDatabaseEnv, createTestDatabase, and resetTestDatabase without connecting", async () => {
    const validPercentEncodedUrl =
      "postgresql://sweety:my%20pass@127.0.0.1:5433/%73weety%5Ftest";
    expect(
      validateTestDatabaseEnv({
        NODE_ENV: "test",
        TEST_DATABASE_URL: validPercentEncodedUrl,
      })
    ).toBe(validPercentEncodedUrl);

    const parserDisagreementUrl =
      "postgresql://sweety:my pass@127.0.0.1:5433/%73weety%5Ftest";
    expect(new Client({ connectionString: parserDisagreementUrl }).database).toBe(
      "sweety%5Ftest"
    );

    for (const invalidTarget of [
      parserDisagreementUrl,
      "postgresql://sweety:pass@127.0.0.1/sweety_test",
      "postgresql://sweety:pass@127.0.0.1:/sweety_test",
      "postgresql://sweety:pass@[::1]:5433/sweety_test",
      "postgresql://sweety:pass@127.0.0.1:5433/sweety_test%20",
    ]) {
      expect(() =>
        validateTestDatabaseEnv({
          NODE_ENV: "test",
          TEST_DATABASE_URL: invalidTarget,
        })
      ).toThrow();
    }

    const spyPool = {
      connect: vi.fn(),
    } as unknown as Pool;

    await expect(
      resetTestDatabase(spyPool, {
        NODE_ENV: "test",
        TEST_DATABASE_URL: parserDisagreementUrl,
      })
    ).rejects.toThrow(/sweety_test/);
    expect(spyPool.connect).not.toHaveBeenCalled();

    await expect(
      createTestDatabase({
        NODE_ENV: "test",
        TEST_DATABASE_URL: parserDisagreementUrl,
      })
    ).rejects.toThrow(/sweety_test/);
  });

  it("refuses cleanup when connected database is not sweety_test and runs cleanup on the verified connection", async () => {
    await expect(
      verifyConnectedTestDatabase({
        query: vi.fn(async () => ({ rows: [{ database_name: "sweety" }] })),
      })
    ).rejects.toThrow(/connected database is "sweety", expected "sweety_test"/);

    await expect(
      verifyConnectedTestDatabase({
        query: vi.fn(async () => ({ rows: [] })),
      })
    ).rejects.toThrow(/connected database is "undefined", expected "sweety_test"/);

    const devClientQueries: string[] = [];
    const devRelease = vi.fn();
    const devPool = {
      connect: vi.fn(async () => ({
        query: vi.fn(async (sqlText: string) => {
          devClientQueries.push(sqlText);
          return { rows: [{ database_name: "sweety" }] };
        }),
        release: devRelease,
      })),
    } as unknown as Pool;

    await expect(
      resetTestDatabase(devPool, {
        NODE_ENV: "test",
        TEST_DATABASE_URL: VALID_TEST_URL,
      })
    ).rejects.toThrow(/connected database is "sweety", expected "sweety_test"/);

    expect(devClientQueries).toEqual([
      "SELECT current_database() AS database_name",
    ]);
    expect(devRelease).toHaveBeenCalledTimes(1);

    const testClientQueries: string[] = [];
    const testRelease = vi.fn();
    const testClient = {
      query: vi.fn(async (sqlText: string) => {
        testClientQueries.push(sqlText);
        return { rows: [{ database_name: "sweety_test" }] };
      }),
      release: testRelease,
    } as unknown as PoolClient;

    const verifiedPool = {
      connect: vi.fn(async () => testClient),
      query: vi.fn(),
    } as unknown as Pool;

    await resetTestDatabase(verifiedPool, {
      NODE_ENV: "test",
      TEST_DATABASE_URL: VALID_TEST_URL,
    });

    expect(verifiedPool.query).not.toHaveBeenCalled();
    expect(testClientQueries).toEqual([
      "SELECT current_database() AS database_name",
      "TRUNCATE TABLE readings, users RESTART IDENTITY CASCADE",
    ]);
    expect(testRelease).toHaveBeenCalledTimes(1);
  });

  it("verifies connected database identity against the designated sweety_test database", async () => {
    const client = await createTestDatabase();
    try {
      const conn = await client.pool.connect();
      try {
        await expect(verifyConnectedTestDatabase(conn)).resolves.toBe(
          REQUIRED_TEST_DB_NAME
        );
      } finally {
        conn.release();
      }
    } finally {
      await client.close();
    }
  });
});

describe("PostgreSQL schema and constraints integration", () => {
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

  it("persists users and readings with UUID primary keys, calendar DATE, and UTC timestamps", async () => {
    const user = await insertTestUser(testDb.db, {
      name: "Aarav Patel",
      email: "aarav@example.com",
      passwordHash: "$2b$12$examplehashvalueexamplehashvalueexamplehashvalue1234",
    });

    expect(user.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(user.name).toBe("Aarav Patel");
    expect(user.email).toBe("aarav@example.com");
    expect(user.createdAt).toBeInstanceOf(Date);
    expect(user.updatedAt).toBeInstanceOf(Date);

    const reading = await insertTestReading(testDb.db, user.id, {
      date: "2026-10-15",
      slot: "After lunch",
      glucoseValue: 142,
    });

    expect(reading.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    );
    expect(reading.userId).toBe(user.id);
    expect(reading.date).toBe("2026-10-15");
    expect(reading.slot).toBe("After lunch");
    expect(reading.glucoseValue).toBe(142);
    expect(reading.createdAt).toBeInstanceOf(Date);
    expect(reading.updatedAt).toBeInstanceOf(Date);

    const storedReadings = await testDb.db
      .select()
      .from(readings)
      .where(eq(readings.userId, user.id));
    expect(storedReadings).toHaveLength(1);
    expect(storedReadings[0]).toEqual(reading);
  });

  it("enforces required fields on users and readings", async () => {
    let caughtUserErr: unknown;
    try {
      await testDb.pool.query(
        "INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3)",
        [null, "missing-name@example.com", "hash"]
      );
    } catch (error) {
      caughtUserErr = error;
    }
    expect(getPgError(caughtUserErr)?.code).toBe("23502");

    const user = await insertTestUser(testDb.db);
    let caughtReadingErr: unknown;
    try {
      await testDb.pool.query(
        "INSERT INTO readings (user_id, date, slot, glucose_value) VALUES ($1, $2, $3, $4)",
        [user.id, "2026-10-15", "Morning (fasting)", null]
      );
    } catch (error) {
      caughtReadingErr = error;
    }
    expect(getPgError(caughtReadingErr)?.code).toBe("23502");
  });

  it("enforces unique email addresses", async () => {
    await insertTestUser(testDb.db, { email: "patient@example.com" });

    let caught: unknown;
    try {
      await insertTestUser(testDb.db, { email: "patient@example.com" });
    } catch (error) {
      caught = error;
    }

    const pgErr = getPgError(caught);
    expect(pgErr?.code).toBe("23505");
    expect(pgErr?.constraint).toBe("users_email_unique");
  });

  it("enforces foreign-key integrity on readings.user_id", async () => {
    const nonexistentUserId = randomUUID();

    let caught: unknown;
    try {
      await insertTestReading(testDb.db, nonexistentUserId, {
        date: "2026-10-15",
        slot: "Morning (fasting)",
        glucoseValue: 105,
      });
    } catch (error) {
      caught = error;
    }

    const pgErr = getPgError(caught);
    expect(pgErr?.code).toBe("23503");
    expect(pgErr?.constraint).toBe("readings_user_id_users_id_fk");

    const owner = await insertTestUser(testDb.db);
    await insertTestReading(testDb.db, owner.id);
    await testDb.db.delete(users).where(eq(users.id, owner.id));

    const remaining = await testDb.db
      .select()
      .from(readings)
      .where(eq(readings.userId, owner.id));
    expect(remaining).toHaveLength(0);
  });

  it("enforces inclusive glucose range boundaries 40-600", async () => {
    const user = await insertTestUser(testDb.db);

    const minReading = await insertTestReading(testDb.db, user.id, {
      date: "2026-10-15",
      slot: "Morning (fasting)",
      glucoseValue: GLUCOSE_MIN_VALUE,
    });
    const maxReading = await insertTestReading(testDb.db, user.id, {
      date: "2026-10-15",
      slot: "After dinner",
      glucoseValue: GLUCOSE_MAX_VALUE,
    });

    expect(minReading.glucoseValue).toBe(40);
    expect(maxReading.glucoseValue).toBe(600);

    for (const outOfRangeValue of [39, 601]) {
      let caught: unknown;
      try {
        await insertTestReading(testDb.db, user.id, {
          date: "2026-10-15",
          slot: "After lunch",
          glucoseValue: outOfRangeValue,
        });
      } catch (error) {
        caught = error;
      }

      const pgErr = getPgError(caught);
      expect(pgErr?.code).toBe("23514");
      expect(pgErr?.constraint).toBe("readings_glucose_value_range");
    }
  });

  it("accepts only the four PRD slots in chronological enum order and rejects invalid slots", async () => {
    const user = await insertTestUser(testDb.db);

    // Insert in reverse order to verify PostgreSQL enum ordering matches PRD chronological order.
    for (const slot of [...READING_SLOTS].reverse()) {
      await insertTestReading(testDb.db, user.id, {
        date: "2026-10-15",
        slot,
        glucoseValue: 115,
      });
    }

    const ordered = await testDb.db
      .select()
      .from(readings)
      .where(and(eq(readings.userId, user.id), eq(readings.date, "2026-10-15")))
      .orderBy(asc(readings.slot));

    expect(ordered.map((r) => r.slot)).toEqual([...READING_SLOTS]);

    for (const invalidSlot of ["Before sleep", "morning_fasting", ""]) {
      let caught: unknown;
      try {
        await testDb.pool.query(
          "INSERT INTO readings (user_id, date, slot, glucose_value) VALUES ($1, $2, $3::reading_slot, $4)",
          [user.id, "2026-10-16", invalidSlot, 110]
        );
      } catch (error) {
        caught = error;
      }

      expect(getPgError(caught)?.code).toBe("22P02");
    }
  });

  it("rejects duplicate (user_id, date, slot) while allowing the same slot on another date", async () => {
    const user = await insertTestUser(testDb.db);

    await insertTestReading(testDb.db, user.id, {
      date: "2026-10-15",
      slot: "After breakfast",
      glucoseValue: 128,
    });

    let caught: unknown;
    try {
      await insertTestReading(testDb.db, user.id, {
        date: "2026-10-15",
        slot: "After breakfast",
        glucoseValue: 132,
      });
    } catch (error) {
      caught = error;
    }

    const pgErr = getPgError(caught);
    expect(pgErr?.code).toBe("23505");
    expect(pgErr?.constraint).toBe("readings_user_date_slot_unique");

    const nextDay = await insertTestReading(testDb.db, user.id, {
      date: "2026-10-16",
      slot: "After breakfast",
      glucoseValue: 120,
    });
    expect(nextDay.date).toBe("2026-10-16");
  });

  it("allows different users to record independent readings for the same date and slots", async () => {
    const userA = await insertTestUser(testDb.db, { email: "a@example.com" });
    const userB = await insertTestUser(testDb.db, { email: "b@example.com" });

    for (const slot of READING_SLOTS) {
      await insertTestReading(testDb.db, userA.id, {
        date: "2026-10-15",
        slot,
        glucoseValue: 100,
      });
      await insertTestReading(testDb.db, userB.id, {
        date: "2026-10-15",
        slot,
        glucoseValue: 150,
      });
    }

    const userAReadings = await testDb.db
      .select()
      .from(readings)
      .where(eq(readings.userId, userA.id));
    const userBReadings = await testDb.db
      .select()
      .from(readings)
      .where(eq(readings.userId, userB.id));

    expect(userAReadings).toHaveLength(4);
    expect(userBReadings).toHaveLength(4);
    expect(userAReadings.every((r) => r.glucoseValue === 100)).toBe(true);
    expect(userBReadings.every((r) => r.glucoseValue === 150)).toBe(true);
  });

  it("enforces at most one reading per slot and four per day under concurrent inserts", async () => {
    const user = await insertTestUser(testDb.db);

    const duplicateAttempts = await Promise.allSettled(
      Array.from({ length: 6 }, (_, index) =>
        insertTestReading(testDb.db, user.id, {
          date: "2026-10-15",
          slot: "After lunch",
          glucoseValue: 120 + index,
        })
      )
    );

    const fulfilled = duplicateAttempts.filter((r) => r.status === "fulfilled");
    const rejected = duplicateAttempts.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(5);
    for (const failure of rejected) {
      expect(getPgError(failure.reason)?.code).toBe("23505");
    }

    // Fill the remaining three slots concurrently alongside an extra conflicting attempt.
    const mixedAttempts = await Promise.allSettled([
      insertTestReading(testDb.db, user.id, {
        date: "2026-10-15",
        slot: "Morning (fasting)",
        glucoseValue: 95,
      }),
      insertTestReading(testDb.db, user.id, {
        date: "2026-10-15",
        slot: "After breakfast",
        glucoseValue: 128,
      }),
      insertTestReading(testDb.db, user.id, {
        date: "2026-10-15",
        slot: "After dinner",
        glucoseValue: 116,
      }),
      insertTestReading(testDb.db, user.id, {
        date: "2026-10-15",
        slot: "Morning (fasting)",
        glucoseValue: 98,
      }),
    ]);

    expect(mixedAttempts.filter((r) => r.status === "fulfilled")).toHaveLength(3);
    expect(mixedAttempts.filter((r) => r.status === "rejected")).toHaveLength(1);

    const countResult = await testDb.db
      .select({ count: sql<number>`count(*)::int` })
      .from(readings)
      .where(and(eq(readings.userId, user.id), eq(readings.date, "2026-10-15")));

    expect(countResult[0]?.count).toBe(4);
  });

  it("cleans up sweety_test data safely between tests", async () => {
    const user = await insertTestUser(testDb.db);
    await insertTestReading(testDb.db, user.id);

    await testDb.reset();

    const remainingUsers = await testDb.db.select().from(users);
    const remainingReadings = await testDb.db.select().from(readings);

    expect(remainingUsers).toHaveLength(0);
    expect(remainingReadings).toHaveLength(0);
  });
});

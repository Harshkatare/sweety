import { and, eq } from "drizzle-orm";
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
import {
  GLUCOSE_MAX_VALUE,
  GLUCOSE_MIN_VALUE,
  READING_SLOTS,
  readings,
  users,
} from "../src/db/index.js";
import {
  DEMO_USER,
  SeedAccountCollisionError,
  SeedTargetValidationError,
  buildDemoReadings,
  resolveAuthorizedRemoteSeedTarget,
  resolveSafeSeedDatabaseTarget,
  seedDemoData,
} from "../src/db/seed.js";
import { getMonthToDateRange, getPreviousMonthRange } from "../src/lib/date.js";
import { createLogger } from "../src/lib/logger.js";
import { hashPassword, verifyPassword } from "../src/modules/auth/auth.password.js";
import { registerSchema } from "../src/modules/auth/auth.schema.js";
import { createReadingSchema } from "../src/modules/readings/readings.schema.js";
import {
  createTestDatabase,
  insertTestReading,
  insertTestUser,
  type TestDatabaseContext,
} from "./helpers/test-db.js";

const TEST_JWT_SECRET = "sweety_seed_integration_test_secret_32_chars";

describe("Demo seed data, safeguards, and idempotency", () => {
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

  it("generates valid readings across current and previous calendar months including boundaries and all four slots for today", () => {
    expect(() =>
      registerSchema.parse({
        name: DEMO_USER.name,
        email: DEMO_USER.email,
        password: DEMO_USER.password,
      })
    ).not.toThrow();

    const testInstants = [
      new Date("2026-12-28T18:45:00.000Z"), // 2026-12-29 IST
      new Date("2026-01-01T06:00:00.000Z"), // 2026-01-01 IST (Dec 2025 prev month)
      new Date("2024-03-01T06:00:00.000Z"), // 2024-03-01 IST (Feb 29 leap year prev month)
    ];

    for (const instant of testInstants) {
      const { todayDate, entries } = buildDemoReadings(instant);
      const mtd = getMonthToDateRange(todayDate);
      const prev = getPreviousMonthRange(todayDate);

      const seenKeys = new Set<string>();
      const todaySlots = new Set<string>();
      let hasPrevMonth = false;
      let hasCurrentMonth = false;

      for (const entry of entries) {
        expect(() => createReadingSchema.parse(entry)).not.toThrow();
        expect(entry.glucoseValue).toBeGreaterThanOrEqual(GLUCOSE_MIN_VALUE);
        expect(entry.glucoseValue).toBeLessThanOrEqual(GLUCOSE_MAX_VALUE);
        expect(entry.date <= todayDate).toBe(true);

        const key = `${entry.date}|${entry.slot}`;
        expect(seenKeys.has(key)).toBe(false);
        seenKeys.add(key);

        if (entry.date === todayDate) {
          todaySlots.add(entry.slot);
        }
        if (entry.date >= prev.startDate && entry.date <= prev.endDate) {
          hasPrevMonth = true;
        }
        if (entry.date >= mtd.startDate && entry.date <= mtd.endDate) {
          hasCurrentMonth = true;
        }
      }

      expect(todaySlots.size).toBe(READING_SLOTS.length);
      expect(hasPrevMonth).toBe(true);
      expect(hasCurrentMonth).toBe(true);
    }
  });

  it("rejects unsafe connection strings, query overrides, fragments, encoded DB names, and non-local or production targets without opening sockets", () => {
    const rejectedCases: Record<string, string | undefined>[] = [
      {
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://sweety:pass@127.0.0.1:5433/sweety",
      },
      {
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://sweety:pass@127.0.0.1:5433/sweety_test",
      },
      {
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://sweety:pass@db.remote.example.com:5433/sweety",
      },
      {
        NODE_ENV: "development",
        DATABASE_URL:
          "postgresql://sweety:pass@127.0.0.1:5433/sweety?host=db.remote.example.com",
      },
      {
        NODE_ENV: "development",
        DATABASE_URL:
          "postgresql://sweety:pass@127.0.0.1:5433/sweety?host=/var/run/postgresql",
      },
      {
        NODE_ENV: "development",
        DATABASE_URL:
          "postgresql://sweety:pass@127.0.0.1:5433/sweety?host=127.0.0.1,db.remote.example.com",
      },
      {
        NODE_ENV: "development",
        DATABASE_URL:
          "postgresql://sweety:pass@127.0.0.1:5433/sweety?port=5432",
      },
      {
        NODE_ENV: "development",
        DATABASE_URL:
          "postgresql://sweety:pass@127.0.0.1:5433/sweety?options=-c%20search_path%3Dother_schema",
      },
      {
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://sweety:pass@127.0.0.1:5433/sweety#fragment",
      },
      {
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://sweety:pass@127.0.0.1:5433/sweety db",
      },
      {
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://sweety:pass@127.0.0.1:5433/sweety%20db",
      },
      {
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://sweety:pass@127.0.0.1:5433/sweety%2Fother",
      },
    ];

    for (const envCase of rejectedCases) {
      expect(() => resolveSafeSeedDatabaseTarget(envCase)).toThrow();
    }

    expect(() =>
      resolveSafeSeedDatabaseTarget({
        NODE_ENV: "development",
        DATABASE_URL:
          "postgresql://sweety:pass@127.0.0.1:5433/sweety?host=db.remote.example.com",
      })
    ).toThrow(SeedTargetValidationError);

    const safe = resolveSafeSeedDatabaseTarget({
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://sweety:pass@127.0.0.1:5433/sweety",
    });
    expect(safe.databaseName).toBe("sweety");
    expect(safe.host).toBe("127.0.0.1");
    expect(safe.port).toBe(5433);

    // Default local seed still refuses remote/production even if remote flag is set.
    expect(() =>
      resolveSafeSeedDatabaseTarget({
        NODE_ENV: "production",
        SWEETY_ALLOW_REMOTE_DEMO_SEED: "true",
        DATABASE_URL:
          "postgresql://sweety:pass@ep-cool-pine.us-east-2.aws.neon.tech:5432/neondb?sslmode=require",
      })
    ).toThrow(SeedTargetValidationError);
  });

  it("enforces explicit authorization, verified TLS, and strict query-parameter allowlisting for remote deployment targets without opening sockets", () => {
    const neonUrl =
      "postgresql://neondb_owner:secret@ep-cool-pine-123456-pooler.us-east-2.aws.neon.tech:5432/neondb?sslmode=require&channel_binding=require";

    // Fails closed without explicit SWEETY_ALLOW_REMOTE_DEMO_SEED=true
    expect(() =>
      resolveAuthorizedRemoteSeedTarget({
        NODE_ENV: "production",
        DATABASE_URL: neonUrl,
      })
    ).toThrow(SeedTargetValidationError);

    expect(() =>
      resolveAuthorizedRemoteSeedTarget({
        NODE_ENV: "production",
        SWEETY_ALLOW_REMOTE_DEMO_SEED: "false",
        DATABASE_URL: neonUrl,
      })
    ).toThrow(SeedTargetValidationError);

    // Rejects missing TLS, weakened TLS, or unsafe parameter overrides
    const rejectedRemoteUrls = [
      "postgresql://user:pass@roundhouse.proxy.rlwy.net:12345/railway",
      "postgresql://user:pass@ep-test.neon.tech:5432/neondb?sslmode=disable",
      "postgresql://user:pass@ep-test.neon.tech:5432/neondb?sslmode=no-verify",
      "postgresql://user:pass@ep-test.neon.tech:5432/neondb?sslmode=allow",
      "postgresql://user:pass@ep-test.neon.tech:5432/neondb?sslmode=prefer",
      "postgresql://user:pass@ep-test.neon.tech:5432/neondb?sslmode=require&uselibpqcompat=true",
      "postgresql://user:pass@ep-test.neon.tech:5432/neondb?sslmode=require&host=other.example.com",
      "postgresql://user:pass@ep-test.neon.tech:5432/neondb?sslmode=require&port=5433",
      "postgresql://user:pass@ep-test.neon.tech:5432/neondb?sslmode=require&options=-c%20search_path%3Dother_schema",
      "postgresql://user:pass@ep-test.neon.tech:5432/neondb?sslmode=require&channel_binding=disable",
      "postgresql://user:pass@ep-test.neon.tech:5432/neondb?sslmode=require&sslmode=verify-full",
      "postgresql://user:pass@ep-test.neon.tech:5432/neondb?sslmode=require#frag",
      "postgresql://user:pass@ep-test.neon.tech:5432/neon%20db?sslmode=require",
    ];

    for (const url of rejectedRemoteUrls) {
      expect(() =>
        resolveAuthorizedRemoteSeedTarget({
          NODE_ENV: "production",
          SWEETY_ALLOW_REMOTE_DEMO_SEED: "true",
          DATABASE_URL: url,
        })
      ).toThrow(SeedTargetValidationError);
    }

    expect(() =>
      resolveAuthorizedRemoteSeedTarget({
        NODE_ENV: "production",
        SWEETY_ALLOW_REMOTE_DEMO_SEED: "true",
        DATABASE_URL:
          "postgresql://user:pass@ep-test.neon.tech:5432/sweety_test?sslmode=require",
      })
    ).toThrow(/sweety_test/i);

    // Accepts valid Neon & Railway TLS-enabled connection strings when explicitly authorized
    const neonTarget = resolveAuthorizedRemoteSeedTarget({
      NODE_ENV: "production",
      SWEETY_ALLOW_REMOTE_DEMO_SEED: "true",
      DATABASE_URL: neonUrl,
    });
    expect(neonTarget.host).toBe(
      "ep-cool-pine-123456-pooler.us-east-2.aws.neon.tech"
    );
    expect(neonTarget.port).toBe(5432);
    expect(neonTarget.databaseName).toBe("neondb");

    const railwayTarget = resolveAuthorizedRemoteSeedTarget({
      NODE_ENV: "production",
      SWEETY_ALLOW_REMOTE_DEMO_SEED: "true",
      DATABASE_URL:
        "postgresql://postgres:secret@roundhouse.proxy.rlwy.net:12345/railway?sslmode=verify-full",
    });
    expect(railwayTarget.host).toBe("roundhouse.proxy.rlwy.net");
    expect(railwayTarget.port).toBe(12345);
    expect(railwayTarget.databaseName).toBe("railway");
  });

  it("verifies database identity on the seed transaction itself and resists non-public search_path", async () => {
    await expect(
      seedDemoData(testDb.db, { expectedDatabaseName: "sweety" })
    ).rejects.toThrow(/does not match expected "sweety"/);

    const noUsers = await testDb.db.select().from(users);
    expect(noUsers).toHaveLength(0);

    // Even if a session has a non-public search_path, seed transaction forces SET LOCAL search_path = public.
    const conn = await testDb.pool.connect();
    try {
      await conn.query("CREATE SCHEMA IF NOT EXISTS other_schema");
      await conn.query("SET search_path TO other_schema");
    } finally {
      conn.release();
    }

    const seeded = await seedDemoData(testDb.db, {
      expectedDatabaseName: "sweety_test",
    });
    expect(seeded.userCreated).toBe(true);
    expect(seeded.readingsInserted).toBeGreaterThan(10);

    const cleanupConn = await testDb.pool.connect();
    try {
      await cleanupConn.query("RESET search_path");
      await cleanupConn.query("DROP SCHEMA IF EXISTS other_schema CASCADE");
    } finally {
      cleanupConn.release();
    }
  });

  it("rejects unrelated account using demo email without modifying credentials or existing readings", async () => {
    const differentHash = await hashPassword("real-person-secret-pass");
    const realPerson = await insertTestUser(testDb.db, {
      name: "Real Person",
      email: DEMO_USER.email,
      passwordHash: differentHash,
    });
    const existingReading = await insertTestReading(testDb.db, realPerson.id, {
      date: "2026-10-15",
      slot: "Morning (fasting)",
      glucoseValue: 104,
    });

    await expect(
      seedDemoData(testDb.db, {
        now: new Date("2026-10-15T06:00:00.000Z"),
        expectedDatabaseName: "sweety_test",
      })
    ).rejects.toBeInstanceOf(SeedAccountCollisionError);

    const [storedUser] = await testDb.db
      .select()
      .from(users)
      .where(eq(users.id, realPerson.id))
      .limit(1);
    expect(storedUser?.name).toBe("Real Person");
    expect(storedUser?.passwordHash).toBe(differentHash);

    const storedReadings = await testDb.db
      .select()
      .from(readings)
      .where(eq(readings.userId, realPerson.id));
    expect(storedReadings).toHaveLength(1);
    expect(storedReadings[0]?.id).toBe(existingReading.id);
    expect(storedReadings[0]?.glucoseValue).toBe(104);
  });

  it("rejects existing account with matching demo name but different password", async () => {
    const wrongHash = await hashPassword("another-users-password-99");
    const impostor = await insertTestUser(testDb.db, {
      name: DEMO_USER.name,
      email: DEMO_USER.email,
      passwordHash: wrongHash,
    });

    await expect(
      seedDemoData(testDb.db, { expectedDatabaseName: "sweety_test" })
    ).rejects.toBeInstanceOf(SeedAccountCollisionError);

    const storedReadings = await testDb.db
      .select()
      .from(readings)
      .where(eq(readings.userId, impostor.id));
    expect(storedReadings).toHaveLength(0);
  });

  it("resolves concurrent legitimate seeds cleanly and rejects concurrent unrelated collision", async () => {
    const fixedNow = new Date("2026-10-15T06:00:00.000Z");

    // 1. Concurrent legitimate seeds both succeed without duplicate users or readings.
    const [r1, r2] = await Promise.all([
      seedDemoData(testDb.db, {
        now: fixedNow,
        expectedDatabaseName: "sweety_test",
      }),
      seedDemoData(testDb.db, {
        now: fixedNow,
        expectedDatabaseName: "sweety_test",
      }),
    ]);

    expect(r1.userId).toBe(r2.userId);
    expect([r1.userCreated, r2.userCreated].filter(Boolean)).toHaveLength(1);
    expect(r1.readingsInserted + r2.readingsInserted).toBe(r1.readingsTargeted);

    // 2. Concurrent collision where an uncommitted unrelated user inserts DEMO_USER.email before seed's INSERT commits.
    await testDb.reset();
    const otherHash = await hashPassword("concurrent-real-person-pass");

    let markInserted!: () => void;
    const insertedSignal = new Promise<void>((resolve) => {
      markInserted = resolve;
    });

    const concurrentUnrelatedTx = testDb.db.transaction(async (tx) => {
      await tx.insert(users).values({
        name: "Real Person",
        email: DEMO_USER.email,
        passwordHash: otherHash,
      });
      markInserted();
      // Hold transaction briefly so seedDemoData runs SELECT before commit and blocks on INSERT conflict.
      await new Promise((resolve) => setTimeout(resolve, 450));
    });

    await insertedSignal;
    const seedPromise = seedDemoData(testDb.db, {
      now: fixedNow,
      expectedDatabaseName: "sweety_test",
    });

    await concurrentUnrelatedTx;
    await expect(seedPromise).rejects.toBeInstanceOf(SeedAccountCollisionError);

    const [finalUser] = await testDb.db
      .select()
      .from(users)
      .where(eq(users.email, DEMO_USER.email))
      .limit(1);
    expect(finalUser?.name).toBe("Real Person");

    const finalReadings = await testDb.db.select().from(readings);
    expect(finalReadings).toHaveLength(0);
  });

  it("seeds demo account and readings, authenticates via API, populates all three reports, and stays idempotent on repeat runs", async () => {
    const fixedNow = new Date("2026-10-15T06:00:00.000Z");

    const unrelatedUser = await insertTestUser(testDb.db, {
      name: "Unrelated User",
      email: "unrelated@example.com",
    });
    const unrelatedReading = await insertTestReading(testDb.db, unrelatedUser.id, {
      date: "2026-10-15",
      slot: "Morning (fasting)",
      glucoseValue: 108,
    });

    const first = await seedDemoData(testDb.db, {
      now: fixedNow,
      expectedDatabaseName: "sweety_test",
    });
    expect(first.userCreated).toBe(true);
    expect(first.email).toBe(DEMO_USER.email);
    expect(first.todayDate).toBe("2026-10-15");
    expect(first.readingsInserted).toBe(first.readingsTargeted);

    const [storedDemo] = await testDb.db
      .select()
      .from(users)
      .where(eq(users.id, first.userId))
      .limit(1);
    expect(storedDemo).toBeDefined();
    expect(storedDemo!.passwordHash).not.toBe(DEMO_USER.password);
    expect(storedDemo!.passwordHash.startsWith("$2b$12$")).toBe(true);
    expect(
      await verifyPassword(DEMO_USER.password, storedDemo!.passwordHash)
    ).toBe(true);

    const app = createApp({
      corsOrigins: ["http://localhost:5174"],
      logger: createLogger({ level: "silent" }),
      checkDatabase: () => testDb.verifyConnection(),
      db: testDb.db,
      jwtSecret: TEST_JWT_SECRET,
      rateLimit: { enabled: false },
      now: () => fixedNow,
    });

    const agent = request.agent(app);
    const loginRes = await agent
      .post("/api/auth/login")
      .send({ email: DEMO_USER.email, password: DEMO_USER.password });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.user.email).toBe(DEMO_USER.email);

    const readingsRes = await agent.get("/api/readings");
    expect(readingsRes.status).toBe(200);
    expect(readingsRes.body.readings).toHaveLength(first.readingsTargeted);

    const dailyRes = await agent.get("/api/reports/daily?date=2026-10-15");
    expect(dailyRes.status).toBe(200);
    expect(dailyRes.body.report.count).toBe(4);
    expect(dailyRes.body.report.average).not.toBeNull();

    const mtdRes = await agent.get("/api/reports/month-to-date?date=2026-10-15");
    expect(mtdRes.status).toBe(200);
    expect(mtdRes.body.report.count).toBeGreaterThan(4);

    const prevMonthRes = await agent.get(
      "/api/reports/previous-month?date=2026-10-15"
    );
    expect(prevMonthRes.status).toBe(200);
    expect(prevMonthRes.body.report.count).toBeGreaterThan(0);

    // Simulate user editing one seeded reading before re-running seed.
    await testDb.db
      .update(readings)
      .set({ glucoseValue: 175 })
      .where(
        and(
          eq(readings.userId, first.userId),
          eq(readings.date, "2026-10-15"),
          eq(readings.slot, "After lunch")
        )
      );

    const second = await seedDemoData(testDb.db, {
      now: fixedNow,
      expectedDatabaseName: "sweety_test",
    });
    expect(second.userCreated).toBe(false);
    expect(second.userId).toBe(first.userId);
    expect(second.readingsInserted).toBe(0);

    const [editedAfterSeed] = await testDb.db
      .select()
      .from(readings)
      .where(
        and(
          eq(readings.userId, first.userId),
          eq(readings.date, "2026-10-15"),
          eq(readings.slot, "After lunch")
        )
      )
      .limit(1);
    expect(editedAfterSeed?.glucoseValue).toBe(175);

    const unrelatedReadings = await testDb.db
      .select()
      .from(readings)
      .where(eq(readings.userId, unrelatedUser.id));
    expect(unrelatedReadings).toHaveLength(1);
    expect(unrelatedReadings[0]?.id).toBe(unrelatedReading.id);
    expect(unrelatedReadings[0]?.glucoseValue).toBe(108);
  });
});

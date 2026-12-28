import { Writable } from "node:stream";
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
  getMonthToDateRange,
  getPreviousMonthRange,
} from "../src/lib/date.js";
import { createLogger } from "../src/lib/logger.js";
import { AUTH_COOKIE_NAME } from "../src/modules/auth/auth.cookies.js";
import {
  createTestDatabase,
  type TestDatabaseContext,
} from "./helpers/test-db.js";

const ALLOWED_ORIGIN = "http://localhost:5174";
const TEST_JWT_SECRET = "sweety_reports_test_secret_at_least_32_characters";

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

function extractSessionCookie(
  setCookieHeader: string | string[] | undefined
): string {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const entry = list.find((item) => item.startsWith(`${AUTH_COOKIE_NAME}=`));
  expect(entry).toBeDefined();
  return entry!.split(";")[0]!;
}

describe("report calendar date ranges", () => {
  it("computes inclusive month-to-date and previous-month ranges across rollovers and leap years", () => {
    expect(getMonthToDateRange("2026-10-15")).toEqual({
      startDate: "2026-10-01",
      endDate: "2026-10-15",
    });
    expect(getMonthToDateRange("2026-10-01")).toEqual({
      startDate: "2026-10-01",
      endDate: "2026-10-01",
    });

    expect(getPreviousMonthRange("2026-10-15")).toEqual({
      startDate: "2026-09-01",
      endDate: "2026-09-30",
    });
    expect(getPreviousMonthRange("2026-01-15")).toEqual({
      startDate: "2025-12-01",
      endDate: "2025-12-31",
    });
    expect(getPreviousMonthRange("2024-03-15")).toEqual({
      startDate: "2024-02-01",
      endDate: "2024-02-29",
    });
    expect(getPreviousMonthRange("2025-03-15")).toEqual({
      startDate: "2025-02-01",
      endDate: "2025-02-28",
    });
    expect(getPreviousMonthRange("2000-03-01")).toEqual({
      startDate: "2000-02-01",
      endDate: "2000-02-29",
    });
    expect(getPreviousMonthRange("1900-03-01")).toEqual({
      startDate: "1900-02-01",
      endDate: "1900-02-28",
    });
    expect(getPreviousMonthRange("2026-05-31")).toEqual({
      startDate: "2026-04-01",
      endDate: "2026-04-30",
    });
    expect(getPreviousMonthRange("2026-08-31")).toEqual({
      startDate: "2026-07-01",
      endDate: "2026-07-31",
    });
  });
});

describe("M3 reports integration tests", () => {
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

  function buildApp(options: {
    now?: () => Date;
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
      isProduction: false,
      rateLimit: { enabled: false },
      now: options.now,
    });
  }

  async function registerUser(
    app: ReturnType<typeof buildApp>,
    email: string,
    name = "Test Patient"
  ): Promise<{ id: string; cookie: string; token: string }> {
    const res = await request(app)
      .post("/api/auth/register")
      .set("Origin", ALLOWED_ORIGIN)
      .send({
        name,
        email,
        password: "unique diary passphrase",
      });
    expect(res.status).toBe(201);
    const cookie = extractSessionCookie(res.headers["set-cookie"]);
    const token = decodeURIComponent(cookie.slice(`${AUTH_COOKIE_NAME}=`.length));
    return {
      id: res.body.user.id as string,
      cookie,
      token,
    };
  }

  async function createReading(
    app: ReturnType<typeof buildApp>,
    cookie: string,
    payload: { date: string; slot: string; glucoseValue: number }
  ) {
    const res = await request(app)
      .post("/api/readings")
      .set("Origin", ALLOWED_ORIGIN)
      .set("Cookie", cookie)
      .send(payload);
    expect(res.status).toBe(201);
    return res.body.reading as {
      id: string;
      userId: string;
      date: string;
      slot: string;
      glucoseValue: number;
      createdAt: string;
      updatedAt: string;
    };
  }

  describe("authentication and selected-date validation", () => {
    it("rejects unauthenticated and Bearer-only requests across all report endpoints", async () => {
      const app = buildApp();
      const user = await registerUser(app, "reports-auth@example.com");

      const endpoints = [
        "/api/reports/daily?date=2026-10-15",
        "/api/reports/month-to-date?date=2026-10-15",
        "/api/reports/previous-month?date=2026-10-15",
      ];

      for (const path of endpoints) {
        const unauthRes = await request(app).get(path);
        expect(unauthRes.status).toBe(401);
        expect(unauthRes.body.error.code).toBe("UNAUTHORIZED");

        const bearerRes = await request(app)
          .get(path)
          .set("Authorization", `Bearer ${user.token}`);
        expect(bearerRes.status).toBe(401);
        expect(bearerRes.body.error.code).toBe("UNAUTHORIZED");
      }
    });

    it("validates missing, malformed, nonexistent, unknown-param, and future selected dates using IST clock", async () => {
      let currentTime = new Date("2026-10-15T18:29:59.000Z"); // 2026-10-15 23:59:59 IST
      const app = buildApp({ now: () => currentTime });
      const user = await registerUser(app, "reports-val@example.com");

      for (const endpoint of [
        "/api/reports/daily",
        "/api/reports/month-to-date",
        "/api/reports/previous-month",
      ]) {
        const missing = await request(app)
          .get(endpoint)
          .set("Cookie", user.cookie);
        expect(missing.status).toBe(400);
        expect(missing.body.error).toMatchObject({
          code: "VALIDATION_ERROR",
          field: "date",
          message: "Date is required.",
        });

        const blank = await request(app)
          .get(`${endpoint}?date=`)
          .set("Cookie", user.cookie);
        expect(blank.status).toBe(400);
        expect(blank.body.error).toMatchObject({
          code: "VALIDATION_ERROR",
          field: "date",
          message: "Date is required.",
        });
      }

      for (const badDate of [
        "2026-1-5",
        "2026-10-15T00:00:00Z",
        "2026-02-29",
        "2026-04-31",
        "2026-13-01",
      ]) {
        const res = await request(app)
          .get(`/api/reports/daily?date=${encodeURIComponent(badDate)}`)
          .set("Cookie", user.cookie);
        expect(res.status).toBe(400);
        expect(res.body.error).toMatchObject({
          code: "VALIDATION_ERROR",
          field: "date",
        });
      }

      const duplicateParam = await request(app)
        .get("/api/reports/daily?date=2026-10-15&date=2026-10-16")
        .set("Cookie", user.cookie);
      expect(duplicateParam.status).toBe(400);
      expect(duplicateParam.body.error).toMatchObject({
        code: "VALIDATION_ERROR",
        field: "date",
      });

      const extraParam = await request(app)
        .get(`/api/reports/daily?date=2026-10-15&userId=${user.id}`)
        .set("Cookie", user.cookie);
      expect(extraParam.status).toBe(400);
      expect(extraParam.body.error.code).toBe("VALIDATION_ERROR");

      // At 23:59:59 IST on Oct 15, Oct 16 is still in the future.
      for (const endpoint of [
        "/api/reports/daily",
        "/api/reports/month-to-date",
        "/api/reports/previous-month",
      ]) {
        const futureRes = await request(app)
          .get(`${endpoint}?date=2026-10-16`)
          .set("Cookie", user.cookie);
        expect(futureRes.status).toBe(400);
        expect(futureRes.body.error).toMatchObject({
          code: "VALIDATION_ERROR",
          field: "date",
          message: "Date cannot be in the future.",
        });
      }

      // One second later (00:00:00 IST on Oct 16), Oct 16 is valid.
      currentTime = new Date("2026-10-15T18:30:00.000Z");
      const nowTodayRes = await request(app)
        .get("/api/reports/daily?date=2026-10-16")
        .set("Cookie", user.cookie);
      expect(nowTodayRes.status).toBe(200);
      expect(nowTodayRes.body.report.selectedDate).toBe("2026-10-16");
    });
  });

  describe("PRD reference fixture and cross-user isolation", () => {
    it("matches PRD section 10.3 fixture statistics, slot order, future-relative-date exclusion, and user isolation", async () => {
      const app = buildApp({ now: () => new Date("2026-10-16T06:00:00.000Z") });
      const userA = await registerUser(app, "fixture-a@example.com", "User A");
      const userB = await registerUser(app, "fixture-b@example.com", "User B");

      // Seed User A's PRD fixture, inserting Oct 15 out of chronological slot order.
      await createReading(app, userA.cookie, {
        date: "2026-09-01",
        slot: "Morning (fasting)",
        glucoseValue: 100,
      });
      await createReading(app, userA.cookie, {
        date: "2026-09-30",
        slot: "After dinner",
        glucoseValue: 200,
      });
      await createReading(app, userA.cookie, {
        date: "2026-10-01",
        slot: "Morning (fasting)",
        glucoseValue: 80,
      });
      const oct15Dinner = await createReading(app, userA.cookie, {
        date: "2026-10-15",
        slot: "After dinner",
        glucoseValue: 116,
      });
      const oct15Breakfast = await createReading(app, userA.cookie, {
        date: "2026-10-15",
        slot: "After breakfast",
        glucoseValue: 128,
      });
      const oct15Morning = await createReading(app, userA.cookie, {
        date: "2026-10-15",
        slot: "Morning (fasting)",
        glucoseValue: 95,
      });
      const oct15Lunch = await createReading(app, userA.cookie, {
        date: "2026-10-15",
        slot: "After lunch",
        glucoseValue: 142,
      });
      // Subsequent date relative to selectedDate=2026-10-15 must be excluded from all three reports.
      await createReading(app, userA.cookie, {
        date: "2026-10-16",
        slot: "Morning (fasting)",
        glucoseValue: 300,
      });

      // Seed User B readings across the same periods to verify strict ownership isolation.
      await createReading(app, userB.cookie, {
        date: "2026-09-15",
        slot: "After lunch",
        glucoseValue: 500,
      });
      await createReading(app, userB.cookie, {
        date: "2026-10-05",
        slot: "After breakfast",
        glucoseValue: 450,
      });
      await createReading(app, userB.cookie, {
        date: "2026-10-15",
        slot: "Morning (fasting)",
        glucoseValue: 400,
      });

      const dailyRes = await request(app)
        .get("/api/reports/daily?date=2026-10-15")
        .set("Cookie", userA.cookie);
      expect(dailyRes.status).toBe(200);
      expect(dailyRes.headers["cache-control"]).toBe("no-store");
      expect(dailyRes.body.report).toEqual({
        type: "daily",
        selectedDate: "2026-10-15",
        startDate: "2026-10-15",
        endDate: "2026-10-15",
        unit: "mg/dL",
        highest: 142,
        lowest: 95,
        average: 120.3,
        count: 4,
        readings: [oct15Morning, oct15Breakfast, oct15Lunch, oct15Dinner],
      });

      const mtdRes = await request(app)
        .get("/api/reports/month-to-date?date=2026-10-15")
        .set("Cookie", userA.cookie);
      expect(mtdRes.status).toBe(200);
      expect(mtdRes.headers["cache-control"]).toBe("no-store");
      expect(mtdRes.body.report).toEqual({
        type: "month-to-date",
        selectedDate: "2026-10-15",
        startDate: "2026-10-01",
        endDate: "2026-10-15",
        unit: "mg/dL",
        highest: 142,
        lowest: 80,
        average: 112.2,
        count: 5,
      });

      const prevMonthRes = await request(app)
        .get("/api/reports/previous-month?date=2026-10-15")
        .set("Cookie", userA.cookie);
      expect(prevMonthRes.status).toBe(200);
      expect(prevMonthRes.headers["cache-control"]).toBe("no-store");
      expect(prevMonthRes.body.report).toEqual({
        type: "previous-month",
        selectedDate: "2026-10-15",
        startDate: "2026-09-01",
        endDate: "2026-09-30",
        unit: "mg/dL",
        highest: 200,
        lowest: 100,
        average: 150,
        count: 2,
      });

      // User B sees only User B's readings.
      const userBDaily = await request(app)
        .get("/api/reports/daily?date=2026-10-15")
        .set("Cookie", userB.cookie);
      expect(userBDaily.status).toBe(200);
      expect(userBDaily.body.report).toMatchObject({
        highest: 400,
        lowest: 400,
        average: 400,
        count: 1,
      });
      expect(userBDaily.body.report.readings).toHaveLength(1);
    });
  });

  describe("empty periods, partial days, weighting, rounding, and calendar edges", () => {
    it("returns null statistics and zero count for empty periods and ignores missing slots on partial days", async () => {
      const app = buildApp({ now: () => new Date("2026-10-15T06:00:00.000Z") });
      const user = await registerUser(app, "empty-partial@example.com");

      // Empty reports when user has no readings.
      const emptyDaily = await request(app)
        .get("/api/reports/daily?date=2026-10-15")
        .set("Cookie", user.cookie);
      expect(emptyDaily.status).toBe(200);
      expect(emptyDaily.body.report).toEqual({
        type: "daily",
        selectedDate: "2026-10-15",
        startDate: "2026-10-15",
        endDate: "2026-10-15",
        unit: "mg/dL",
        highest: null,
        lowest: null,
        average: null,
        count: 0,
        readings: [],
      });

      const emptyMtd = await request(app)
        .get("/api/reports/month-to-date?date=2026-10-15")
        .set("Cookie", user.cookie);
      expect(emptyMtd.status).toBe(200);
      expect(emptyMtd.body.report).toEqual({
        type: "month-to-date",
        selectedDate: "2026-10-15",
        startDate: "2026-10-01",
        endDate: "2026-10-15",
        unit: "mg/dL",
        highest: null,
        lowest: null,
        average: null,
        count: 0,
      });

      const emptyPrev = await request(app)
        .get("/api/reports/previous-month?date=2026-10-15")
        .set("Cookie", user.cookie);
      expect(emptyPrev.status).toBe(200);
      expect(emptyPrev.body.report).toEqual({
        type: "previous-month",
        selectedDate: "2026-10-15",
        startDate: "2026-09-01",
        endDate: "2026-09-30",
        unit: "mg/dL",
        highest: null,
        lowest: null,
        average: null,
        count: 0,
      });

      // Partially populated day: 2 slots occupied, missing slots do not dilute average or count.
      await createReading(app, user.cookie, {
        date: "2026-10-15",
        slot: "After dinner",
        glucoseValue: 101,
      });
      await createReading(app, user.cookie, {
        date: "2026-10-15",
        slot: "After breakfast",
        glucoseValue: 100,
      });

      const partialDaily = await request(app)
        .get("/api/reports/daily?date=2026-10-15")
        .set("Cookie", user.cookie);
      expect(partialDaily.status).toBe(200);
      expect(partialDaily.body.report).toMatchObject({
        highest: 101,
        lowest: 100,
        average: 100.5,
        count: 2,
      });
      expect(
        partialDaily.body.report.readings.map((r: { slot: string }) => r.slot)
      ).toEqual(["After breakfast", "After dinner"]);
    });

    it("computes reading-weighted averages (not average of daily averages) and single-reading reports", async () => {
      const app = buildApp({ now: () => new Date("2026-10-15T06:00:00.000Z") });
      const user = await registerUser(app, "weighted@example.com");

      // Day 1: 1 reading of 100 (daily avg = 100).
      await createReading(app, user.cookie, {
        date: "2026-10-02",
        slot: "Morning (fasting)",
        glucoseValue: 100,
      });
      // Day 2: 4 readings of 200 (daily avg = 200).
      for (const slot of [
        "Morning (fasting)",
        "After breakfast",
        "After lunch",
        "After dinner",
      ]) {
        await createReading(app, user.cookie, {
          date: "2026-10-05",
          slot,
          glucoseValue: 200,
        });
      }

      // Single-reading daily report.
      const singleDaily = await request(app)
        .get("/api/reports/daily?date=2026-10-02")
        .set("Cookie", user.cookie);
      expect(singleDaily.status).toBe(200);
      expect(singleDaily.body.report).toMatchObject({
        highest: 100,
        lowest: 100,
        average: 100,
        count: 1,
      });

      // Arithmetic mean across all 5 readings is (100 + 800) / 5 = 180.0 (not (100 + 200)/2 = 150.0).
      const mtd = await request(app)
        .get("/api/reports/month-to-date?date=2026-10-10")
        .set("Cookie", user.cookie);
      expect(mtd.status).toBe(200);
      expect(mtd.body.report).toMatchObject({
        highest: 200,
        lowest: 100,
        average: 180,
        count: 5,
      });
    });

    it("handles January-to-December year rollover and leap-year vs non-leap-year February boundaries", async () => {
      const app = buildApp({ now: () => new Date("2026-10-15T06:00:00.000Z") });
      const user = await registerUser(app, "calendar@example.com");

      // Year rollover fixtures around Dec 2025.
      await createReading(app, user.cookie, {
        date: "2025-11-30",
        slot: "Morning (fasting)",
        glucoseValue: 400,
      });
      await createReading(app, user.cookie, {
        date: "2025-12-01",
        slot: "Morning (fasting)",
        glucoseValue: 110,
      });
      await createReading(app, user.cookie, {
        date: "2025-12-31",
        slot: "After dinner",
        glucoseValue: 151,
      });
      await createReading(app, user.cookie, {
        date: "2026-01-01",
        slot: "Morning (fasting)",
        glucoseValue: 500,
      });

      const janPrevMonth = await request(app)
        .get("/api/reports/previous-month?date=2026-01-15")
        .set("Cookie", user.cookie);
      expect(janPrevMonth.status).toBe(200);
      expect(janPrevMonth.body.report).toEqual({
        type: "previous-month",
        selectedDate: "2026-01-15",
        startDate: "2025-12-01",
        endDate: "2025-12-31",
        unit: "mg/dL",
        highest: 151,
        lowest: 110,
        average: 130.5,
        count: 2,
      });

      // Leap-year February 2024 fixtures.
      await createReading(app, user.cookie, {
        date: "2024-01-31",
        slot: "Morning (fasting)",
        glucoseValue: 400,
      });
      await createReading(app, user.cookie, {
        date: "2024-02-01",
        slot: "Morning (fasting)",
        glucoseValue: 90,
      });
      await createReading(app, user.cookie, {
        date: "2024-02-29",
        slot: "After lunch",
        glucoseValue: 120,
      });
      await createReading(app, user.cookie, {
        date: "2024-03-01",
        slot: "Morning (fasting)",
        glucoseValue: 350,
      });

      const leapPrevMonth = await request(app)
        .get("/api/reports/previous-month?date=2024-03-10")
        .set("Cookie", user.cookie);
      expect(leapPrevMonth.status).toBe(200);
      expect(leapPrevMonth.body.report).toEqual({
        type: "previous-month",
        selectedDate: "2024-03-10",
        startDate: "2024-02-01",
        endDate: "2024-02-29",
        unit: "mg/dL",
        highest: 120,
        lowest: 90,
        average: 105,
        count: 2,
      });

      // Non-leap February 2025 fixtures.
      await createReading(app, user.cookie, {
        date: "2025-02-28",
        slot: "Morning (fasting)",
        glucoseValue: 133,
      });
      await createReading(app, user.cookie, {
        date: "2025-03-01",
        slot: "Morning (fasting)",
        glucoseValue: 250,
      });

      const nonLeapPrevMonth = await request(app)
        .get("/api/reports/previous-month?date=2025-03-10")
        .set("Cookie", user.cookie);
      expect(nonLeapPrevMonth.status).toBe(200);
      expect(nonLeapPrevMonth.body.report).toEqual({
        type: "previous-month",
        selectedDate: "2025-03-10",
        startDate: "2025-02-01",
        endDate: "2025-02-28",
        unit: "mg/dL",
        highest: 133,
        lowest: 133,
        average: 133,
        count: 1,
      });
    });
  });

  describe("recalculation after CRUD mutations", () => {
    it("reflects creates, value edits, date/slot moves, and deletes without stale results", async () => {
      const app = buildApp({ now: () => new Date("2026-10-15T06:00:00.000Z") });
      const user = await registerUser(app, "recalc@example.com");

      const first = await createReading(app, user.cookie, {
        date: "2026-10-10",
        slot: "Morning (fasting)",
        glucoseValue: 100,
      });
      const second = await createReading(app, user.cookie, {
        date: "2026-10-15",
        slot: "After lunch",
        glucoseValue: 160,
      });

      let daily = await request(app)
        .get("/api/reports/daily?date=2026-10-15")
        .set("Cookie", user.cookie);
      let mtd = await request(app)
        .get("/api/reports/month-to-date?date=2026-10-15")
        .set("Cookie", user.cookie);
      expect(daily.body.report).toMatchObject({
        highest: 160,
        lowest: 160,
        average: 160,
        count: 1,
      });
      expect(mtd.body.report).toMatchObject({
        highest: 160,
        lowest: 100,
        average: 130,
        count: 2,
      });

      // Edit value.
      const patchValue = await request(app)
        .patch(`/api/readings/${second.id}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({ glucoseValue: 121 });
      expect(patchValue.status).toBe(200);

      daily = await request(app)
        .get("/api/reports/daily?date=2026-10-15")
        .set("Cookie", user.cookie);
      mtd = await request(app)
        .get("/api/reports/month-to-date?date=2026-10-15")
        .set("Cookie", user.cookie);
      expect(daily.body.report).toMatchObject({
        highest: 121,
        lowest: 121,
        average: 121,
        count: 1,
      });
      expect(mtd.body.report).toMatchObject({
        highest: 121,
        lowest: 100,
        average: 110.5,
        count: 2,
      });

      // Move reading from Oct 15 to Sep 20 (shifts from daily/MTD into previous-month).
      const moveRes = await request(app)
        .patch(`/api/readings/${second.id}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({ date: "2026-09-20", slot: "After dinner" });
      expect(moveRes.status).toBe(200);

      daily = await request(app)
        .get("/api/reports/daily?date=2026-10-15")
        .set("Cookie", user.cookie);
      mtd = await request(app)
        .get("/api/reports/month-to-date?date=2026-10-15")
        .set("Cookie", user.cookie);
      const prev = await request(app)
        .get("/api/reports/previous-month?date=2026-10-15")
        .set("Cookie", user.cookie);

      expect(daily.body.report).toMatchObject({
        highest: null,
        lowest: null,
        average: null,
        count: 0,
        readings: [],
      });
      expect(mtd.body.report).toMatchObject({
        highest: 100,
        lowest: 100,
        average: 100,
        count: 1,
      });
      expect(prev.body.report).toMatchObject({
        highest: 121,
        lowest: 121,
        average: 121,
        count: 1,
      });

      // Delete remaining reading.
      const deleteFirst = await request(app)
        .delete(`/api/readings/${first.id}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie);
      expect(deleteFirst.status).toBe(204);

      mtd = await request(app)
        .get("/api/reports/month-to-date?date=2026-10-15")
        .set("Cookie", user.cookie);
      expect(mtd.body.report).toMatchObject({
        highest: null,
        lowest: null,
        average: null,
        count: 0,
      });
    });
  });

  describe("logging privacy across reporting flows", () => {
    it("excludes glucose values, query strings, and session cookies from application logs", async () => {
      const { stream, readLogs } = createMemoryLogStream();
      const app = buildApp({
        logLevel: "info",
        stream,
        now: () => new Date("2026-10-15T06:00:00.000Z"),
      });
      const user = await registerUser(app, "reports-privacy@example.com");

      await createReading(app, user.cookie, {
        date: "2026-09-12",
        slot: "Morning (fasting)",
        glucoseValue: 537,
      });
      await createReading(app, user.cookie, {
        date: "2026-10-15",
        slot: "After lunch",
        glucoseValue: 489,
      });

      for (const path of [
        "/api/reports/daily?date=2026-10-15",
        "/api/reports/month-to-date?date=2026-10-15",
        "/api/reports/previous-month?date=2026-10-15",
      ]) {
        const res = await request(app).get(path).set("Cookie", user.cookie);
        expect(res.status).toBe(200);
      }

      const rawLogs = readLogs();
      expect(rawLogs.length).toBeGreaterThan(0);

      const sanitizedRecords = rawLogs
        .split(/\r?\n/)
        .filter((line) => line.trim().length > 0)
        .map((line) => {
          const record = JSON.parse(line) as Record<string, unknown>;
          delete record.time;
          delete record.responseTime;
          delete record.reqId;
          if (record.req && typeof record.req === "object") {
            const reqObj = { ...(record.req as Record<string, unknown>) };
            delete reqObj.id;
            record.req = reqObj;
          }
          return record;
        });

      const logs = JSON.stringify(sanitizedRecords);
      expect(logs).not.toContain("537");
      expect(logs).not.toContain("489");
      expect(logs).not.toContain("glucoseValue");
      expect(logs).not.toContain("2026-10-15");
      expect(logs).not.toContain(user.token);
      expect(logs).not.toContain(AUTH_COOKIE_NAME);
    });
  });
});

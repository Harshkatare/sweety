import { randomUUID } from "node:crypto";
import { Writable } from "node:stream";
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
import { READING_SLOTS, readings } from "../src/db/index.js";
import { createLogger } from "../src/lib/logger.js";
import { AUTH_COOKIE_NAME } from "../src/modules/auth/auth.cookies.js";
import {
  getTodayIST,
  isValidCalendarDate,
} from "../src/modules/readings/readings.schema.js";
import {
  createTestDatabase,
  type TestDatabaseContext,
} from "./helpers/test-db.js";

const ALLOWED_ORIGIN = "http://localhost:5174";
const TEST_JWT_SECRET = "sweety_readings_test_secret_at_least_32_characters";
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

describe("readings date helpers", () => {
  it("formats Asia/Kolkata calendar date across the UTC/IST midnight boundary", () => {
    expect(getTodayIST(new Date("2026-10-15T18:29:59.000Z"))).toBe("2026-10-15");
    expect(getTodayIST(new Date("2026-10-15T18:30:00.000Z"))).toBe("2026-10-16");
  });

  it("validates leap years and rejects nonexistent calendar dates", () => {
    expect(isValidCalendarDate("2024-02-29")).toBe(true);
    expect(isValidCalendarDate("2000-02-29")).toBe(true);
    expect(isValidCalendarDate("2026-02-29")).toBe(false);
    expect(isValidCalendarDate("1900-02-29")).toBe(false);
    expect(isValidCalendarDate("2026-04-31")).toBe(false);
    expect(isValidCalendarDate("2026-13-01")).toBe(false);
    expect(isValidCalendarDate("2026-00-10")).toBe(false);
    expect(isValidCalendarDate("2026-01-00")).toBe(false);
    expect(isValidCalendarDate("2026-1-5")).toBe(false);
    expect(isValidCalendarDate("2026-10-15T00:00:00Z")).toBe(false);
  });
});

describe("M2 readings CRUD integration tests", () => {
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

  describe("authentication and origin protection", () => {
    it("rejects unauthenticated and Bearer-only requests across all reading endpoints", async () => {
      const app = buildApp();
      const user = await registerUser(app, "auth-check@example.com");
      const readingId = randomUUID();

      const requests = [
        request(app).post("/api/readings").send({
          date: "2026-10-15",
          slot: "Morning (fasting)",
          glucoseValue: 100,
        }),
        request(app).get("/api/readings"),
        request(app).get(`/api/readings/${readingId}`),
        request(app).patch(`/api/readings/${readingId}`).send({
          glucoseValue: 110,
        }),
        request(app).delete(`/api/readings/${readingId}`),
      ];

      for (const req of requests) {
        const res = await req;
        expect(res.status).toBe(401);
        expect(res.body.error.code).toBe("UNAUTHORIZED");
      }

      const bearerRes = await request(app)
        .get("/api/readings")
        .set("Authorization", `Bearer ${user.token}`);
      expect(bearerRes.status).toBe(401);
      expect(bearerRes.body.error.code).toBe("UNAUTHORIZED");
    });

    it("rejects cross-origin state-changing reading requests", async () => {
      const app = buildApp();
      const user = await registerUser(app, "origin@example.com");
      const id = randomUUID();

      const badPost = await request(app)
        .post("/api/readings")
        .set("Cookie", user.cookie)
        .set("Origin", "https://evil.example")
        .send({
          date: "2026-10-15",
          slot: "Morning (fasting)",
          glucoseValue: 100,
        });
      expect(badPost.status).toBe(403);
      expect(badPost.body.error.code).toBe("FORBIDDEN_ORIGIN");

      const badPatch = await request(app)
        .patch(`/api/readings/${id}`)
        .set("Cookie", user.cookie)
        .set("Origin", "https://evil.example")
        .send({ glucoseValue: 110 });
      expect(badPatch.status).toBe(403);
      expect(badPatch.body.error.code).toBe("FORBIDDEN_ORIGIN");

      const badDelete = await request(app)
        .delete(`/api/readings/${id}`)
        .set("Cookie", user.cookie)
        .set("Origin", "https://evil.example");
      expect(badDelete.status).toBe(403);
      expect(badDelete.body.error.code).toBe("FORBIDDEN_ORIGIN");
    });
  });

  describe("CRUD lifecycle, ordering, and repeated deletion", () => {
    it("completes create, list, get, update, delete, and allows reusing the deleted slot", async () => {
      const currentTime = new Date("2026-10-15T06:00:00.000Z");
      const app = buildApp({ now: () => currentTime });
      const user = await registerUser(app, "lifecycle@example.com");

      const createRes = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-15",
          slot: "Morning (fasting)",
          glucoseValue: 95,
        });

      expect(createRes.status).toBe(201);
      expect(createRes.headers["cache-control"]).toBe("no-store");
      const created = createRes.body.reading;
      expect(created).toEqual({
        id: expect.stringMatching(UUID_PATTERN),
        userId: user.id,
        date: "2026-10-15",
        slot: "Morning (fasting)",
        glucoseValue: 95,
        createdAt: expect.any(String),
        updatedAt: expect.any(String),
      });

      const listRes = await request(app)
        .get("/api/readings")
        .set("Cookie", user.cookie);
      expect(listRes.status).toBe(200);
      expect(listRes.headers["cache-control"]).toBe("no-store");
      expect(listRes.body.readings).toEqual([created]);

      const getRes = await request(app)
        .get(`/api/readings/${created.id}`)
        .set("Cookie", user.cookie);
      expect(getRes.status).toBe(200);
      expect(getRes.headers["cache-control"]).toBe("no-store");
      expect(getRes.body.reading).toEqual(created);

      // Ensure a measurable tick on PostgreSQL's transaction clock before updating.
      await new Promise((resolve) => setTimeout(resolve, 20));
      const patchRes = await request(app)
        .patch(`/api/readings/${created.id}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({ glucoseValue: 108 });

      expect(patchRes.status).toBe(200);
      expect(patchRes.headers["cache-control"]).toBe("no-store");
      expect(patchRes.body.reading).toMatchObject({
        id: created.id,
        userId: user.id,
        date: "2026-10-15",
        slot: "Morning (fasting)",
        glucoseValue: 108,
        createdAt: created.createdAt,
      });
      expect(new Date(patchRes.body.reading.updatedAt).getTime()).toBeGreaterThan(
        new Date(created.updatedAt).getTime()
      );

      const deleteRes = await request(app)
        .delete(`/api/readings/${created.id}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie);
      expect(deleteRes.status).toBe(204);
      expect(deleteRes.headers["cache-control"]).toBe("no-store");
      expect(deleteRes.text).toBe("");

      const repeatDeleteRes = await request(app)
        .delete(`/api/readings/${created.id}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie);
      expect(repeatDeleteRes.status).toBe(404);
      expect(repeatDeleteRes.body.error.code).toBe("READING_NOT_FOUND");

      const afterDeleteGet = await request(app)
        .get(`/api/readings/${created.id}`)
        .set("Cookie", user.cookie);
      expect(afterDeleteGet.status).toBe(404);
      expect(afterDeleteGet.body.error.code).toBe("READING_NOT_FOUND");

      const recreateRes = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-15",
          slot: "Morning (fasting)",
          glucoseValue: 102,
        });
      expect(recreateRes.status).toBe(201);
      expect(recreateRes.body.reading.id).not.toBe(created.id);
    });

    it("orders history by date descending and slots in chronological order", async () => {
      const app = buildApp({ now: () => new Date("2026-10-20T06:00:00.000Z") });
      const user = await registerUser(app, "ordering@example.com");

      const toInsert = [
        { date: "2026-10-14", slot: "After dinner", glucoseValue: 140 },
        { date: "2026-10-15", slot: "After lunch", glucoseValue: 130 },
        { date: "2026-10-14", slot: "Morning (fasting)", glucoseValue: 90 },
        { date: "2026-10-15", slot: "After dinner", glucoseValue: 150 },
        { date: "2026-10-15", slot: "Morning (fasting)", glucoseValue: 95 },
        { date: "2026-10-15", slot: "After breakfast", glucoseValue: 120 },
        { date: "2026-09-30", slot: "After lunch", glucoseValue: 115 },
      ] as const;

      for (const entry of toInsert) {
        const res = await request(app)
          .post("/api/readings")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Cookie", user.cookie)
          .send(entry);
        expect(res.status).toBe(201);
      }

      const listRes = await request(app)
        .get("/api/readings")
        .set("Cookie", user.cookie);
      expect(listRes.status).toBe(200);
      expect(
        listRes.body.readings.map((r: { date: string; slot: string }) => [
          r.date,
          r.slot,
        ])
      ).toEqual([
        ["2026-10-15", "Morning (fasting)"],
        ["2026-10-15", "After breakfast"],
        ["2026-10-15", "After lunch"],
        ["2026-10-15", "After dinner"],
        ["2026-10-14", "Morning (fasting)"],
        ["2026-10-14", "After dinner"],
        ["2026-09-30", "After lunch"],
      ]);
    });

    it("rejects malformed UUIDs with 400 and missing valid UUIDs with 404", async () => {
      const app = buildApp();
      const user = await registerUser(app, "ids@example.com");

      for (const method of ["get", "patch", "delete"] as const) {
        const req = request(app)[method]("/api/readings/not-a-uuid").set(
          "Cookie",
          user.cookie
        );
        if (method !== "get") {
          req.set("Origin", ALLOWED_ORIGIN);
        }
        if (method === "patch") {
          req.send({ glucoseValue: 110 });
        }
        const res = await req;
        expect(res.status).toBe(400);
        expect(res.body.error).toMatchObject({
          code: "VALIDATION_ERROR",
          field: "id",
        });
      }

      const missingId = randomUUID();
      const getMissing = await request(app)
        .get(`/api/readings/${missingId}`)
        .set("Cookie", user.cookie);
      expect(getMissing.status).toBe(404);
      expect(getMissing.body.error.code).toBe("READING_NOT_FOUND");
    });

    it("maps malformed percent-encoded reading paths to controlled 400 responses without echoing raw input", async () => {
      const app = buildApp();
      const user = await registerUser(app, "malformed-url@example.com");

      for (const badSegment of ["%E0%A4%A", "%ZZ", "%"]) {
        for (const method of ["get", "patch", "delete"] as const) {
          const req = request(app)[method](`/api/readings/${badSegment}`).set(
            "Cookie",
            user.cookie
          );
          if (method !== "get") {
            req.set("Origin", ALLOWED_ORIGIN);
          }
          if (method === "patch") {
            req.send({ glucoseValue: 110 });
          }

          const res = await req;
          expect(res.status).toBe(400);
          expect(res.headers["cache-control"]).toBe("no-store");
          expect(res.body).toEqual({
            error: {
              code: "INVALID_URL",
              message: "Request URL contains malformed percent-encoding.",
              requestId: res.headers["x-request-id"],
            },
          });
          expect(res.text).not.toContain(badSegment);
        }
      }
    });
  });

  describe("ownership isolation", () => {
    it("isolates list, get, update, and delete across users and allows identical date/slot entries", async () => {
      const app = buildApp({ now: () => new Date("2026-10-15T06:00:00.000Z") });
      const userA = await registerUser(app, "owner-a@example.com", "User A");
      const userB = await registerUser(app, "owner-b@example.com", "User B");

      const aCreated = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", userA.cookie)
        .send({
          date: "2026-10-15",
          slot: "After lunch",
          glucoseValue: 142,
        });
      expect(aCreated.status).toBe(201);
      const readingAId = aCreated.body.reading.id as string;

      // User B can record the exact same date and slot independently.
      const bCreated = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", userB.cookie)
        .send({
          date: "2026-10-15",
          slot: "After lunch",
          glucoseValue: 118,
        });
      expect(bCreated.status).toBe(201);

      // Listing is strictly scoped.
      const bList = await request(app)
        .get("/api/readings")
        .set("Cookie", userB.cookie);
      expect(bList.status).toBe(200);
      expect(bList.body.readings).toHaveLength(1);
      expect(bList.body.readings[0].id).toBe(bCreated.body.reading.id);

      // Cross-user get, update, delete all return 404.
      const bGetA = await request(app)
        .get(`/api/readings/${readingAId}`)
        .set("Cookie", userB.cookie);
      expect(bGetA.status).toBe(404);
      expect(bGetA.body.error.code).toBe("READING_NOT_FOUND");

      const bPatchA = await request(app)
        .patch(`/api/readings/${readingAId}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", userB.cookie)
        .send({ glucoseValue: 200 });
      expect(bPatchA.status).toBe(404);
      expect(bPatchA.body.error.code).toBe("READING_NOT_FOUND");

      const bDeleteA = await request(app)
        .delete(`/api/readings/${readingAId}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", userB.cookie);
      expect(bDeleteA.status).toBe(404);
      expect(bDeleteA.body.error.code).toBe("READING_NOT_FOUND");

      // User A's reading remains intact.
      const aGet = await request(app)
        .get(`/api/readings/${readingAId}`)
        .set("Cookie", userA.cookie);
      expect(aGet.status).toBe(200);
      expect(aGet.body.reading.glucoseValue).toBe(142);
    });

    it("rejects client-supplied ownership and immutable fields on create and update", async () => {
      const app = buildApp({ now: () => new Date("2026-10-15T06:00:00.000Z") });
      const userA = await registerUser(app, "strict-a@example.com");
      const userB = await registerUser(app, "strict-b@example.com");

      for (const extraField of [
        { userId: userB.id },
        { id: randomUUID() },
        { createdAt: "2020-01-01T00:00:00.000Z" },
        { updatedAt: "2020-01-01T00:00:00.000Z" },
      ]) {
        const res = await request(app)
          .post("/api/readings")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Cookie", userA.cookie)
          .send({
            date: "2026-10-15",
            slot: "Morning (fasting)",
            glucoseValue: 100,
            ...extraField,
          });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("VALIDATION_ERROR");
      }

      const created = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", userA.cookie)
        .send({
          date: "2026-10-15",
          slot: "Morning (fasting)",
          glucoseValue: 100,
        });
      expect(created.status).toBe(201);
      const readingId = created.body.reading.id as string;

      for (const extraField of [
        { userId: userB.id },
        { id: randomUUID() },
        { createdAt: "2020-01-01T00:00:00.000Z" },
        { updatedAt: "2020-01-01T00:00:00.000Z" },
      ]) {
        const res = await request(app)
          .patch(`/api/readings/${readingId}`)
          .set("Origin", ALLOWED_ORIGIN)
          .set("Cookie", userA.cookie)
          .send({ glucoseValue: 110, ...extraField });
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe("VALIDATION_ERROR");
      }

      const persisted = await request(app)
        .get(`/api/readings/${readingId}`)
        .set("Cookie", userA.cookie);
      expect(persisted.body.reading).toEqual(created.body.reading);
    });
  });

  describe("validation rules and IST date boundary", () => {
    it("accepts glucose bounds 40 and 600 and leap day 2024-02-29", async () => {
      const app = buildApp({ now: () => new Date("2026-10-15T06:00:00.000Z") });
      const user = await registerUser(app, "bounds@example.com");

      const lowRes = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2024-02-29",
          slot: "Morning (fasting)",
          glucoseValue: 40,
        });
      expect(lowRes.status).toBe(201);
      expect(lowRes.body.reading.glucoseValue).toBe(40);
      expect(lowRes.body.reading.date).toBe("2024-02-29");

      const highRes = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2024-02-29",
          slot: "After dinner",
          glucoseValue: 600,
        });
      expect(highRes.status).toBe(201);
      expect(highRes.body.reading.glucoseValue).toBe(600);
    });

    it("enforces required fields, invalid dates, slots, integer glucose values, and range messages", async () => {
      const app = buildApp({ now: () => new Date("2026-10-15T18:29:59.000Z") });
      const user = await registerUser(app, "validation@example.com");

      const cases: Array<{
        label: string;
        body: Record<string, unknown>;
        expectedField: string;
        expectedMessage: string;
      }> = [
        {
          label: "missing glucoseValue",
          body: { date: "2026-10-15", slot: "Morning (fasting)" },
          expectedField: "glucoseValue",
          expectedMessage: "Please enter a glucose value.",
        },
        {
          label: "null glucoseValue",
          body: {
            date: "2026-10-15",
            slot: "Morning (fasting)",
            glucoseValue: null,
          },
          expectedField: "glucoseValue",
          expectedMessage: "Please enter a glucose value.",
        },
        {
          label: "blank glucoseValue",
          body: {
            date: "2026-10-15",
            slot: "Morning (fasting)",
            glucoseValue: "   ",
          },
          expectedField: "glucoseValue",
          expectedMessage: "Please enter a glucose value.",
        },
        {
          label: "below min (39)",
          body: {
            date: "2026-10-15",
            slot: "Morning (fasting)",
            glucoseValue: 39,
          },
          expectedField: "glucoseValue",
          expectedMessage: "Value must be between 40 and 600 mg/dl.",
        },
        {
          label: "above max (601)",
          body: {
            date: "2026-10-15",
            slot: "Morning (fasting)",
            glucoseValue: 601,
          },
          expectedField: "glucoseValue",
          expectedMessage: "Value must be between 40 and 600 mg/dl.",
        },
        {
          label: "decimal value",
          body: {
            date: "2026-10-15",
            slot: "Morning (fasting)",
            glucoseValue: 112.5,
          },
          expectedField: "glucoseValue",
          expectedMessage: "Value must be a whole number between 40 and 600 mg/dl.",
        },
        {
          label: "numeric string",
          body: {
            date: "2026-10-15",
            slot: "Morning (fasting)",
            glucoseValue: "120",
          },
          expectedField: "glucoseValue",
          expectedMessage: "Value must be a whole number between 40 and 600 mg/dl.",
        },
        {
          label: "missing date",
          body: { slot: "Morning (fasting)", glucoseValue: 100 },
          expectedField: "date",
          expectedMessage: "Date is required.",
        },
        {
          label: "non-leap Feb 29",
          body: {
            date: "2026-02-29",
            slot: "Morning (fasting)",
            glucoseValue: 100,
          },
          expectedField: "date",
          expectedMessage: "Please enter a valid calendar date in YYYY-MM-DD format.",
        },
        {
          label: "April 31",
          body: {
            date: "2026-04-31",
            slot: "Morning (fasting)",
            glucoseValue: 100,
          },
          expectedField: "date",
          expectedMessage: "Please enter a valid calendar date in YYYY-MM-DD format.",
        },
        {
          label: "timestamp instead of date",
          body: {
            date: "2026-10-15T10:00:00Z",
            slot: "Morning (fasting)",
            glucoseValue: 100,
          },
          expectedField: "date",
          expectedMessage: "Please enter a valid calendar date in YYYY-MM-DD format.",
        },
        {
          label: "future date in IST (18:29:59Z is still Oct 15 IST)",
          body: {
            date: "2026-10-16",
            slot: "Morning (fasting)",
            glucoseValue: 100,
          },
          expectedField: "date",
          expectedMessage: "Date cannot be in the future.",
        },
        {
          label: "missing slot",
          body: { date: "2026-10-15", glucoseValue: 100 },
          expectedField: "slot",
          expectedMessage: "Please select a reading slot.",
        },
        {
          label: "invalid slot",
          body: {
            date: "2026-10-15",
            slot: "Before bed",
            glucoseValue: 100,
          },
          expectedField: "slot",
          expectedMessage: "Please select a valid reading slot.",
        },
      ];

      for (const testCase of cases) {
        const res = await request(app)
          .post("/api/readings")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Cookie", user.cookie)
          .send(testCase.body);

        expect(res.status, testCase.label).toBe(400);
        expect(res.body.error, testCase.label).toMatchObject({
          code: "VALIDATION_ERROR",
          field: testCase.expectedField,
          message: testCase.expectedMessage,
        });
      }

      // 18:30:00Z rolls over to 2026-10-16 00:00 IST, so 2026-10-16 becomes valid.
      const rolledApp = buildApp({ now: () => new Date("2026-10-15T18:30:00.000Z") });
      const istOk = await request(rolledApp)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-16",
          slot: "Morning (fasting)",
          glucoseValue: 100,
        });
      expect(istOk.status).toBe(201);

      const istFuture = await request(rolledApp)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-17",
          slot: "Morning (fasting)",
          glucoseValue: 100,
        });
      expect(istFuture.status).toBe(400);
      expect(istFuture.body.error).toMatchObject({
        code: "VALIDATION_ERROR",
        field: "date",
        message: "Date cannot be in the future.",
      });
    });

    it("rejects empty PATCH bodies and explicit null clears while preserving stored data", async () => {
      const app = buildApp({ now: () => new Date("2026-10-15T06:00:00.000Z") });
      const user = await registerUser(app, "patch-val@example.com");

      const created = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-15",
          slot: "After breakfast",
          glucoseValue: 128,
        });
      const readingId = created.body.reading.id as string;

      const emptyPatch = await request(app)
        .patch(`/api/readings/${readingId}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({});
      expect(emptyPatch.status).toBe(400);
      expect(emptyPatch.body.error.code).toBe("VALIDATION_ERROR");

      const nullClear = await request(app)
        .patch(`/api/readings/${readingId}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({ glucoseValue: null });
      expect(nullClear.status).toBe(400);
      expect(nullClear.body.error).toMatchObject({
        code: "VALIDATION_ERROR",
        field: "glucoseValue",
        message: "Please enter a glucose value.",
      });

      const futureMove = await request(app)
        .patch(`/api/readings/${readingId}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({ date: "2026-10-16" });
      expect(futureMove.status).toBe(400);
      expect(futureMove.body.error).toMatchObject({
        code: "VALIDATION_ERROR",
        field: "date",
        message: "Date cannot be in the future.",
      });

      const afterFailed = await request(app)
        .get(`/api/readings/${readingId}`)
        .set("Cookie", user.cookie);
      expect(afterFailed.body.reading).toEqual(created.body.reading);
    });
  });

  describe("conflicts, concurrency, and move semantics", () => {
    it("returns duplicate-slot on non-full days and daily-limit on full days", async () => {
      const app = buildApp({ now: () => new Date("2026-10-15T06:00:00.000Z") });
      const user = await registerUser(app, "conflicts@example.com");

      const first = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-15",
          slot: "Morning (fasting)",
          glucoseValue: 95,
        });
      expect(first.status).toBe(201);

      const dupMorning = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-15",
          slot: "Morning (fasting)",
          glucoseValue: 98,
        });
      expect(dupMorning.status).toBe(409);
      expect(dupMorning.body.error).toMatchObject({
        code: "DUPLICATE_SLOT",
        field: "slot",
        message: "You already have a Morning (fasting) reading for this date.",
      });

      const lunch = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-15",
          slot: "After lunch",
          glucoseValue: 142,
        });
      expect(lunch.status).toBe(201);

      const dupLunch = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-15",
          slot: "After lunch",
          glucoseValue: 145,
        });
      expect(dupLunch.status).toBe(409);
      expect(dupLunch.body.error).toMatchObject({
        code: "DUPLICATE_SLOT",
        field: "slot",
        message: "You already have an After lunch reading for this date.",
      });

      for (const slot of ["After breakfast", "After dinner"] as const) {
        const res = await request(app)
          .post("/api/readings")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Cookie", user.cookie)
          .send({
            date: "2026-10-15",
            slot,
            glucoseValue: 120,
          });
        expect(res.status).toBe(201);
      }

      // Full day takes precedence over duplicate-slot on create.
      const fifth = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-15",
          slot: "After dinner",
          glucoseValue: 130,
        });
      expect(fifth.status).toBe(409);
      expect(fifth.body.error).toMatchObject({
        code: "DAILY_LIMIT_REACHED",
        field: "date",
        message: "You can add only 4 readings per day.",
      });
    });

    it("handles self-edits, same-day slot collisions, moving to full days, and moving to free slots", async () => {
      const app = buildApp({ now: () => new Date("2026-10-15T06:00:00.000Z") });
      const user = await registerUser(app, "moves@example.com");

      const fullDayIds: Record<string, string> = {};
      for (const slot of READING_SLOTS) {
        const res = await request(app)
          .post("/api/readings")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Cookie", user.cookie)
          .send({
            date: "2026-10-15",
            slot,
            glucoseValue: 110,
          });
        expect(res.status).toBe(201);
        fullDayIds[slot] = res.body.reading.id as string;
      }

      // Retaining its own date and slot on a full day succeeds.
      const selfEdit = await request(app)
        .patch(`/api/readings/${fullDayIds["Morning (fasting)"]}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-15",
          slot: "Morning (fasting)",
          glucoseValue: 96,
        });
      expect(selfEdit.status).toBe(200);
      expect(selfEdit.body.reading.glucoseValue).toBe(96);

      // Changing slot to an occupied slot on the same full day excludes self (3 others < 4 -> DUPLICATE_SLOT).
      const sameDayCollision = await request(app)
        .patch(`/api/readings/${fullDayIds["Morning (fasting)"]}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({ slot: "After lunch" });
      expect(sameDayCollision.status).toBe(409);
      expect(sameDayCollision.body.error).toMatchObject({
        code: "DUPLICATE_SLOT",
        field: "slot",
        message: "You already have an After lunch reading for this date.",
      });

      // Create a reading on an earlier date.
      const oct14Res = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-14",
          slot: "After lunch",
          glucoseValue: 135,
        });
      expect(oct14Res.status).toBe(201);
      const oct14Id = oct14Res.body.reading.id as string;

      // Moving into a full target day returns DAILY_LIMIT_REACHED and preserves the original reading.
      const moveToFull = await request(app)
        .patch(`/api/readings/${oct14Id}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({ date: "2026-10-15" });
      expect(moveToFull.status).toBe(409);
      expect(moveToFull.body.error).toMatchObject({
        code: "DAILY_LIMIT_REACHED",
        field: "date",
        message: "You can add only 4 readings per day.",
      });

      const stillOct14 = await request(app)
        .get(`/api/readings/${oct14Id}`)
        .set("Cookie", user.cookie);
      expect(stillOct14.body.reading).toEqual(oct14Res.body.reading);

      // Moving to a free date and slot succeeds and frees the old slot.
      const moveToFree = await request(app)
        .patch(`/api/readings/${oct14Id}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-13",
          slot: "After dinner",
          glucoseValue: 125,
        });
      expect(moveToFree.status).toBe(200);
      expect(moveToFree.body.reading).toMatchObject({
        id: oct14Id,
        date: "2026-10-13",
        slot: "After dinner",
        glucoseValue: 125,
        createdAt: oct14Res.body.reading.createdAt,
      });

      // Old slot (2026-10-14 After lunch) is now available.
      const reuseOldSlot = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-14",
          slot: "After lunch",
          glucoseValue: 140,
        });
      expect(reuseOldSlot.status).toBe(201);

      // Moving onto an occupied slot of a non-full target day returns DUPLICATE_SLOT.
      const moveToOccupied = await request(app)
        .patch(`/api/readings/${oct14Id}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-14",
          slot: "After lunch",
        });
      expect(moveToOccupied.status).toBe(409);
      expect(moveToOccupied.body.error).toMatchObject({
        code: "DUPLICATE_SLOT",
        field: "slot",
        message: "You already have an After lunch reading for this date.",
      });
    });

    it("enforces uniqueness and daily cap under concurrent conflicting creations", async () => {
      const app = buildApp({ now: () => new Date("2026-10-15T06:00:00.000Z") });
      const user = await registerUser(app, "concurrent@example.com");

      const results = await Promise.all(
        Array.from({ length: 6 }, (_, index) =>
          request(app)
            .post("/api/readings")
            .set("Origin", ALLOWED_ORIGIN)
            .set("Cookie", user.cookie)
            .send({
              date: "2026-10-15",
              slot: "After lunch",
              glucoseValue: 120 + index,
            })
        )
      );

      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      const conflicts = results.filter((r) => r.status === 409);
      expect(conflicts).toHaveLength(5);
      for (const conflict of conflicts) {
        expect(conflict.body.error.code).toBe("DUPLICATE_SLOT");
      }

      const mixed = await Promise.all([
        request(app)
          .post("/api/readings")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Cookie", user.cookie)
          .send({
            date: "2026-10-15",
            slot: "Morning (fasting)",
            glucoseValue: 95,
          }),
        request(app)
          .post("/api/readings")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Cookie", user.cookie)
          .send({
            date: "2026-10-15",
            slot: "After breakfast",
            glucoseValue: 128,
          }),
        request(app)
          .post("/api/readings")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Cookie", user.cookie)
          .send({
            date: "2026-10-15",
            slot: "After dinner",
            glucoseValue: 116,
          }),
        request(app)
          .post("/api/readings")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Cookie", user.cookie)
          .send({
            date: "2026-10-15",
            slot: "After lunch",
            glucoseValue: 150,
          }),
      ]);

      expect(mixed.filter((r) => r.status === 201)).toHaveLength(3);
      expect(mixed.filter((r) => r.status === 409)).toHaveLength(1);

      const stored = await testDb.db
        .select()
        .from(readings)
        .where(
          and(eq(readings.userId, user.id), eq(readings.date, "2026-10-15"))
        );
      expect(stored).toHaveLength(4);
    });
  });

  describe("logging privacy across reading flows", () => {
    it("excludes glucose values and session cookies from application logs", async () => {
      const { stream, readLogs } = createMemoryLogStream();
      const app = buildApp({
        logLevel: "info",
        stream,
        now: () => new Date("2026-10-15T06:00:00.000Z"),
      });
      const user = await registerUser(app, "privacy@example.com");

      const createRes = await request(app)
        .post("/api/readings")
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({
          date: "2026-10-15",
          slot: "After lunch",
          glucoseValue: 537,
        });
      expect(createRes.status).toBe(201);
      const readingId = createRes.body.reading.id as string;

      await request(app)
        .patch(`/api/readings/${readingId}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie)
        .send({ glucoseValue: 489 });

      await request(app)
        .get(`/api/readings/${readingId}`)
        .set("Cookie", user.cookie);

      await request(app)
        .delete(`/api/readings/${readingId}`)
        .set("Origin", ALLOWED_ORIGIN)
        .set("Cookie", user.cookie);

      const rawLogs = readLogs();
      expect(rawLogs.length).toBeGreaterThan(0);

      // Strip server-generated time, responseTime, and request UUIDs so numeric checks cannot flake.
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
      expect(logs).not.toContain(user.token);
      expect(logs).not.toContain(AUTH_COOKIE_NAME);
      expect(logs).not.toContain(readingId);
    });
  });

  describe("pagination and query filtering on GET /api/readings", () => {
    function formatDayOffset(baseYear: number, baseMonth: number, baseDay: number, offsetDays: number): string {
      const date = new Date(Date.UTC(baseYear, baseMonth - 1, baseDay - offsetDays));
      const y = String(date.getUTCFullYear()).padStart(4, "0");
      const m = String(date.getUTCMonth() + 1).padStart(2, "0");
      const d = String(date.getUTCDate()).padStart(2, "0");
      return `${y}-${m}-${d}`;
    }

    async function seedReadingsBatch(
      userId: string,
      entries: Array<{ date: string; slot: (typeof READING_SLOTS)[number]; glucoseValue: number }>
    ) {
      await testDb.db.insert(readings).values(
        entries.map((entry) => ({
          userId,
          date: entry.date,
          slot: entry.slot,
          glucoseValue: entry.glucoseValue,
        }))
      );
    }

    it("preserves unpaginated contract by default and supports optional unpaginated filters", async () => {
      const app = buildApp({ now: () => new Date("2026-10-20T06:00:00.000Z") });
      const user = await registerUser(app, "unpaginated-compat@example.com");

      await seedReadingsBatch(user.id, [
        { date: "2026-10-14", slot: "After dinner", glucoseValue: 132 },
        { date: "2026-10-15", slot: "After lunch", glucoseValue: 141 },
        { date: "2026-10-15", slot: "Morning (fasting)", glucoseValue: 96 },
      ]);

      const unpaginated = await request(app)
        .get("/api/readings")
        .set("Cookie", user.cookie);
      expect(unpaginated.status).toBe(200);
      expect(unpaginated.body).not.toHaveProperty("pagination");
      expect(
        unpaginated.body.readings.map((r: { date: string; slot: string }) => [
          r.date,
          r.slot,
        ])
      ).toEqual([
        ["2026-10-15", "Morning (fasting)"],
        ["2026-10-15", "After lunch"],
        ["2026-10-14", "After dinner"],
      ]);

      const filteredUnpaginated = await request(app)
        .get("/api/readings?date=2026-10-15")
        .set("Cookie", user.cookie);
      expect(filteredUnpaginated.status).toBe(200);
      expect(filteredUnpaginated.body).not.toHaveProperty("pagination");
      expect(
        filteredUnpaginated.body.readings.map((r: { slot: string }) => r.slot)
      ).toEqual(["Morning (fasting)", "After lunch"]);
    });

    it("paginates first, intermediate, final, empty, and out-of-range pages with deterministic ordering", async () => {
      const app = buildApp({ now: () => new Date("2026-10-20T06:00:00.000Z") });
      const user = await registerUser(app, "paginate-pages@example.com");

      // Create 23 readings across 6 days (5 full days * 4 + 1 day * 3) inserted in scrambled order.
      const entries: Array<{
        date: string;
        slot: (typeof READING_SLOTS)[number];
        glucoseValue: number;
      }> = [];
      for (let dayOffset = 5; dayOffset >= 0; dayOffset--) {
        const date = formatDayOffset(2026, 10, 15, dayOffset);
        const slots =
          dayOffset === 5 ? READING_SLOTS.slice(0, 3) : READING_SLOTS;
        for (const slot of [...slots].reverse()) {
          entries.push({
            date,
            slot,
            glucoseValue: 90 + dayOffset * 10,
          });
        }
      }
      await seedReadingsBatch(user.id, entries);

      const expectedKeys = [
        "2026-10-15|Morning (fasting)",
        "2026-10-15|After breakfast",
        "2026-10-15|After lunch",
        "2026-10-15|After dinner",
        "2026-10-14|Morning (fasting)",
        "2026-10-14|After breakfast",
        "2026-10-14|After lunch",
        "2026-10-14|After dinner",
        "2026-10-13|Morning (fasting)",
        "2026-10-13|After breakfast",
        "2026-10-13|After lunch",
        "2026-10-13|After dinner",
        "2026-10-12|Morning (fasting)",
        "2026-10-12|After breakfast",
        "2026-10-12|After lunch",
        "2026-10-12|After dinner",
        "2026-10-11|Morning (fasting)",
        "2026-10-11|After breakfast",
        "2026-10-11|After lunch",
        "2026-10-11|After dinner",
        "2026-10-10|Morning (fasting)",
        "2026-10-10|After breakfast",
        "2026-10-10|After lunch",
      ];

      // Default limit=10 when only page is specified; default page=1 when only limit is specified.
      const page1 = await request(app)
        .get("/api/readings?page=1")
        .set("Cookie", user.cookie);
      expect(page1.status).toBe(200);
      expect(page1.body.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 23,
        totalPages: 3,
      });
      expect(
        page1.body.readings.map((r: { date: string; slot: string }) => `${r.date}|${r.slot}`)
      ).toEqual(expectedKeys.slice(0, 10));

      const page2 = await request(app)
        .get("/api/readings?page=2&limit=10")
        .set("Cookie", user.cookie);
      expect(page2.status).toBe(200);
      expect(page2.body.pagination).toEqual({
        page: 2,
        limit: 10,
        total: 23,
        totalPages: 3,
      });
      expect(
        page2.body.readings.map((r: { date: string; slot: string }) => `${r.date}|${r.slot}`)
      ).toEqual(expectedKeys.slice(10, 20));

      const page3 = await request(app)
        .get("/api/readings?page=3&limit=10")
        .set("Cookie", user.cookie);
      expect(page3.status).toBe(200);
      expect(page3.body.pagination).toEqual({
        page: 3,
        limit: 10,
        total: 23,
        totalPages: 3,
      });
      expect(
        page3.body.readings.map((r: { date: string; slot: string }) => `${r.date}|${r.slot}`)
      ).toEqual(expectedKeys.slice(20, 23));

      // Out-of-range page keeps accurate total and totalPages with empty readings array.
      const outOfRange = await request(app)
        .get("/api/readings?page=4&limit=10")
        .set("Cookie", user.cookie);
      expect(outOfRange.status).toBe(200);
      expect(outOfRange.body).toEqual({
        readings: [],
        pagination: {
          page: 4,
          limit: 10,
          total: 23,
          totalPages: 3,
        },
      });

      // Only limit specified defaults page to 1.
      const limitOnly = await request(app)
        .get("/api/readings?limit=5")
        .set("Cookie", user.cookie);
      expect(limitOnly.status).toBe(200);
      expect(limitOnly.body.pagination).toEqual({
        page: 1,
        limit: 5,
        total: 23,
        totalPages: 5,
      });
      expect(
        limitOnly.body.readings.map((r: { date: string; slot: string }) => `${r.date}|${r.slot}`)
      ).toEqual(expectedKeys.slice(0, 5));

      // Empty user dataset returns total 0 and totalPages 0.
      const emptyUser = await registerUser(app, "paginate-empty@example.com");
      const emptyRes = await request(app)
        .get("/api/readings?page=1")
        .set("Cookie", emptyUser.cookie);
      expect(emptyRes.status).toBe(200);
      expect(emptyRes.body).toEqual({
        readings: [],
        pagination: {
          page: 1,
          limit: 10,
          total: 0,
          totalPages: 0,
        },
      });
    });

    it("supports maximum limit of 100 and rejects out-of-bounds, malformed, duplicate, and unknown query params", async () => {
      const app = buildApp({ now: () => new Date("2026-10-20T06:00:00.000Z") });
      const user = await registerUser(app, "paginate-val@example.com");

      const entries: Array<{
        date: string;
        slot: (typeof READING_SLOTS)[number];
        glucoseValue: number;
      }> = [];
      for (let dayOffset = 0; dayOffset < 26; dayOffset++) {
        const date = formatDayOffset(2026, 10, 15, dayOffset);
        for (const slot of READING_SLOTS) {
          entries.push({ date, slot, glucoseValue: 110 });
        }
      }
      // 26 * 4 = 104 readings.
      await seedReadingsBatch(user.id, entries);

      const maxLimitPage1 = await request(app)
        .get("/api/readings?page=1&limit=100")
        .set("Cookie", user.cookie);
      expect(maxLimitPage1.status).toBe(200);
      expect(maxLimitPage1.body.readings).toHaveLength(100);
      expect(maxLimitPage1.body.pagination).toEqual({
        page: 1,
        limit: 100,
        total: 104,
        totalPages: 2,
      });

      const maxLimitPage2 = await request(app)
        .get("/api/readings?page=2&limit=100")
        .set("Cookie", user.cookie);
      expect(maxLimitPage2.status).toBe(200);
      expect(maxLimitPage2.body.readings).toHaveLength(4);

      const invalidCases: Array<{ query: string; expectedField?: string }> = [
        { query: "page=0", expectedField: "page" },
        { query: "page=-1", expectedField: "page" },
        { query: "page=1.5", expectedField: "page" },
        { query: "page=abc", expectedField: "page" },
        { query: "page=01", expectedField: "page" },
        { query: "page=%2B1", expectedField: "page" },
        { query: "page=1e2", expectedField: "page" },
        { query: "page=", expectedField: "page" },
        { query: "page=%20", expectedField: "page" },
        { query: "page=1&page=2", expectedField: "page" },
        { query: "page=2147483648", expectedField: "page" },
        { query: "page=99999999999999999999", expectedField: "page" },
        { query: "page=300000000&limit=10", expectedField: "page" },
        { query: "limit=0", expectedField: "limit" },
        { query: "limit=-5", expectedField: "limit" },
        { query: "limit=101", expectedField: "limit" },
        { query: "limit=10.5", expectedField: "limit" },
        { query: "limit=abc", expectedField: "limit" },
        { query: "limit=010", expectedField: "limit" },
        { query: "limit=", expectedField: "limit" },
        { query: "limit=10&limit=20", expectedField: "limit" },
        { query: "limit=99999999999999999999", expectedField: "limit" },
        { query: "date=2026-02-29", expectedField: "date" },
        { query: "date=2026-04-31", expectedField: "date" },
        { query: "date=not-a-date", expectedField: "date" },
        { query: "date=", expectedField: "date" },
        { query: "date=2026-10-15&date=2026-10-14", expectedField: "date" },
        { query: "slot=ALL", expectedField: "slot" },
        { query: "slot=Before%20bed", expectedField: "slot" },
        { query: "slot=", expectedField: "slot" },
        { query: "slot=After%20lunch&slot=After%20dinner", expectedField: "slot" },
        { query: "offset=10" },
        { query: "sort=asc" },
        { query: `userId=${user.id}` },
        { query: "page[0]=1" },
        { query: "__proto__=1" },
      ];

      for (const testCase of invalidCases) {
        const res = await request(app)
          .get(`/api/readings?${testCase.query}`)
          .set("Cookie", user.cookie);
        expect(res.status, testCase.query).toBe(400);
        expect(res.body.error.code, testCase.query).toBe("VALIDATION_ERROR");
        if (testCase.expectedField) {
          expect(res.body.error.field, testCase.query).toBe(
            testCase.expectedField
          );
        }
      }
    });

    it("applies date and slot filters across multiple pages and isolates totals across users", async () => {
      const app = buildApp({ now: () => new Date("2026-10-25T06:00:00.000Z") });
      const userA = await registerUser(app, "filter-a@example.com", "User A");
      const userB = await registerUser(app, "filter-b@example.com", "User B");

      // User A: 14 days with Morning (fasting) + After lunch on day 0 and day 5.
      const userAEntries: Array<{
        date: string;
        slot: (typeof READING_SLOTS)[number];
        glucoseValue: number;
      }> = [];
      for (let i = 0; i < 14; i++) {
        const date = formatDayOffset(2026, 10, 20, i);
        userAEntries.push({
          date,
          slot: "Morning (fasting)",
          glucoseValue: 90 + i,
        });
        if (i === 0 || i === 5) {
          userAEntries.push({
            date,
            slot: "After lunch",
            glucoseValue: 135 + i,
          });
        }
      }
      await seedReadingsBatch(userA.id, userAEntries);

      // User B: overlapping dates & slots that must never leak into User A's results or totals.
      const userBEntries: Array<{
        date: string;
        slot: (typeof READING_SLOTS)[number];
        glucoseValue: number;
      }> = [];
      for (let i = 0; i < 8; i++) {
        const date = formatDayOffset(2026, 10, 20, i);
        userBEntries.push({
          date,
          slot: "Morning (fasting)",
          glucoseValue: 220 + i,
        });
        userBEntries.push({
          date,
          slot: "After dinner",
          glucoseValue: 240 + i,
        });
      }
      await seedReadingsBatch(userB.id, userBEntries);

      // Filter User A by slot across 2 pages (14 matching items, total unfiltered = 16).
      const slotPage1 = await request(app)
        .get(
          `/api/readings?page=1&limit=10&slot=${encodeURIComponent("Morning (fasting)")}`
        )
        .set("Cookie", userA.cookie);
      expect(slotPage1.status).toBe(200);
      expect(slotPage1.body.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 14,
        totalPages: 2,
      });
      expect(slotPage1.body.readings).toHaveLength(10);
      expect(
        slotPage1.body.readings.every(
          (r: { userId: string; slot: string }) =>
            r.userId === userA.id && r.slot === "Morning (fasting)"
        )
      ).toBe(true);
      expect(slotPage1.body.readings[0].date).toBe("2026-10-20");
      expect(slotPage1.body.readings[9].date).toBe("2026-10-11");

      const slotPage2 = await request(app)
        .get(
          `/api/readings?page=2&limit=10&slot=${encodeURIComponent("Morning (fasting)")}`
        )
        .set("Cookie", userA.cookie);
      expect(slotPage2.status).toBe(200);
      expect(slotPage2.body.pagination).toEqual({
        page: 2,
        limit: 10,
        total: 14,
        totalPages: 2,
      });
      expect(
        slotPage2.body.readings.map((r: { date: string }) => r.date)
      ).toEqual(["2026-10-10", "2026-10-09", "2026-10-08", "2026-10-07"]);

      // Filter by date for User A on 2026-10-20 (should exclude User B's After dinner reading on same date).
      const dateFiltered = await request(app)
        .get("/api/readings?page=1&limit=10&date=2026-10-20")
        .set("Cookie", userA.cookie);
      expect(dateFiltered.status).toBe(200);
      expect(dateFiltered.body.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 2,
        totalPages: 1,
      });
      expect(
        dateFiltered.body.readings.map((r: { slot: string; userId: string }) => [
          r.userId,
          r.slot,
        ])
      ).toEqual([
        [userA.id, "Morning (fasting)"],
        [userA.id, "After lunch"],
      ]);

      // Combined date + slot filter matching 1 record.
      const combined = await request(app)
        .get(
          `/api/readings?page=1&limit=10&date=2026-10-15&slot=${encodeURIComponent("After lunch")}`
        )
        .set("Cookie", userA.cookie);
      expect(combined.status).toBe(200);
      expect(combined.body.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 1,
        totalPages: 1,
      });
      expect(combined.body.readings).toHaveLength(1);
      expect(combined.body.readings[0]).toMatchObject({
        userId: userA.id,
        date: "2026-10-15",
        slot: "After lunch",
        glucoseValue: 140,
      });

      // User B sees only User B's count and items.
      const userBList = await request(app)
        .get("/api/readings?page=1&limit=10")
        .set("Cookie", userB.cookie);
      expect(userBList.status).toBe(200);
      expect(userBList.body.pagination).toEqual({
        page: 1,
        limit: 10,
        total: 16,
        totalPages: 2,
      });
      expect(
        userBList.body.readings.every(
          (r: { userId: string }) => r.userId === userB.id
        )
      ).toBe(true);
    });

    it("keeps count and page rows consistent under concurrent writes and keeps filter values out of logs", async () => {
      const { stream, readLogs } = createMemoryLogStream();
      const app = buildApp({
        logLevel: "info",
        stream,
        now: () => new Date("2026-10-25T06:00:00.000Z"),
      });
      const user = await registerUser(app, "concurrent-read@example.com");

      await seedReadingsBatch(user.id, [
        { date: "2026-10-01", slot: "Morning (fasting)", glucoseValue: 95 },
        { date: "2026-10-02", slot: "Morning (fasting)", glucoseValue: 96 },
        { date: "2026-10-03", slot: "Morning (fasting)", glucoseValue: 97 },
        { date: "2026-10-04", slot: "Morning (fasting)", glucoseValue: 98 },
        { date: "2026-10-05", slot: "Morning (fasting)", glucoseValue: 99 },
        { date: "2026-10-06", slot: "Morning (fasting)", glucoseValue: 100 },
      ]);

      const writes = [
        request(app)
          .post("/api/readings")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Cookie", user.cookie)
          .send({
            date: "2026-10-07",
            slot: "Morning (fasting)",
            glucoseValue: 511,
          }),
        request(app)
          .post("/api/readings")
          .set("Origin", ALLOWED_ORIGIN)
          .set("Cookie", user.cookie)
          .send({
            date: "2026-10-08",
            slot: "Morning (fasting)",
            glucoseValue: 512,
          }),
      ];

      const reads = Array.from({ length: 6 }, () =>
        request(app)
          .get(
            `/api/readings?page=2&limit=5&slot=${encodeURIComponent("Morning (fasting)")}`
          )
          .set("Cookie", user.cookie)
      );

      const responses = await Promise.all([...writes, ...reads]);
      for (const res of responses.slice(2)) {
        expect(res.status).toBe(200);
        const { readings: rows, pagination } = res.body as {
          readings: Array<{ date: string }>;
          pagination: {
            page: number;
            limit: number;
            total: number;
            totalPages: number;
          };
        };

        expect(pagination.page).toBe(2);
        expect(pagination.limit).toBe(5);
        expect(pagination.totalPages).toBe(Math.ceil(pagination.total / 5));
        expect(rows).toHaveLength(pagination.total - 5);
      }

      const rawLogs = readLogs();
      expect(rawLogs).not.toContain("511");
      expect(rawLogs).not.toContain("512");
      expect(rawLogs).not.toContain("Morning (fasting)");
    });
  });
});

import { eq, sql } from "drizzle-orm";
import { Client } from "pg";
import {
  REQUIRED_TEST_DB_NAME,
  extractPostgresDatabaseName,
  resolveDatabaseUrl,
} from "../config/env.js";
import {
  getMonthToDateRange,
  getPreviousMonthRange,
  getTodayIST,
  parseCalendarDateParts,
} from "../lib/date.js";
import { hashPassword, verifyPassword } from "../modules/auth/auth.password.js";
import { normalizeEmail } from "../modules/auth/auth.schema.js";
import type { AppDatabase } from "./index.js";
import {
  GLUCOSE_MAX_VALUE,
  GLUCOSE_MIN_VALUE,
  READING_SLOTS,
  readings,
  users,
  type ReadingSlot,
} from "./schema.js";

export const DEMO_USER = Object.freeze({
  name: "Aarav Mehta (Demo)",
  email: normalizeEmail("demo@sweety.example"),
  password: "sweety-demo-2026",
});

export interface DemoReadingSeed {
  readonly date: string;
  readonly slot: ReadingSlot;
  readonly glucoseValue: number;
}

export interface SeedDemoResult {
  readonly userId: string;
  readonly email: string;
  readonly userCreated: boolean;
  readonly readingsTargeted: number;
  readonly readingsInserted: number;
  readonly todayDate: string;
}

export class SeedAccountCollisionError extends Error {
  constructor(
    message = `Refusing to seed: existing account "${DEMO_USER.email}" does not match the expected demo account.`
  ) {
    super(message);
    this.name = "SeedAccountCollisionError";
  }
}

export class SeedTargetValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SeedTargetValidationError";
  }
}

const LOCAL_SEED_HOSTS = new Set(["127.0.0.1", "localhost", "::1"]);
const SAFE_DB_NAME_PATTERN = /^[A-Za-z0-9_-]+$/;
const SAFE_REMOTE_HOSTNAME_PATTERN = /^[A-Za-z0-9.-]+$|^\[?[0-9a-fA-F:]+\]?$/;
const ALLOWED_REMOTE_SSL_MODES = new Set(["require", "verify-ca", "verify-full"]);
const ALLOWED_REMOTE_QUERY_KEYS = new Set(["sslmode", "channel_binding"]);

function formatUtcCalendarDate(date: Date): string {
  const year = String(date.getUTCFullYear()).padStart(4, "0");
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function shiftDate(date: string, deltaDays: number): string {
  const { year, month, day } = parseCalendarDateParts(date);
  return formatUtcCalendarDate(
    new Date(Date.UTC(year, month - 1, day + deltaDays))
  );
}

/**
 * Generates deterministic, valid demo readings spanning the previous calendar month,
 * earlier dates of the current month, and all four slots for today's IST date.
 */
export function buildDemoReadings(
  now: Date = new Date()
): { readonly todayDate: string; readonly entries: readonly DemoReadingSeed[] } {
  const todayDate = getTodayIST(now);
  const { startDate: currentMonthStart } = getMonthToDateRange(todayDate);
  const { startDate: prevMonthStart, endDate: prevMonthEnd } =
    getPreviousMonthRange(todayDate);

  const byKey = new Map<string, DemoReadingSeed>();
  const addEntry = (date: string, slot: ReadingSlot, glucoseValue: number) => {
    if (date > todayDate) {
      return;
    }
    if (
      !Number.isInteger(glucoseValue) ||
      glucoseValue < GLUCOSE_MIN_VALUE ||
      glucoseValue > GLUCOSE_MAX_VALUE
    ) {
      throw new Error(`Invalid seed glucose value: ${glucoseValue}`);
    }
    const key = `${date}|${slot}`;
    if (!byKey.has(key)) {
      byKey.set(key, { date, slot, glucoseValue });
    }
  };

  // Previous calendar month: first day, spaced mid-month days, and last day.
  addEntry(prevMonthStart, "Morning (fasting)", 96);
  addEntry(prevMonthStart, "After lunch", 138);

  for (const [offset, slot, value] of [
    [4, "Morning (fasting)", 92],
    [4, "After breakfast", 124],
    [9, "After lunch", 146],
    [9, "After dinner", 118],
    [14, "Morning (fasting)", 99],
    [14, "After breakfast", 132],
    [14, "After lunch", 151],
    [20, "Morning (fasting)", 94],
    [20, "After dinner", 121],
  ] as const) {
    const candidate = shiftDate(prevMonthStart, offset);
    if (candidate <= prevMonthEnd) {
      addEntry(candidate, slot, value);
    }
  }

  addEntry(prevMonthEnd, "Morning (fasting)", 91);
  addEntry(prevMonthEnd, "After dinner", 119);

  // Current month-to-date prior to today (when today is after the 1st).
  if (currentMonthStart < todayDate) {
    addEntry(currentMonthStart, "Morning (fasting)", 89);
    addEntry(currentMonthStart, "After breakfast", 121);
  }

  for (const [daysAgo, entriesForDay] of [
    [
      6,
      [
        ["Morning (fasting)", 98],
        ["After lunch", 144],
      ],
    ],
    [
      4,
      [
        ["After breakfast", 129],
        ["After dinner", 117],
      ],
    ],
    [
      2,
      [
        ["Morning (fasting)", 93],
        ["After breakfast", 126],
        ["After lunch", 139],
      ],
    ],
    [
      1,
      [
        ["Morning (fasting)", 97],
        ["After breakfast", 134],
        ["After lunch", 148],
        ["After dinner", 122],
      ],
    ],
  ] as const) {
    const candidate = shiftDate(todayDate, -daysAgo);
    if (candidate >= currentMonthStart && candidate < todayDate) {
      for (const [slot, value] of entriesForDay) {
        addEntry(candidate, slot, value);
      }
    }
  }

  // Always populate all four slots for today's IST date.
  const todayValues: readonly [ReadingSlot, number][] = [
    [READING_SLOTS[0], 95],
    [READING_SLOTS[1], 128],
    [READING_SLOTS[2], 142],
    [READING_SLOTS[3], 116],
  ];
  for (const [slot, value] of todayValues) {
    addEntry(todayDate, slot, value);
  }

  return {
    todayDate,
    entries: [...byKey.values()],
  };
}

export interface SeedTargetValidation {
  readonly databaseUrl: string;
  readonly databaseName: string;
  readonly host: string;
  readonly port: number;
}

function normalizeUrlHostname(hostname: string): string {
  const lower = hostname.toLowerCase();
  if (lower.startsWith("[") && lower.endsWith("]")) {
    return lower.slice(1, -1);
  }
  return lower;
}

function validateRemoteQueryParams(parsed: URL): string | undefined {
  const seenKeys = new Set<string>();
  let sslMode: string | undefined;

  for (const [key, value] of parsed.searchParams.entries()) {
    if (!ALLOWED_REMOTE_QUERY_KEYS.has(key)) {
      throw new SeedTargetValidationError(
        `Seed database URL query parameter "${key}" is not allowed.`
      );
    }
    if (seenKeys.has(key)) {
      throw new SeedTargetValidationError(
        `Seed database URL must not repeat query parameter "${key}".`
      );
    }
    seenKeys.add(key);

    if (key === "sslmode") {
      if (!ALLOWED_REMOTE_SSL_MODES.has(value)) {
        throw new SeedTargetValidationError(
          `Unsupported sslmode "${value}". Only require, verify-ca, or verify-full are permitted.`
        );
      }
      sslMode = value;
    } else if (key === "channel_binding" && value !== "require") {
      throw new SeedTargetValidationError(
        `Unsupported channel_binding "${value}". Only "require" is permitted.`
      );
    }
  }

  return sslMode;
}

function validateSeedTargetInternal(
  rawEnv: Record<string, string | undefined>,
  mode: "local" | "remote"
): SeedTargetValidation {
  const nodeEnv = rawEnv.NODE_ENV?.trim() || "development";
  if (mode === "local" && nodeEnv === "production") {
    throw new SeedTargetValidationError(
      "Refusing to run local demo seed in production. Use the explicitly authorized remote seed workflow."
    );
  }

  if (mode === "remote" && rawEnv.SWEETY_ALLOW_REMOTE_DEMO_SEED !== "true") {
    throw new SeedTargetValidationError(
      "Refusing remote demo seed without explicit SWEETY_ALLOW_REMOTE_DEMO_SEED=true authorization."
    );
  }

  const databaseUrl = resolveDatabaseUrl(rawEnv).trim();
  if (/\s/.test(databaseUrl)) {
    throw new SeedTargetValidationError(
      "Seed database URL must not contain whitespace."
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new SeedTargetValidationError(
      "Seed database URL must be a valid PostgreSQL connection URL."
    );
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new SeedTargetValidationError(
      "Seed database URL must use the postgres:// or postgresql:// scheme."
    );
  }

  if (parsed.hash !== "" || databaseUrl.includes("#")) {
    throw new SeedTargetValidationError(
      "Seed database URL must not include URL fragments."
    );
  }

  let sslMode: string | undefined;
  if (mode === "local") {
    if (parsed.search !== "" || databaseUrl.includes("?")) {
      throw new SeedTargetValidationError(
        "Seed database URL must not include query parameters or fragments."
      );
    }
  } else {
    sslMode = validateRemoteQueryParams(parsed);
  }

  const rawPath = parsed.pathname.startsWith("/") ? parsed.pathname.slice(1) : "";
  const databaseName = extractPostgresDatabaseName(databaseUrl);
  if (
    !databaseName ||
    databaseName !== rawPath ||
    !SAFE_DB_NAME_PATTERN.test(databaseName)
  ) {
    throw new SeedTargetValidationError(
      "Seed database URL must specify a plain unencoded database name (letters, digits, _, -)."
    );
  }

  if (
    databaseName === REQUIRED_TEST_DB_NAME &&
    (mode === "remote" || nodeEnv !== "test")
  ) {
    throw new SeedTargetValidationError(
      `Seed database URL must not target "${REQUIRED_TEST_DB_NAME}" in this mode.`
    );
  }

  const normalizedHost = normalizeUrlHostname(parsed.hostname);
  if (
    normalizedHost.length === 0 ||
    !SAFE_REMOTE_HOSTNAME_PATTERN.test(normalizedHost)
  ) {
    throw new SeedTargetValidationError("Seed database URL hostname is invalid.");
  }

  const isLocalHost = LOCAL_SEED_HOSTS.has(normalizedHost);
  if (mode === "local" && !isLocalHost) {
    throw new SeedTargetValidationError(
      `Refusing to run demo seed against non-local host "${normalizedHost}".`
    );
  }

  if (mode === "remote" && !isLocalHost && !sslMode) {
    throw new SeedTargetValidationError(
      "Remote demo seed requires verified TLS (sslmode=require, verify-ca, or verify-full)."
    );
  }

  const expectedPort = parsed.port ? Number(parsed.port) : 5432;
  if (!Number.isInteger(expectedPort) || expectedPort < 1 || expectedPort > 65535) {
    throw new SeedTargetValidationError("Seed database URL port is invalid.");
  }

  // Inspect pg's effective parsed connection parameters without opening a network socket.
  let driverClient: Client;
  try {
    driverClient = new Client({ connectionString: databaseUrl });
  } catch {
    throw new SeedTargetValidationError(
      "Seed database URL could not be parsed by the PostgreSQL driver."
    );
  }

  const effectiveHost = driverClient.host?.toLowerCase() ?? "";
  if (effectiveHost !== normalizedHost) {
    throw new SeedTargetValidationError(
      `Effective PostgreSQL host "${String(driverClient.host)}" disagrees with URL host "${normalizedHost}".`
    );
  }

  if (mode === "local" && !LOCAL_SEED_HOSTS.has(effectiveHost)) {
    throw new SeedTargetValidationError(
      `Effective PostgreSQL host "${String(driverClient.host)}" is not local.`
    );
  }

  if (driverClient.port !== expectedPort) {
    throw new SeedTargetValidationError(
      `Effective PostgreSQL port "${String(driverClient.port)}" disagrees with URL port "${expectedPort}".`
    );
  }

  if (driverClient.database !== databaseName) {
    throw new SeedTargetValidationError(
      `Effective PostgreSQL database "${String(driverClient.database)}" disagrees with URL database "${databaseName}".`
    );
  }

  if (mode === "remote" && !isLocalHost) {
    const sslConfig = driverClient.ssl as
      | boolean
      | { readonly rejectUnauthorized?: unknown }
      | undefined;
    if (
      !sslConfig ||
      (typeof sslConfig === "object" &&
        sslConfig.rejectUnauthorized === false)
    ) {
      throw new SeedTargetValidationError(
        "Remote demo seed requires verified TLS without disabling certificate verification."
      );
    }
  }

  return {
    databaseUrl,
    databaseName,
    host: effectiveHost,
    port: expectedPort,
  };
}

/**
 * Strictly validates the local seed database target and verifies effective pg Client
 * connection parameters (host, port, database) without opening a socket.
 */
export function resolveSafeSeedDatabaseTarget(
  rawEnv: Record<string, string | undefined> = process.env
): SeedTargetValidation {
  return validateSeedTargetInternal(rawEnv, "local");
}

/**
 * Validates an explicitly authorized deployment/remote seed target (e.g., Neon or Railway),
 * permitting only verified TLS query parameters and blocking unsafe parameter overrides.
 */
export function resolveAuthorizedRemoteSeedTarget(
  rawEnv: Record<string, string | undefined> = process.env
): SeedTargetValidation {
  return validateSeedTargetInternal(rawEnv, "remote");
}

/**
 * Recognition convention (not cryptographic provenance): treats an existing account at
 * DEMO_USER.email as the seeded demo account only if both name and bcrypt password match.
 */
async function isRecognizedDemoUser(candidate: {
  readonly name: string;
  readonly passwordHash: string;
}): Promise<boolean> {
  if (candidate.name !== DEMO_USER.name) {
    return false;
  }
  return verifyPassword(DEMO_USER.password, candidate.passwordHash);
}

/**
 * Locks transaction search_path to public and verifies database identity and schema tables
 * on the exact connection/transaction executing seed writes.
 */
async function verifySeedTransactionContext(
  tx: Parameters<Parameters<AppDatabase["transaction"]>[0]>[0],
  expectedDatabaseName?: string
): Promise<void> {
  await tx.execute(sql`SET LOCAL search_path = public`);

  const result = await tx.execute<{
    database_name: string;
    current_schema_name: string;
    users_oid: string | null;
    public_users_oid: string | null;
    readings_oid: string | null;
    public_readings_oid: string | null;
  }>(sql`
    SELECT
      current_database() AS database_name,
      current_schema() AS current_schema_name,
      to_regclass('users')::text AS users_oid,
      to_regclass('public.users')::text AS public_users_oid,
      to_regclass('readings')::text AS readings_oid,
      to_regclass('public.readings')::text AS public_readings_oid
  `);

  const row = result.rows[0];
  if (!row) {
    throw new Error("Failed to verify PostgreSQL seed transaction context.");
  }

  if (
    expectedDatabaseName !== undefined &&
    row.database_name !== expectedDatabaseName
  ) {
    throw new Error(
      `Connected database "${row.database_name}" does not match expected "${expectedDatabaseName}".`
    );
  }

  if (row.current_schema_name !== "public") {
    throw new Error(
      `Unexpected active schema "${row.current_schema_name}" during seed; expected "public".`
    );
  }

  if (
    !row.public_users_oid ||
    !row.public_readings_oid ||
    row.users_oid !== row.public_users_oid ||
    row.readings_oid !== row.public_readings_oid
  ) {
    throw new Error(
      "Required public schema tables (users, readings) are missing or shadowed. Run migrations before seeding."
    );
  }
}

export interface SeedDemoOptions {
  readonly now?: Date;
  readonly expectedDatabaseName?: string;
}

/**
 * Idempotently seeds the synthetic demo user and representative glucose readings without
 * modifying unrelated accounts, overwriting user-modified readings, or holding transactions during hashing.
 */
export async function seedDemoData(
  db: AppDatabase,
  options: SeedDemoOptions = {}
): Promise<SeedDemoResult> {
  const { todayDate, entries } = buildDemoReadings(options.now);

  // Hash outside the write transaction so no database connection/transaction is held during bcrypt.
  const precomputedPasswordHash = await hashPassword(DEMO_USER.password);

  return db.transaction(async (tx) => {
    await verifySeedTransactionContext(tx, options.expectedDatabaseName);

    let userCreated = false;
    let demoUserId: string;
    let demoUserEmail: string;

    const [existingInTx] = await tx
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        passwordHash: users.passwordHash,
      })
      .from(users)
      .where(eq(users.email, DEMO_USER.email))
      .limit(1);

    if (existingInTx) {
      if (!(await isRecognizedDemoUser(existingInTx))) {
        throw new SeedAccountCollisionError();
      }
      demoUserId = existingInTx.id;
      demoUserEmail = existingInTx.email;
    } else {
      const [insertedUser] = await tx
        .insert(users)
        .values({
          name: DEMO_USER.name,
          email: DEMO_USER.email,
          passwordHash: precomputedPasswordHash,
        })
        .onConflictDoNothing({ target: users.email })
        .returning({ id: users.id, email: users.email });

      if (insertedUser) {
        demoUserId = insertedUser.id;
        demoUserEmail = insertedUser.email;
        userCreated = true;
      } else {
        // Concurrent insert won the unique email constraint: apply the exact same recognition policy.
        const [racedUser] = await tx
          .select({
            id: users.id,
            name: users.name,
            email: users.email,
            passwordHash: users.passwordHash,
          })
          .from(users)
          .where(eq(users.email, DEMO_USER.email))
          .limit(1);

        if (!racedUser) {
          throw new Error("Failed to resolve demo user after conflict.");
        }
        if (!(await isRecognizedDemoUser(racedUser))) {
          throw new SeedAccountCollisionError();
        }
        demoUserId = racedUser.id;
        demoUserEmail = racedUser.email;
      }
    }

    const insertedRows = await tx
      .insert(readings)
      .values(
        entries.map((entry) => ({
          userId: demoUserId,
          date: entry.date,
          slot: entry.slot,
          glucoseValue: entry.glucoseValue,
        }))
      )
      .onConflictDoNothing({
        target: [readings.userId, readings.date, readings.slot],
      })
      .returning({ id: readings.id });

    return {
      userId: demoUserId,
      email: demoUserEmail,
      userCreated,
      readingsTargeted: entries.length,
      readingsInserted: insertedRows.length,
      todayDate,
    };
  });
}

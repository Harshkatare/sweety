import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type { Pool } from "pg";
import {
  REQUIRED_TEST_DB_NAME,
  extractPostgresDatabaseName,
  loadRootEnv,
} from "../../src/config/env.js";
import {
  createDatabase,
  readings,
  users,
  type AppDatabase,
  type DatabaseClient,
  type NewReadingRow,
  type NewUserRow,
  type ReadingRow,
  type UserRow,
} from "../../src/db/index.js";

export const DESIGNATED_TEST_HOST = "127.0.0.1";
export const DESIGNATED_TEST_PORT = "5433";
export const MIGRATIONS_FOLDER = fileURLToPath(
  new URL("../../drizzle", import.meta.url)
);

export interface QueryableDatabaseClient {
  query: (sqlText: string) => Promise<{
    rows: Array<Record<string, unknown>>;
  }>;
}

export interface TestDatabaseContext extends DatabaseClient {
  readonly reset: () => Promise<void>;
}

/**
 * Validates that NODE_ENV is explicitly "test" and TEST_DATABASE_URL targets
 * the designated local sweety_test database without falling back to DATABASE_URL.
 */
export function validateTestDatabaseEnv(
  rawEnv: Record<string, string | undefined> = process.env
): string {
  if (rawEnv.NODE_ENV !== "test") {
    throw new Error(
      `Destructive test database operations require NODE_ENV=test (received "${String(rawEnv.NODE_ENV)}").`
    );
  }

  const testDatabaseUrl = rawEnv.TEST_DATABASE_URL?.trim();
  if (!testDatabaseUrl) {
    throw new Error(
      "TEST_DATABASE_URL is required in test mode and does not fall back to DATABASE_URL."
    );
  }

  const databaseUrl = rawEnv.DATABASE_URL?.trim();
  if (databaseUrl && testDatabaseUrl === databaseUrl) {
    throw new Error("TEST_DATABASE_URL must not match DATABASE_URL.");
  }

  let parsed: URL;
  try {
    parsed = new URL(testDatabaseUrl);
  } catch {
    throw new Error("TEST_DATABASE_URL must be a valid PostgreSQL connection URL.");
  }

  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error("TEST_DATABASE_URL must use the postgres:// or postgresql:// scheme.");
  }

  if (
    parsed.hostname !== DESIGNATED_TEST_HOST ||
    parsed.port !== DESIGNATED_TEST_PORT
  ) {
    throw new Error(
      `TEST_DATABASE_URL must target the designated local PostgreSQL instance (${DESIGNATED_TEST_HOST}:${DESIGNATED_TEST_PORT}).`
    );
  }

  const dbName = extractPostgresDatabaseName(testDatabaseUrl);
  if (dbName !== REQUIRED_TEST_DB_NAME) {
    throw new Error(
      `TEST_DATABASE_URL database name must be "${REQUIRED_TEST_DB_NAME}".`
    );
  }

  return testDatabaseUrl;
}

/**
 * Confirms on the active connection that PostgreSQL is attached to sweety_test.
 */
export async function verifyConnectedTestDatabase(
  client: QueryableDatabaseClient
): Promise<string> {
  const result = await client.query("SELECT current_database() AS database_name");
  const actualDatabase = result.rows[0]?.database_name;

  if (actualDatabase !== REQUIRED_TEST_DB_NAME) {
    throw new Error(
      `Refusing test database operation: connected database is "${String(actualDatabase)}", expected "${REQUIRED_TEST_DB_NAME}".`
    );
  }

  return actualDatabase;
}

/**
 * Truncates test tables on a single connection whose database identity has been verified.
 */
export async function resetTestDatabase(
  pool: Pool,
  rawEnv: Record<string, string | undefined> = process.env
): Promise<void> {
  validateTestDatabaseEnv(rawEnv);

  const client = await pool.connect();
  try {
    await verifyConnectedTestDatabase(client);
    await client.query("TRUNCATE TABLE readings, users RESTART IDENTITY CASCADE");
  } finally {
    client.release();
  }
}

/**
 * Opens a verified connection to sweety_test and ensures Drizzle migrations are applied.
 */
export async function createTestDatabase(
  rawEnv: Record<string, string | undefined> = process.env
): Promise<TestDatabaseContext> {
  loadRootEnv();
  const testDatabaseUrl = validateTestDatabaseEnv(rawEnv);
  const client = createDatabase(testDatabaseUrl);

  try {
    const conn = await client.pool.connect();
    try {
      await verifyConnectedTestDatabase(conn);
    } finally {
      conn.release();
    }

    await migrate(client.db, {
      migrationsFolder: path.resolve(MIGRATIONS_FOLDER),
    });
  } catch (error) {
    await client.close();
    const pgErr = getPgError(error);
    if (pgErr?.code === "3D000") {
      throw new Error(
        `Test database "${REQUIRED_TEST_DB_NAME}" does not exist. Run "pnpm --filter @sweety/backend db:migrate:test" first.`
      );
    }
    throw error;
  }

  return {
    ...client,
    reset: () => resetTestDatabase(client.pool, rawEnv),
  };
}

export async function insertTestUser(
  db: AppDatabase,
  overrides: Partial<NewUserRow> = {}
): Promise<UserRow> {
  const uniqueSuffix = randomUUID();
  const [created] = await db
    .insert(users)
    .values({
      name: overrides.name ?? "Test User",
      email: overrides.email ?? `user-${uniqueSuffix}@example.com`,
      passwordHash: overrides.passwordHash ?? "$2b$12$testplaceholderhashvalue000000000000000000000000000000",
    })
    .returning();

  if (!created) {
    throw new Error("Expected inserted test user row to be returned.");
  }

  return created;
}

export async function insertTestReading(
  db: AppDatabase,
  userId: string,
  overrides: Partial<Omit<NewReadingRow, "userId">> = {}
): Promise<ReadingRow> {
  const [created] = await db
    .insert(readings)
    .values({
      userId,
      date: overrides.date ?? "2026-10-15",
      slot: overrides.slot ?? "Morning (fasting)",
      glucoseValue: overrides.glucoseValue ?? 110,
    })
    .returning();

  if (!created) {
    throw new Error("Expected inserted test reading row to be returned.");
  }

  return created;
}

export function getPgError(
  error: unknown
): { code?: string; constraint?: string } | null {
  if (!error || typeof error !== "object") {
    return null;
  }

  const candidate =
    "cause" in error && error.cause && typeof error.cause === "object"
      ? error.cause
      : error;

  const code =
    "code" in candidate && typeof candidate.code === "string"
      ? candidate.code
      : undefined;
  const constraint =
    "constraint" in candidate && typeof candidate.constraint === "string"
      ? candidate.constraint
      : undefined;

  if (code === undefined && constraint === undefined) {
    return null;
  }

  return { code, constraint };
}

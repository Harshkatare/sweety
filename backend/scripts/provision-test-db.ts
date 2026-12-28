import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { REQUIRED_TEST_DB_NAME, loadRootEnv } from "../src/config/env.js";
import { createDatabase } from "../src/db/index.js";
import { createLogger } from "../src/lib/logger.js";
import {
  MIGRATIONS_FOLDER,
  validateTestDatabaseEnv,
  verifyConnectedTestDatabase,
} from "../tests/helpers/test-db.js";

async function ensureTestDatabaseExists(testDatabaseUrl: string): Promise<boolean> {
  const adminUrl = new URL(testDatabaseUrl);
  adminUrl.pathname = "/postgres";

  const adminClient = new Client({
    connectionString: adminUrl.toString(),
  });

  await adminClient.connect();
  try {
    const existing = await adminClient.query(
      "SELECT 1 FROM pg_database WHERE datname = $1",
      [REQUIRED_TEST_DB_NAME]
    );

    if (existing.rowCount === 0) {
      await adminClient.query(`CREATE DATABASE "${REQUIRED_TEST_DB_NAME}"`);
      return true;
    }

    return false;
  } finally {
    await adminClient.end();
  }
}

async function main(): Promise<void> {
  loadRootEnv();

  const testEnv: Record<string, string | undefined> = {
    ...process.env,
    NODE_ENV: "test",
  };
  const testDatabaseUrl = validateTestDatabaseEnv(testEnv);
  const created = await ensureTestDatabaseExists(testDatabaseUrl);

  const dbClient = createDatabase(testDatabaseUrl);
  try {
    const conn = await dbClient.pool.connect();
    try {
      await verifyConnectedTestDatabase(conn);
    } finally {
      conn.release();
    }

    await migrate(dbClient.db, {
      migrationsFolder: path.resolve(MIGRATIONS_FOLDER),
    });

    console.log(
      created
        ? `Provisioned "${REQUIRED_TEST_DB_NAME}" and applied Drizzle migrations.`
        : `Verified "${REQUIRED_TEST_DB_NAME}" and applied pending Drizzle migrations.`
    );
  } finally {
    await dbClient.close();
  }
}

const errorLogger = createLogger({
  level: "error",
  destination: process.stderr,
});

main().catch((error: unknown) => {
  errorLogger.error(
    { err: error, database: REQUIRED_TEST_DB_NAME },
    "Failed to provision or migrate test database"
  );
  process.exitCode = 1;
});

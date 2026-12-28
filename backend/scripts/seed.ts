import { loadRootEnv } from "../src/config/env.js";
import { createDatabase } from "../src/db/index.js";
import {
  DEMO_USER,
  resolveSafeSeedDatabaseTarget,
  seedDemoData,
} from "../src/db/seed.js";
import { createLogger } from "../src/lib/logger.js";

async function main(): Promise<void> {
  loadRootEnv();
  const { databaseUrl, databaseName } = resolveSafeSeedDatabaseTarget(
    process.env
  );

  const dbClient = createDatabase(databaseUrl);
  try {
    const result = await seedDemoData(dbClient.db, {
      expectedDatabaseName: databaseName,
    });

    console.log(
      [
        `Demo seed complete on "${databaseName}" for ${result.email} (IST date ${result.todayDate}).`,
        result.userCreated
          ? "Created demo account."
          : "Preserved existing demo account.",
        `Inserted ${result.readingsInserted} of ${result.readingsTargeted} reading(s).`,
        `Demo login password: ${DEMO_USER.password}`,
      ].join(" ")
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
  errorLogger.error({ err: error }, "Demo seed failed");
  process.exitCode = 1;
});

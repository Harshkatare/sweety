import { loadRootEnv } from "../src/config/env.js";
import { createDatabase } from "../src/db/index.js";
import {
  resolveAuthorizedRemoteSeedTarget,
  seedDemoData,
} from "../src/db/seed.js";
import { createLogger } from "../src/lib/logger.js";

async function main(): Promise<void> {
  loadRootEnv();
  const { databaseUrl, databaseName } = resolveAuthorizedRemoteSeedTarget(
    process.env
  );

  const dbClient = createDatabase(databaseUrl);
  try {
    const result = await seedDemoData(dbClient.db, {
      expectedDatabaseName: databaseName,
    });

    console.log(
      [
        `Remote demo seed complete on "${databaseName}" for ${result.email} (IST date ${result.todayDate}).`,
        result.userCreated
          ? "Created demo account."
          : "Preserved existing demo account.",
        `Inserted ${result.readingsInserted} of ${result.readingsTargeted} reading(s).`,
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
  errorLogger.error({ err: error }, "Remote demo seed failed");
  process.exitCode = 1;
});

import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";
import * as schema from "./schema.js";

export type AppSchema = typeof schema;

export type AppDatabase = NodePgDatabase<AppSchema> & {
  $client: Pool;
};

export interface DatabaseOptions {
  readonly max?: number;
  readonly idleTimeoutMillis?: number;
  readonly connectionTimeoutMillis?: number;
  readonly queryTimeoutMs?: number;
  readonly onPoolError?: (error: Error) => void;
  readonly poolFactory?: (config: PoolConfig) => Pool;
}

export interface DatabaseClient {
  readonly pool: Pool;
  readonly db: AppDatabase;
  verifyConnection: () => Promise<void>;
  close: () => Promise<void>;
}

type PoolState = "open" | "closing" | "closed";

/**
 * Creates a PostgreSQL pool and Drizzle client without opening connections on module import.
 */
export function createDatabase(
  connectionString: string,
  options: DatabaseOptions = {}
): DatabaseClient {
  if (!connectionString || connectionString.trim().length === 0) {
    throw new Error("A PostgreSQL connection string is required to initialize the database.");
  }

  const poolConfig: PoolConfig = {
    connectionString,
    max: options.max ?? 10,
    idleTimeoutMillis: options.idleTimeoutMillis ?? 30_000,
    connectionTimeoutMillis: options.connectionTimeoutMillis ?? 5_000,
    query_timeout: options.queryTimeoutMs ?? 5_000,
  };

  const pool = options.poolFactory
    ? options.poolFactory(poolConfig)
    : new Pool(poolConfig);

  pool.on("error", (error) => {
    options.onPoolError?.(error);
  });

  const db = drizzle(pool, { schema });

  let closingPromise: Promise<void> | null = null;
  let state: PoolState = "open";

  async function verifyConnection(): Promise<void> {
    if (state === "closing") {
      throw new Error("Database pool is shutting down.");
    }
    if (state === "closed") {
      throw new Error("Database pool has already been closed.");
    }
    await pool.query("SELECT 1");
  }

  function close(): Promise<void> {
    if (!closingPromise) {
      state = "closing";
      let endPromise: Promise<void>;
      try {
        endPromise = pool.end();
      } catch (error: unknown) {
        state = "closed";
        closingPromise = Promise.reject(error);
        return closingPromise;
      }

      // Share the settled promise so concurrent and later close calls fail or resolve identically.
      closingPromise = endPromise.then(
        () => {
          state = "closed";
        },
        (error: unknown) => {
          state = "closed";
          throw error;
        }
      );
    }
    return closingPromise;
  }

  return {
    pool,
    db,
    verifyConnection,
    close,
  };
}

export * from "./schema.js";

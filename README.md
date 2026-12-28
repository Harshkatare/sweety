# Sweety

Personal blood glucose diary built with TypeScript, Express, PostgreSQL, and Drizzle ORM.

## Local PostgreSQL and Migrations

1. Copy `.env.example` to `.env` and configure `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`, `DATABASE_URL`, `TEST_DATABASE_URL`, `JWT_SECRET`, and `CORS_ORIGIN`.
2. Start PostgreSQL 16.4 (`127.0.0.1:5433`):

   ```bash
   docker compose up -d
   ```

3. Apply Drizzle migrations to the development database (`sweety`):

   ```bash
   pnpm --filter @sweety/backend db:migrate
   ```

4. Provision (if missing) and migrate the isolated test database (`sweety_test`):

   ```bash
   pnpm --filter @sweety/backend db:migrate:test
   ```

   `db:migrate:test` validates `TEST_DATABASE_URL` against the local `127.0.0.1:5433` instance and database name `sweety_test` without falling back to `DATABASE_URL`, creates `sweety_test` if absent, and applies versioned migrations from `backend/drizzle/`.

5. After changing `backend/src/db/schema.ts`, generate a new migration rather than using schema push:

   ```bash
   pnpm --filter @sweety/backend db:generate
   ```

## Verification Commands

```bash
pnpm --filter @sweety/backend typecheck
pnpm --filter @sweety/backend typecheck:test
pnpm --filter @sweety/backend build
pnpm --filter @sweety/backend test
```

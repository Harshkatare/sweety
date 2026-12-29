# Sweety

Personal blood glucose diary and reporting web application built with TypeScript, React, Express, PostgreSQL, and Drizzle ORM.

## Live Demo

- **Production App**: https://sweety-two-umber.vercel.app
- **Demo Email**: `demo@sweety.example`
- **Demo Password**: `sweety-demo-2026`

The demo account (`Aarav Mehta (Demo)`) is pre-seeded with synthetic sample readings across the current and previous calendar months. You can also register a separate account on `/register` for an isolated personal diary.

## Application Showcase

All screenshots below show synthetic demo data from the seeded `Aarav Mehta (Demo)` account (`pnpm db:seed`), not real patient records.

![Sweety overview dashboard showing today's glucose trend and slot readings](screenshots/Dashboard-Today-Trend.jpg)
*Overview dashboard (`Today` trend view): daily summary cards, slot breakdown, and quick-report links.*

| Reading History | Month-to-Date Report | Login Page |
| --- | --- | --- |
| ![Paginated reading history table with date and slot filters](screenshots/Reading-History.PNG) | ![Month-to-date glucose report summary and trend chart](screenshots/Month-To-Date-Report.PNG) | ![Sign-in page with email and password form](screenshots/Login-Page.PNG) |

Additional views:

- [Overview dashboard (this month trend)](screenshots/Dashboard-Month-Trend.PNG) — `This Month` trend toggle plotting readings from December 1 through December 29, 2026.
- [Add reading dialog](screenshots/Add-Reading.PNG) — Modal form for adding a reading with date, slot, and `40`–`600 mg/dL` validation.
- [Daily report](screenshots/Daily-Report.PNG) — Selected day's summary cards, chronological slot list, and daily chart.
- [Previous month report](screenshots/Previous-Month-Report.PNG) — Prior calendar month summary (`November 2026`) and trend chart.

## Implemented Capabilities

- **Cookie-based authentication**: Registration, login, logout, session restore via `/api/auth/me`, cross-tab session synchronization, per-IP/per-account rate limiting, and origin validation for state-changing requests.
- **Glucose reading management**: Create, list, inspect, update, and delete readings using whole-number `mg/dL` values (`40`–`600`) across four chronological slots (`Morning (fasting)`, `After breakfast`, `After lunch`, `After dinner`), with server-side paginated history (10 per page by default) and `date`/`slot` filtering.
- **Validation and invariants**: Enforces required glucose values, integer range `40`–`600`, one reading per slot per user per day, maximum four readings per user per day, and no future dates in `Asia/Kolkata` (IST). Both application schemas and PostgreSQL constraints enforce ownership and uniqueness.
- **Overview dashboard and trends**: Daily summary cards (average, highest, lowest, reading count), interactive daily slot panel, reading create/edit/delete dialogs, quick-report links, and a Recharts trend view across `Today` (or selected day), `7 Days`, and `This Month`.
- **Reporting**:
  - **Daily** (`GET /api/reports/daily?date=YYYY-MM-DD`): chronological slot readings and daily summary for the selected date.
  - **Month-to-date** (`GET /api/reports/month-to-date?date=YYYY-MM-DD`): first day of the selected month through the selected date, inclusive.
  - **Previous month** (`GET /api/reports/previous-month?date=YYYY-MM-DD`): entire calendar month preceding the selected date's month (for example, selecting `2026-10-15` reports `2026-09-01` through `2026-09-30`; March in a leap year reports Feb `1`–`29`).
  - Averages are computed in PostgreSQL from individual readings and displayed to one decimal place (`—` / `null` when empty, count `0`).

## Technology Stack and Architecture

- **Frontend (`frontend/`)**: React 19, TypeScript, Vite 8, Tailwind CSS 4, React Router, TanStack Query, React Hook Form, Zod, Recharts, Lucide React, and Fetch (`credentials: "include"`). Deployed on **Vercel** (`vercel.json`) as a static SPA with client-side fallback routing to `/index.html` and same-origin `/api/:path*` rewrites.
- **Backend (`backend/`)**: Node.js, TypeScript, Express 5, Drizzle ORM, PostgreSQL, Zod, bcrypt, `jsonwebtoken`, Pino, `express-rate-limit`, Helmet, and CORS. Deployed on **Railway** (`https://sweetybackend-production.up.railway.app`, health check at `/health`).
- **Database**: **Neon PostgreSQL** in production (`postgresql://...` with versioned Drizzle SQL migrations); `postgres:16.4` via Docker Compose for local development and isolated integration tests.
- **Architecture**: Modular monolith separated into feature modules (`auth`, `readings`, `reports`) on the backend (`controller -> service -> Drizzle/PostgreSQL`) and feature directories (`auth`, `readings`, `reports`) on the frontend. Frontend requests use relative `/api/...` paths proxied by Vite in local development (`5174 -> 4000`), by Nginx in full-stack Docker Compose, and by Vercel rewrites in production (`https://sweety-two-umber.vercel.app/api/*` -> Railway), keeping `sweety_session` cookies same-origin and host-only (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/api`).
- **Implemented capabilities beyond the core flow**: Server-side paginated reading history (`page`/`limit`), monthly trend chart (`This Month` toggle and report trend charts), component/integration tests using React Testing Library and Vitest, and a full-stack Docker Compose setup ([compose.app.yml](compose.app.yml)).

## Prerequisites

- **Node.js**: 22+ (verified on Node `26.15.1`; Docker builds target `node:22-slim`)
- **pnpm**: `10.17.0` (`packageManager` in root `package.json`)
- **Docker & Docker Compose**: Docker Engine + Compose v2 (`postgres:16.4` database and optional full-stack containers)

## Fresh-Clone Setup

1. Clone the repository and install workspace dependencies:

   ```bash
   git clone https://github.com/Harshkatare/sweety.git
   cd sweety
   pnpm install --frozen-lockfile
   ```

2. Create `.env` from `.env.example`:

   ```bash
   cp .env.example .env
   ```

   Update `JWT_SECRET` (at least 32 non-whitespace characters) before running in `NODE_ENV=production` or using the full-stack Docker Compose overlay. If you change `POSTGRES_USER` or `POSTGRES_PASSWORD`, use characters that do not require URL percent-encoding when interpolated by Compose (`compose.app.yml`).

## Environment Configuration

All variables are read by the backend, migration/seed scripts, and Compose from the root `.env` file (or process environment). The frontend uses relative `/api` requests and requires no `VITE_*` variables.

| Variable | Required | Default / Example | Purpose |
| --- | --- | --- | --- |
| `POSTGRES_USER` | Compose | `sweety` | PostgreSQL container superuser/role name (avoid URL-reserved characters when using `compose.app.yml` interpolation) |
| `POSTGRES_PASSWORD` | Compose | `change_me` | PostgreSQL container password (avoid URL-reserved characters when using `compose.app.yml` interpolation; URL-encode reserved characters in standalone `DATABASE_URL` values) |
| `POSTGRES_DB` | Compose | `sweety` | PostgreSQL default database name |
| `NODE_ENV` | No | `development` | `development`, `test`, or `production` |
| `PORT` | No | `4000` | Backend HTTP port (`1`–`65535`) |
| `LOG_LEVEL` | No | `info` (`silent` in `test`) | Pino log level (`fatal`..`silent`) |
| `DATABASE_URL` | Dev / Prod / CLI | `postgresql://sweety:change_me@127.0.0.1:5433/sweety` | Primary PostgreSQL connection URL (percent-encode reserved password characters per RFC 3986; blocked from targeting `sweety_test`) |
| `TEST_DATABASE_URL` | Test / Test migrate | `postgresql://sweety:change_me@127.0.0.1:5433/sweety_test` | Isolated test database URL (`127.0.0.1:5433/sweety_test` only; must differ from `DATABASE_URL`) |
| `JWT_SECRET` | Server | 32+ non-whitespace chars | HMAC secret for signing session JWTs (must contain at least 32 non-whitespace characters; placeholder values `change_me` and `replace_with_a_long_random_secret_at_least_32_chars` are rejected when `NODE_ENV=production`) |
| `CORS_ORIGIN` | Server | `http://localhost:5174` | Comma-separated allowed `http`/`https` browser origins without paths or wildcards |
| `SWEETY_ALLOW_REMOTE_DEMO_SEED` | No | unset (`false`) | Must be explicitly set to `true` to permit `pnpm db:seed:remote` |

## PostgreSQL Setup and Migrations

1. Start PostgreSQL 16.4 (`127.0.0.1:5433`):

   ```bash
   docker compose up -d
   ```

2. Apply versioned Drizzle migrations to the development database:

   ```bash
   pnpm --filter @sweety/backend db:migrate
   ```

3. Provision (if missing) and migrate the isolated test database (`sweety_test`):

   ```bash
   pnpm --filter @sweety/backend db:migrate:test
   ```

4. After modifying `backend/src/db/schema.ts`, generate a SQL migration instead of pushing schema changes directly:

   ```bash
   pnpm --filter @sweety/backend db:generate
   ```

## Local Demo Seed

Populate the local development database with one synthetic demo account and sample readings spanning the previous calendar month, current month-to-date, and all four reading slots for today's IST date:

```bash
pnpm db:seed
```

- **Demo name**: `Aarav Mehta (Demo)`
- **Demo email**: `demo@sweety.example`
- **Demo password**: `sweety-demo-2026`

Safety and repeatability behavior:
- Additive and idempotent: existing or user-edited readings are preserved (`onConflictDoNothing`), and duplicate runs insert only missing slot/date entries.
- Account collision guard: refuses to modify an existing account at `demo@sweety.example` unless both the name and password match the expected demo user.
- Database target guard: `pnpm db:seed` rejects `NODE_ENV=production`, rejects query parameters/fragments, rejects non-local hosts (allows only `127.0.0.1`, `localhost`, `::1`), and verifies `pg` driver target parameters and transaction schema (`public`) before writing.
- Data in the demo account is synthetic and shared during evaluation; register a separate user account if you want isolated personal modifications.

## Running Locally (Native Development)

Start the backend API and frontend dev server in separate terminals:

```bash
# Terminal 1 — Backend API (http://127.0.0.1:4000, health check at /health)
pnpm dev:backend

# Terminal 2 — Frontend Vite dev server (http://localhost:5174, proxies /api -> 127.0.0.1:4000)
pnpm dev:frontend
```

## Verification Commands

### Backend

```bash
pnpm typecheck:backend
pnpm --filter @sweety/backend typecheck:test
pnpm test:backend
pnpm build:backend
```

Backend integration tests validate `TEST_DATABASE_URL` strictly against `127.0.0.1:5433/sweety_test`. Run `pnpm --filter @sweety/backend db:migrate:test` first.

### Frontend

```bash
pnpm typecheck:frontend
pnpm --filter @sweety/frontend typecheck:test
pnpm test:frontend
pnpm build:frontend
```

`pnpm test:frontend` runs the Vitest and React Testing Library unit and component integration suite (54 tests across 7 test files). `pnpm test:backend` runs the Vitest and Supertest unit and PostgreSQL integration suite.

## Full Application Docker Compose

A Compose overlay ([compose.app.yml](compose.app.yml)) adds `migrate`, `backend`, and `frontend` (Nginx) on top of [compose.yml](compose.yml) without altering the database-only workflow (`docker compose up -d`).

1. Ensure `.env` has `POSTGRES_USER`, `POSTGRES_PASSWORD` (without URL-reserved characters such as `@`, `:`, `/`, `?`, `#`, `%`, or whitespace because `compose.app.yml` performs raw variable interpolation into `DATABASE_URL`), `POSTGRES_DB`, `CORS_ORIGIN=http://localhost:5174`, and a non-placeholder `JWT_SECRET` containing at least 32 non-whitespace characters.
2. Build and start PostgreSQL, run migrations, and launch backend + frontend:

   ```bash
   docker compose -f compose.yml -f compose.app.yml up -d --build
   ```

   - Frontend + `/api` + `/health` proxy: `http://localhost:5174`
   - Backend container stays internal to the Compose network (`backend:4000`); PostgreSQL remains bound on `127.0.0.1:5433`.
   - Demo data is **not** seeded automatically on startup.

3. Explicitly seed the containerized database from the host (preserves all local seed safeguards):

   ```bash
   pnpm db:seed
   ```

4. Stop the application containers while preserving the `postgres_data` volume:

   ```bash
   docker compose -f compose.yml -f compose.app.yml down
   ```

## Authorized Remote Demo Provisioning

To provision synthetic demo data on an explicitly verified remote PostgreSQL deployment (such as Neon or Railway):

**Bash / zsh** (overrides apply only to this single command):

```bash
SWEETY_ALLOW_REMOTE_DEMO_SEED=true DATABASE_URL="postgresql://<user>:<password>@<host>/<db>?sslmode=require" pnpm db:seed:remote
```

**Windows PowerShell** (clears both temporary session overrides afterward, even if seeding fails):

```powershell
try {
  $env:SWEETY_ALLOW_REMOTE_DEMO_SEED = "true"
  $env:DATABASE_URL = "postgresql://<user>:<password>@<host>/<db>?sslmode=require"
  pnpm db:seed:remote
} finally {
  Remove-Item Env:SWEETY_ALLOW_REMOTE_DEMO_SEED, Env:DATABASE_URL -ErrorAction SilentlyContinue
}
```

If you set `$env:SWEETY_ALLOW_REMOTE_DEMO_SEED` or `$env:DATABASE_URL` interactively outside `try` / `finally`, clear them immediately afterward with `Remove-Item Env:SWEETY_ALLOW_REMOTE_DEMO_SEED, Env:DATABASE_URL` (or `unset SWEETY_ALLOW_REMOTE_DEMO_SEED DATABASE_URL` in Bash) so your shell falls back to `.env` defaults without leaving remote credentials or authorization flags in the session.

- Remote seeding is never automatic during server startup, migrations, or deployment.
- Without `SWEETY_ALLOW_REMOTE_DEMO_SEED=true`, `pnpm db:seed:remote` exits without connecting.
- Only validated TLS query parameters are permitted (`sslmode` in `require`, `verify-ca`, `verify-full`, and optional `channel_binding=require`). Unsafe parameters (`host`, `port`, `database`, `options`, `search_path`, `uselibpqcompat`) and weakened TLS modes (`disable`, `allow`, `prefer`, `no-verify`) are rejected.
- Account collision checks and reading preservation apply identically to remote runs. Remote CLI output never prints database URLs or passwords.

## API Overview

All `/api/*` routes set `Cache-Control: no-store`. Authenticated endpoints read the `sweety_session` HttpOnly cookie (`Path=/api`, `SameSite=Lax`, `Secure` when `NODE_ENV=production`). Error responses use `{ error: { code, message, field?, requestId? } }`.

- `GET /health` — Backend and database connectivity check (`200` / `503`)
- `POST /api/auth/register` — Create user account and set session cookie (`201`)
- `POST /api/auth/login` — Authenticate and set session cookie (`200`)
- `POST /api/auth/logout` — Clear session cookie (`204`)
- `GET /api/auth/me` — Return authenticated user profile (`200`)
- `POST /api/readings` — Create reading for date, slot, and integer `glucoseValue` (`201`)
- `GET /api/readings` — List authenticated user's readings ordered by date descending, slot ascending (`200`). Supports optional `date=YYYY-MM-DD` and `slot` filters. When `page` and `limit` are omitted, returns `{ readings }` (used by overview and report trend charts). When `page` and/or `limit` are provided (`page >= 1` default `1`, `1 <= limit <= 100` default `10`), returns `{ readings, pagination: { page, limit, total, totalPages } }` using PostgreSQL `LIMIT`/`OFFSET` inside a read-only `REPEATABLE READ` snapshot.
- `GET /api/readings/:id` — Fetch single owned reading (`200` / `404`)
- `PATCH /api/readings/:id` — Update owned reading `date`, `slot`, or `glucoseValue` (`200`)
- `DELETE /api/readings/:id` — Delete owned reading (`204`)
- `GET /api/reports/daily?date=YYYY-MM-DD` — Selected day's readings and summary (`200`)
- `GET /api/reports/month-to-date?date=YYYY-MM-DD` — Month start through selected date summary (`200`)
- `GET /api/reports/previous-month?date=YYYY-MM-DD` — Previous calendar month summary (`200`)

## Notes: Assumptions, Limitations, and Future Improvements

### Design Decisions and Known Limitations

- **Calendar model**: All reading dates and report ranges use `Asia/Kolkata` (IST) calendar dates without time-of-day or per-user timezone settings.
- **No medical classification**: The `40`–`600 mg/dL` validation rule checks numeric input bounds only; the application does not classify readings or provide clinical recommendations.
- **Stateless JWT sessions**: Session tokens last 24 hours; logout clears the browser cookie, and cross-tab sync reconciles cookie changes across open tabs, without server-side refresh-token rotation or revocation lists.
- **Single-instance and shared-proxy rate limiting**: Auth throttling (`express-rate-limit`) uses an in-memory store local to the backend process, and Express `trust proxy` is not enabled (`false`). Behind Vercel and Railway reverse proxies, IP-based limiters (`registerIpLimiter` and `loginIpLimiter`) key on the upstream proxy peer IP rather than individual client IPs.
- **Exact origin matching**: `CORS_ORIGIN` accepts exact comma-separated `http`/`https` origins (no wildcards), so per-branch preview URLs fail origin validation unless explicitly listed.
- **Unpaginated trend chart queries**: Reading History uses server-side pagination (`page` / `limit`), while Overview and Reports trend charts still call unpaginated `GET /api/readings` so multi-day charts plot the full period rather than one history page.
- **Responsive layout**: Core workflows work across desktop and mobile viewports, though narrow-viewport spacing, table density, and chart sizing have room for further refinement.
- **Trailing-slash `/api/` edge path**: On Vercel, `/api` and `/api/<unknown>` proxy to Railway and return JSON `404` responses, whereas bare `/api/` with a trailing slash hits Vercel's `NOT_FOUND` text handler (no frontend route calls `/api/`).
- **Browser vs. `curl` with `Secure` cookies over `http://localhost`**: In full-stack Docker Compose (`NODE_ENV=production`), `sweety_session` sets `Secure`. Modern browsers treat `http://localhost` as a trustworthy origin and retain the cookie, while plain HTTP clients like `curl` omit `Secure` cookies unless routed through HTTPS.

### Potential Future Improvements

- Add configurable user timezone support or exact reading timestamps.
- Configure Express `trust proxy` appropriately and back rate limiting with a shared store (e.g., Redis) for multi-instance or proxied deployments.
- Add an authenticated account-deletion endpoint and refine responsive layout polish on small screens.

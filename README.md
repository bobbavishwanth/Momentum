# Momentum

Personal productivity workspace. Phases 1–6 are implemented for local SQLite use: authentication, projects and tasks, Today/Inbox/Upcoming/All tasks, day/week calendar with linked time blocks, recurring tasks, time-zone preferences, persistent focus/break timers, numeric goals and milestones, scheduled habits with daily check-ins, and weekly/monthly insights from recorded activity. See the Phase 6 verification limits below.

## Local development (no Docker)

Requirements: Python 3.12+ (tested with 3.14), Node.js 22+, npm.

Terminal 1, from the project root:

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Terminal 2:

```bash
cd frontend
npm ci
npm run dev
```

Open **http://localhost:3000** (use localhost rather than 127.0.0.1, to match the allowed request origin). Register with a password of at least 12 characters. The default local database is `backend/data/momentum.db`. It initializes automatically on backend startup.

- API health: http://127.0.0.1:8000/api/v1/health
- Interactive API docs: http://127.0.0.1:8000/docs

The frontend proxies same-origin API requests to FastAPI. For a non-default backend URL, set `API_URL` before starting Next.js. For another browser origin, set `PUBLIC_ORIGIN` before starting FastAPI.

## PostgreSQL with Docker Compose

Docker and Compose are required. Copy `.env.example` to `.env`, choose a local database password (URL-safe characters for the Compose URL), then run:

```bash
docker compose up --build
```

The database uses a persistent named volume. PostgreSQL is optional for local development; the adapter and migration are included, but Docker/PostgreSQL execution has not yet been verified in the development environment.

## Tests

```bash
cd backend
source .venv/bin/activate
python -m unittest discover -s tests -v
cd ../frontend
npm test
npm run typecheck
npm run build
```

The backend integration tests use the actual FastAPI ASGI interface and a temporary SQLite database. It does not require a running PostgreSQL server or a network port.

## Architecture

```
frontend/      Next.js, TypeScript, custom responsive CSS
backend/       FastAPI, DB-API adapter, authentication module
  migrations/  Versioned SQL, applied on startup
  tests/       Integration tests for auth, tasks, planning, execution and insights
docs/          Implementation roadmap
compose.yaml   PostgreSQL + backend + frontend deployment scaffold
```

Read [the implementation roadmap](docs/implementation-plan.md) and [Phase 6 release checks](docs/phase-6-status.md). For an existing Phase 2–5 installation, follow [UPGRADE.md](UPGRADE.md).

Optional integration smoke: install httpx and playwright in a test environment, install a Chromium browser, run the production build, and execute `python tests/browser_smoke.py` from the project root. Use `MOMENTUM_HTTP_ONLY=1` to skip the browser and exercise the live HTTP path only. The smoke uses a temporary database and must have ports 3000 and 8000 available.

This is a development foundation. Do not deploy it publicly before implementing login throttling, HTTPS, account recovery, and other release safeguards.

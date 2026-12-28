# Phase 6 release checks · 26 December 2026

This release targets local SQLite use. It adds no migrations. Keep the existing database and environment settings when upgrading.

## Verified

- Installed backend dependencies into a fresh Python 3.14 environment and installed the frontend with Node 22 and npm ci from cached packages in an empty directory. Restored missing registry URLs and integrity hashes in the lockfile.
- All 13 backend tests passed on temporary SQLite databases. These exercise sign-in, session persistence, isolation between accounts, task and project changes, recurrence, calendar, timers, goals, habits, reports, upgrades and production settings.
- All 15 frontend tests and standalone type checking passed. The optimized Next.js build passed with MOMENTUM_WORKER_THREADS=1. This optional mode keeps type checking enabled when a sandbox prevents Next from reading TypeScript subprocess output.
- Checked the existing live Today screen on desktop and at 390 × 844. The closed drawer disappears from keyboard navigation. Opening it focuses Close navigation. Escape returns focus to Open navigation. The task editor focuses Task title and restores focus to Add task on Escape. No tasks were saved during the check.

## Before hosting

Set APP_ENV=production and PUBLIC_ORIGIN to the exact external HTTPS origin without a path. Set a positive SESSION_HOURS and a private database URL. Production disables API documentation and sets Secure cookies. API responses use private, no-store. Validation errors omit rejected input. Both app containers use non-root users.

Keep backend ports private. Terminate TLS at a trusted reverse proxy, preserve the original Origin header, and configure request limits and authentication throttling. Configure recovery and email verification, private backups, a tested restore procedure, monitoring and redacted logs. Review dependencies and deployment settings before exposing the app.

## Remaining verification

The sandbox denied socket creation, so the full disposable HTTP and Playwright suite could not run here. The existing development preview was available separately. Docker and PostgreSQL were unavailable. Neither hosted deployment nor a full accessibility audit has been verified.

To reproduce the browser checks on a test machine, stop both development servers, leave ports 3000 and 8000 free and use the default local API URL. From the project root after installation:

```bash
source backend/.venv/bin/activate
python -m pip install httpx playwright
python -m playwright install chromium
(cd frontend && npm run build)
python tests/browser_smoke.py
```

The harness creates temporary accounts and a temporary database. Run Docker Compose separately with a disposable database before adopting PostgreSQL.

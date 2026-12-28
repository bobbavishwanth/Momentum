# Momentum — implementation plan

Build in vertical slices; each phase includes schema, API, UI, tests and a manual acceptance check. Do not add AI or integrations before the MVP works.

| Phase | Deliverables | Acceptance criteria |
|---|---|---|
| 1 · Foundation | Responsive shell, light/dark theme, auth, database migrations, dev setup, health endpoint | Register, sign in, refresh, sign out; restart retains account/session; API validation and cookie security tested |
| 2 · Task core | Projects, task model, CRUD, priorities, planned/due dates, single-level subtasks, Inbox/Today/Upcoming | Tasks and projects persist and all filtered views reflect the same records; authorization boundaries tested |
| 3 · Planning | Recurrence and calendar time blocks, date/time-zone handling, deadline indicators | No duplicate occurrences, correct local dates, create/move/delete a time block |
| 4 · Execution | Persistent focus timer, goals, habits and completion logs | Timer restores after refresh; goals and habits persist; one active session per user |
| 5 · Insights | Weekly/monthly aggregations, project focus time, planned vs recorded time, habit adherence | Reports reconcile to underlying records |
| 6 · Release | End-to-end checks, mobile/accessibility refinement, production configuration, documentation | Fresh installation runs; core workflows verified; no data leaks between user accounts |

## Current status

Phases 1–6 are implemented for local SQLite use. See [Phase 6 checks and remaining deployment work](phase-6-status.md). The next design pass is separate from this release.

## Phase 1 scope

- Next.js and TypeScript frontend; FastAPI backend.
- User creation and login with a password, hashed using scrypt; secure random session tokens stored as hashes.
- HttpOnly SameSite cookie, origin and custom-header checks for state changes.
- SQLite local database and PostgreSQL deployment adapter, with versioned SQL migrations.
- Real account page, session state, a persistent browser theme and navigable workspace layout.
- Future task, calendar, focus, habit, goal and analytics modules clearly marked as not implemented.
- Auth lifecycle integration test, including invalid credentials, duplicate account, logout and expiry.

Initial plan selected SQLAlchemy, Alembic, Argon2, Tailwind and shadcn/ui. This phase deliberately uses a small DB-API adapter, portable SQL migrations, standard-library scrypt and custom CSS because required packages were unavailable or to minimize dependencies. Re-assess ORM and UI libraries before Phase 2; keep API and UI contracts stable.

Before public deployment add rate limiting, email verification/recovery, HTTPS, backups, operational logs and deployment security review. This foundation is for development, not a release-ready hosted service.

## Post-completion reminder — explicitly requested

- [ ] When all six phases are verified complete, remind Vishwanth to update/refine the frontend UI/UX: visual design, component consistency, responsive layouts, accessibility, and interaction polish.
- This is a reminder after the six-phase MVP, not permission to redesign the frontend before then. Include this reminder prominently in the Phase 6 completion response.

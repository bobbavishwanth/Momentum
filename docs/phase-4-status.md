# Phase 4 — Execution

Phase 4 adds the Focus, Goals and Habits workspaces, plus daily focus and habit panels in Today. It uses the same FastAPI application, Next.js app and database.

## Focus
- Start a configurable focus or break session (defaults 25/5 minutes), pause, resume or stop.
- Persist timer preferences and sessions on the server. Elapsed seconds exclude pauses and are capped at the chosen duration. Expired sessions are finalized on the next request at their calculated end time; no browser or background worker is required.
- Enforce one active session per account through transactional locking and a partial unique index. Refresh and process restart restore the session.
- Optionally associate focus with an existing task/project. Task/project name snapshots remain in completed history after a linked entity is deleted.
- Display the most recent 100 finished sessions. Today's total counts all focus sessions that ended on the local date, including early stops; breaks are excluded. This is recorded timer time, not proof of concentration. Exact interval-splitting for analytics is Phase 5 work.
- Breaks are started manually. No background alarm, notification or automatic next session is included.

## Goals
- Create/edit/archive/restore/delete goals with baseline, current numeric value, increasing target, unit, target date and description. Progress is computed from the baseline and is clamped for display. Reaching or exceeding the target marks the goal reached; changing the current value can reopen it.
- Create/edit/check off milestones in the goal editor, and link existing tasks through a many-to-many relationship. Goal/task progress is shown separately; completing a task does not automatically modify the numeric target. Deleting a goal does not delete tasks.
- Numeric progress is entered manually and stores the current value, not a time series. Archived goals must be restored before editing.

## Habits
- Create daily or custom weekday habits, edit schedule/start date, archive/restore, and delete.
- Check in or undo a check-in for the current user-local date only. The server validates the day and schedule, and a unique key prevents duplicates even when toggled repeatedly.
- Show 14-day history, total check-ins and consecutive scheduled-day streak. Unscheduled days do not break the streak; an unchecked current scheduled day does not break it until the day ends.
- Existing check-ins are retained when editing the schedule. Historical scheduled markers and streaks use the current schedule (not versioned schedule history). Archived habits cannot be edited or checked in until restored.
- A local date rollover is refreshed automatically by polling and when the page becomes visible.

## Validation
- All 8 backend integration tests (including prior phases) passed, with real ASGI routes and temporary SQLite databases. Tests cover authorization, CSRF, timer preferences, expiry, stop/pause/resume, restart recovery, concurrent start rejection, recurrence concurrency, goal links/deletion, numeric validation, local-date check-in, duplicate prevention, streaks and Phase 2/3 upgrades.
- All 12 frontend tests, TypeScript and Next.js production build passed.
- Production HTTP smoke through actual Next.js proxy and FastAPI passed with a disposable account/database: registration, timezone, recurrence, block, goal progress, habit check-in, timer lifecycle and page routes.
- Live browser inspection verified Today, Focus, Goals and Habits, goal editor and custom weekday habit controls without adding data to the live account. It revealed a browser IANA alias mismatch (Asia/Calcutta vs Asia/Kolkata); canonical alias resolution was added centrally and the live app then loaded successfully.
- The isolated browser preview on an alternate port could not connect from the in-app browser. All writes were tested via HTTP/API rather than through the real user's browser. A complete click-through using the optional Playwright harness and populated desktop/mobile visual review remains a release check.
- The actual local SQLite database reports all four migrations applied, integrity OK, no foreign-key violations, and all original users, projects and tasks present compared with the pre-Phase-3 backup.
- PostgreSQL integration remains unverified; local development uses SQLite.

## Next: Phase 5
Build an insights dashboard based on persisted tasks, time blocks, focus sessions, goals and check-ins, with weekly/monthly ranges and reconciled totals. Review metric definitions and distinguish scheduled time from recorded timer time.

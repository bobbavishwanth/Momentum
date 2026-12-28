# Phase 5 — Insights

**Status:** implemented and verified for the local SQLite MVP on December 26, 2026. Phase 6 (release checks, installation, accessibility, deployment hardening) remains.

## Delivered

- Authenticated `GET /api/v1/insights?period=week|month&anchor=YYYY-MM-DD&timezone=...`, with local Monday–Sunday weeks or calendar months, daily series and reconciled totals.
- Insights workspace with period navigation, refresh, four summary metrics, daily time and task activity charts, project focus breakdown, habit adherence, current goal progress and expandable daily records.
- Migration 005 adds focus segments and report indexes. Closed running intervals are recorded atomically during pause, stop and automatic expiry so new focus time can be assigned to the correct local dates. The original session history remains intact.

## Metric definitions and limits

- Scheduled time is the summed duration of overlapping portions of current calendar blocks in the period, including future blocks and any overlapping blocks counted independently. Recorded focus is elapsed running time in finalized focus sessions, not break time or pauses. An active session contributes after finalization. These measurements are not task-by-task estimates or a productivity score.
- Older continuous focus sessions are assigned by their actual interval when duration matches; previously untracked running time from older paused sessions is attributed to the end date and identified separately as legacy focus time. No historical intervals are invented.
- Task activity counts retained top-level records (including archived tasks). Completion uses the current completed timestamp and status. Deleted records and previous completion events for reopened tasks cannot be reconstructed.
- Habit adherence uses current unarchived habit schedules, after the later of creation and configured start, through today or the report period end, whichever is earlier. Schedule changes are not historical revisions; future check-ins are excluded.
- Current goals are a snapshot, not a historical or date-filtered series.
- Project attribution uses existing IDs or saved deleted-project names; unassigned time is separate. Project totals match the focus total. Day boundaries respect the selected IANA timezone and daylight-saving changes.

## Verification

- 11 backend integration/unit tests passed, covering database upgrades, timezone boundaries (including skipped and repeated local times), isolation, historical-session attribution, exclusion of breaks/pauses, task/habit/goal calculations and daily/project reconciliation.
- 15 frontend tests passed; TypeScript typecheck and optimized Next.js production build passed.
- Production HTTP smoke passed against disposable servers/database: registration, preferences, recurrence deduplication, linked calendar block, goal progress, habit check-in, focus lifecycle, week/month insights through the frontend proxy and page routes.
- Existing local database: all five migrations applied, SQLite quick check OK, no foreign-key violations, all pre-existing IDs for users, projects, tasks, recurrence rules, time blocks, focus sessions, goals and habits preserved. Backup stored separately from release source.
- Live browser: opened Insights without changing account records; verified the task chart and totals, empty states, month/previous month/current month/week navigation and daily records table. The account contained a completed task; populated focus/habit/goal calculations were verified using disposable API fixtures, not by modifying the live account.
- PostgreSQL runtime and a full cross-device/keyboard accessibility audit have not been performed. The optional full Playwright automation was not run because its Python dependency is unavailable; the browser checks above were performed manually through the actual application.

## Next

Follow Phase 6 in the implementation roadmap. Do not present Momentum as ready for public deployment before release safeguards are verified. Once all six phases are complete, remind Vishwanth to upgrade frontend design and interaction polish (explicit checklist in the roadmap).

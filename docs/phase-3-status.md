# Phase 3 — Calendar, recurrence and time zones

## Implemented
- Day and Monday-start week calendars with date navigation, Today shortcut, clickable hours and a current-time line.
- Create, edit, move, resize (by changing start/end), and delete saved time blocks, optionally linked to a top-level task. Deleting the block keeps the task; deleting the task detaches but preserves the block.
- Planned tasks/deadlines shown above each day; selecting a task opens a prefilled block editor. Project colors carry through to linked blocks.
- Overlapping blocks are displayed in separate lanes. The form warns of overlap with blocks in the current loaded calendar range but allows it. Cross-midnight blocks appear on both days.
- Today dashboard displays its actual schedule and deadline labels; new Recurring page manages templates.
- Daily, weekly (start-date weekday), and custom-weekday recurrence, optionally ending on a date, with planned occurrence dates and optional same-day deadlines. Priority, description, estimate, project, pause, resume, edit and delete.
- An idempotent, authenticated generator materializes a rolling seven-day window. The durable occurrence ledger prevents duplicates, including after a generated task is deleted. No worker/cron required.
- Persisted user IANA time zone, falling back to the browser zone until saved; calendar times stored as UTC instants and task due/planned dates remain local dates. Nonexistent DST time inputs are rejected without crashing the editor. New repeated wall times resolve to the earlier instant; editing an unchanged wall time preserves the saved instant. Skipped midnight and skipped dates are handled. Legacy IANA browser aliases are resolved to canonical zones.
- Transactional additive DB migration, and data isolation for recurring rules and time blocks.

## Intentional choices and boundaries
- Calendar move/resize is done in the edit form; drag and drop and external calendar synchronization are outside Phase 3.
- Calendar displays actual time blocks and tasks planned/due on the date; a planned date alone does not create a time block.
- Recurrence creates only dates from "today" through six days ahead, not an unlimited backlog. Pausing or changing a template affects newly generated occurrences only, and existing generated instances remain unchanged. Deleting a rule preserves generated tasks. An archived project suppresses new occurrences until restored.
- Time blocks may overlap (with a warning in the visible range) and may cross midnight, but cannot last more than 24 elapsed hours.
- DST day arithmetic and UTC conversion are tested; the wall-clock grid is a 24-hour visual representation, so repeated local hours are not shown as separate physical hours.
- Deadline indicators are in-app only.
- Production deployment and PostgreSQL integration remain release work.

## Verification
- Five Phase 3 backend integration tests cover authentication, Phase 2 CRUD, Phase 3 recurrence/calendar/settings, ownership, concurrent recurrence generation, date validation, archive/delete semantics, and upgrading a populated Phase 2 SQLite schema.
- Nine Phase 3 frontend unit tests cover local-date task grouping, ordering, date conversion, DST, weekly boundaries, skipped and repeated hours/dates, and overlapping/overnight calendar blocks.
- TypeScript and Next.js production build passed again after installation in the local workspace.
- The production HTTP smoke test passed (real Next.js proxy, registration, preferences, recurring generation and deduplication, linked block, and page routes). An optional disposable Playwright UI smoke harness is in `tests/browser_smoke.py`. The full disposable Playwright UI walkthrough is not verified; the normal local app address was reachable during Phase 4 read-only UI inspection.

## Phase 4 gate
Try a daily rule and a selected-weekday rule, pause and resume, check the next seven days in Upcoming, schedule a linked block from Calendar, edit it and refresh. Then proceed to the persistent focus timer, habits and goals.

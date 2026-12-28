# Phase 2 — Projects and tasks

## Implemented
- Add, edit, complete, reopen, archive, restore and delete tasks.
- Four priority levels, three task statuses, distinct planned date and due date, optional estimated duration and description.
- One-level subtasks, independently completable; inherit project and schedule from parent.
- Create, edit, archive, restore, delete and color-code projects, with completion progress. Deleting a project unassigns but preserves all tasks.
- Today (overdue, carryover, today's work, completed today), Inbox (unassigned, unscheduled), Upcoming (next future planned/due date), All tasks (including archive), and project-specific views.
- Search and priority/status filters, accessible modal forms, confirmation on permanent deletion.
- Additive, versioned migration for the existing database. No previous tables or user data are removed.
- API authorization for all project and task operations, including project and parent ownership; CSRF checks on writes.

## MVP decisions
- Task views are derived from the signed-in user's task list on the client, with local calendar dates. This is appropriate for the personal MVP; server-side paging and time-zone aware aggregates can be added later.
- Subtasks have independent status and estimate but no independent planned or due date. Completing a parent does not automatically complete children.
- Archiving a parent archives its unarchived children; restoring it restores only children archived in the same operation. Project archive prevents new assignments but existing tasks remain accessible.
- Phase 2 adds an All tasks view so archived, completed and unscheduled tasks stay discoverable.
- Recurrence, calendar blocks and persistent per-user time-zone settings are Phase 3/4 work.

## Verified
- Backend ASGI integration suite: account lifecycle plus project/task lifecycle, status changes, ownership isolation, validation, subtask restrictions, archive/restore, project deletion preserving tasks, and persistence after restart.
- Frontend unit checks for date-based task inclusion, completion dates, upcoming dates and priority sorting.
- TypeScript type check.
- Live browser: existing signed-in Today dashboard and Projects page loaded successfully; both creation forms were opened, checked and canceled without adding or changing real user data.
- Full browser CRUD workflow with real user data and PostgreSQL deployment have not been exercised. CRUD was tested against a disposable SQLite database.

## Phase 3 gate
Use the application for a few real tasks first. Verify creating one planned task and one project in the UI, move a task into a project, mark it complete/reopen it, refresh the page, and inspect Inbox, Today, Upcoming and All tasks. Then implement recurring tasks, time blocks and calendar.

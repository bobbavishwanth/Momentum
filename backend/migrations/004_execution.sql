CREATE TABLE IF NOT EXISTS focus_preferences (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    focus_minutes INTEGER NOT NULL CHECK(focus_minutes BETWEEN 1 AND 180),
    break_minutes INTEGER NOT NULL CHECK(break_minutes BETWEEN 1 AND 60)
);
CREATE TABLE IF NOT EXISTS focus_sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    task_title TEXT,
    project_name TEXT,
    kind TEXT NOT NULL CHECK(kind IN ('focus','break')),
    status TEXT NOT NULL CHECK(status IN ('running','paused','completed','stopped')),
    target_seconds INTEGER NOT NULL CHECK(target_seconds BETWEEN 60 AND 10800),
    elapsed_seconds INTEGER NOT NULL DEFAULT 0 CHECK(elapsed_seconds >= 0 AND elapsed_seconds <= target_seconds),
    started_at TEXT NOT NULL,
    active_started_at TEXT,
    ended_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS focus_one_active_idx ON focus_sessions(user_id) WHERE status IN ('running','paused');
CREATE INDEX IF NOT EXISTS focus_user_history_idx ON focus_sessions(user_id,started_at);
CREATE TABLE IF NOT EXISTS goals (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    unit TEXT NOT NULL,
    baseline DOUBLE PRECISION NOT NULL,
    current_value DOUBLE PRECISION NOT NULL,
    target DOUBLE PRECISION NOT NULL CHECK(target > baseline),
    target_date TEXT,
    milestones TEXT NOT NULL DEFAULT '[]',
    archived_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(id,user_id)
);
CREATE TABLE IF NOT EXISTS goal_tasks (
    goal_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    PRIMARY KEY(goal_id,task_id),
    FOREIGN KEY(goal_id,user_id) REFERENCES goals(id,user_id) ON DELETE CASCADE,
    FOREIGN KEY(task_id,user_id) REFERENCES tasks(id,user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS goals_owner_idx ON goals(user_id,archived_at);
CREATE TABLE IF NOT EXISTS habits (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    frequency TEXT NOT NULL CHECK(frequency IN ('daily','weekdays')),
    weekdays TEXT NOT NULL DEFAULT '[]',
    start_date TEXT NOT NULL,
    archived_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(id,user_id)
);
CREATE TABLE IF NOT EXISTS habit_checkins (
    habit_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    local_date TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY(habit_id,local_date),
    FOREIGN KEY(habit_id,user_id) REFERENCES habits(id,user_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS habits_owner_idx ON habits(user_id,archived_at);

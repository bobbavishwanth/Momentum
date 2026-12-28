CREATE TABLE IF NOT EXISTS user_settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    timezone TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS recurrence_rules (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL CHECK (priority IN ('none','low','medium','high')),
    project_id TEXT,
    estimated_minutes INTEGER CHECK (estimated_minutes IS NULL OR estimated_minutes BETWEEN 1 AND 1440),
    frequency TEXT NOT NULL CHECK (frequency IN ('daily','weekly','weekdays')),
    weekdays TEXT NOT NULL DEFAULT '[]',
    start_date TEXT NOT NULL,
    end_date TEXT,
    due_on_occurrence INTEGER NOT NULL DEFAULT 0 CHECK (due_on_occurrence IN (0,1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE(id,user_id),
    FOREIGN KEY(project_id,user_id) REFERENCES projects(id,user_id)
);
CREATE TABLE IF NOT EXISTS recurrence_occurrences (
    rule_id TEXT NOT NULL REFERENCES recurrence_rules(id) ON DELETE CASCADE,
    occurrence_date TEXT NOT NULL,
    PRIMARY KEY (rule_id,occurrence_date)
);
ALTER TABLE tasks ADD COLUMN recurrence_id TEXT REFERENCES recurrence_rules(id) ON DELETE SET NULL;
ALTER TABLE tasks ADD COLUMN occurrence_date TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS tasks_recurrence_occurrence_idx ON tasks(recurrence_id,occurrence_date);
CREATE INDEX IF NOT EXISTS recurrence_rules_owner_idx ON recurrence_rules(user_id,active);
CREATE TABLE IF NOT EXISTS time_blocks (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (end_at > start_at)
);
CREATE INDEX IF NOT EXISTS time_blocks_owner_range_idx ON time_blocks(user_id,start_at,end_at);

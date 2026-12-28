CREATE TABLE focus_preferences_new (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    focus_seconds INTEGER NOT NULL CHECK(focus_seconds BETWEEN 1 AND 35999999),
    break_minutes INTEGER NOT NULL CHECK(break_minutes BETWEEN 1 AND 60)
);
INSERT INTO focus_preferences_new SELECT user_id,focus_minutes*60,break_minutes FROM focus_preferences;
DROP TABLE focus_preferences;
ALTER TABLE focus_preferences_new RENAME TO focus_preferences;

CREATE TABLE focus_sessions_new (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
    project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
    task_title TEXT,
    project_name TEXT,
    kind TEXT NOT NULL CHECK(kind IN ('focus','break')),
    status TEXT NOT NULL CHECK(status IN ('running','paused','completed','stopped')),
    target_seconds INTEGER NOT NULL CHECK(target_seconds BETWEEN 1 AND 35999999),
    elapsed_seconds INTEGER NOT NULL DEFAULT 0 CHECK(elapsed_seconds >= 0 AND elapsed_seconds <= target_seconds),
    started_at TEXT NOT NULL,
    active_started_at TEXT,
    ended_at TEXT
);
INSERT INTO focus_sessions_new SELECT * FROM focus_sessions;
CREATE TEMP TABLE saved_segments AS SELECT * FROM focus_segments;
DROP TABLE focus_segments;
DROP TABLE focus_sessions;
ALTER TABLE focus_sessions_new RENAME TO focus_sessions;
CREATE UNIQUE INDEX IF NOT EXISTS focus_one_active_idx ON focus_sessions(user_id) WHERE status IN ('running','paused');
CREATE INDEX IF NOT EXISTS focus_user_history_idx ON focus_sessions(user_id,started_at);
CREATE TABLE IF NOT EXISTS focus_segments (
    id TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES focus_sessions(id) ON DELETE CASCADE,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    elapsed_seconds INTEGER NOT NULL CHECK(elapsed_seconds > 0),
    CHECK(end_at > start_at)
);
CREATE INDEX IF NOT EXISTS focus_segments_session_idx ON focus_segments(session_id,start_at);
CREATE INDEX IF NOT EXISTS focus_owner_ended_idx ON focus_sessions(user_id,ended_at);
INSERT INTO focus_segments SELECT * FROM saved_segments;
DROP TABLE saved_segments;

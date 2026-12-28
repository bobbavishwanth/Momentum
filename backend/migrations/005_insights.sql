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
CREATE INDEX IF NOT EXISTS tasks_user_completed_idx ON tasks(user_id,completed_at);
CREATE INDEX IF NOT EXISTS tasks_user_created_idx ON tasks(user_id,created_at);
CREATE INDEX IF NOT EXISTS habit_checkins_user_day_idx ON habit_checkins(user_id,local_date);

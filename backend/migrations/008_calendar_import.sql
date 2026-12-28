ALTER TABLE time_blocks ADD COLUMN color TEXT;
ALTER TABLE time_blocks ADD COLUMN google_event_key TEXT;
CREATE UNIQUE INDEX time_blocks_google_event_idx ON time_blocks(user_id,google_event_key);

CREATE TABLE google_calendar_imports (
    state_hash TEXT PRIMARY KEY,
    browser_hash TEXT NOT NULL,
    session_hash TEXT NOT NULL REFERENCES auth_sessions(token_hash) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_verifier TEXT NOT NULL,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    expires_at BIGINT NOT NULL
);
CREATE INDEX google_calendar_imports_expiry_idx ON google_calendar_imports(expires_at);
CREATE INDEX google_calendar_imports_session_idx ON google_calendar_imports(session_hash);

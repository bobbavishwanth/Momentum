"""One-time OAuth import state and atomic persistence of validated event copies."""
from datetime import UTC, datetime, timedelta
import re
from uuid import uuid4

from app.db import Database
from app.modules.auth.security import new_token, token_hash
from app.modules.auth.service import now_iso
from app.modules.calendar.schemas import iso_time
from app.modules.calendar.service import timestamp
from app.modules.google_calendar.client import GoogleCalendarClient, GoogleImportError, authorization_url

STATE_LIFETIME = timedelta(minutes=10)


class GoogleCalendarService:
    def __init__(self, db: Database):
        self.db = db

    def start(self, user_id: str, session: str, start: datetime, end: datetime) -> tuple[str, str]:
        state, browser, verifier = new_token(), new_token(), new_token()
        now = datetime.now(UTC)
        with self.db.connection() as conn:
            self.db.execute(conn, "DELETE FROM google_calendar_imports WHERE expires_at <= ?", (int(now.timestamp()),))
            added = self.db.execute(conn, """
                INSERT INTO google_calendar_imports
                    (state_hash,browser_hash,session_hash,user_id,code_verifier,start_at,end_at,expires_at)
                SELECT ?,?,token_hash,user_id,?,?,?,? FROM auth_sessions
                WHERE token_hash=? AND user_id=? AND expires_at>?
                """, (token_hash(state), token_hash(browser), verifier, timestamp(start), timestamp(end),
                      int((now + STATE_LIFETIME).timestamp()), token_hash(session), user_id, now.isoformat()))
            if added.rowcount != 1:
                raise GoogleImportError
        return authorization_url(self.db.settings, state, verifier), browser

    def consume(self, state: str | None, browser: str | None, session: str | None) -> dict | None:
        if not state or not browser or any(not re.fullmatch(r"[A-Za-z0-9_-]{43}", v) for v in (state, browser)):
            return None
        if session and len(session) > 128:
            return None
        now = datetime.now(UTC)
        query = """
            DELETE FROM google_calendar_imports
            WHERE state_hash=? AND browser_hash=? AND expires_at>?
                AND EXISTS (
                    SELECT 1 FROM auth_sessions
                    WHERE token_hash=google_calendar_imports.session_hash
                        AND user_id=google_calendar_imports.user_id AND expires_at>?
                )
        """
        params = (token_hash(state), token_hash(browser), int(now.timestamp()), now.isoformat())
        if session:
            query += " AND session_hash=?"
            params += (token_hash(session),)
        with self.db.connection() as conn:
            row = self.db.execute(conn, query + " RETURNING user_id,session_hash,code_verifier,start_at,end_at", params).fetchone()
            return dict(row) if row else None

    def import_events(self, flow: dict, code: str) -> tuple[int, int]:
        start, end = iso_time(flow["start_at"]), iso_time(flow["end_at"])
        candidates, skipped = GoogleCalendarClient(self.db.settings).read_events(code, flow["code_verifier"], start, end)
        imported = 0
        with self.db.connection() as conn:
            if not self.db.execute(conn, "SELECT 1 FROM auth_sessions WHERE token_hash=? AND expires_at>?",
                                   (flow["session_hash"], now_iso())).fetchone():
                raise GoogleImportError
            now = now_iso()
            for key, block in candidates:
                cursor = self.db.execute(conn, """
                    INSERT INTO time_blocks (id,user_id,title,start_at,end_at,created_at,updated_at,google_event_key)
                    VALUES (?,?,?,?,?,?,?,?)
                    ON CONFLICT (user_id,google_event_key) DO NOTHING
                    """, (str(uuid4()), flow["user_id"], block.title, timestamp(block.start_at),
                          timestamp(block.end_at), now, now, key))
                imported += cursor.rowcount
        return imported, skipped + len(candidates) - imported

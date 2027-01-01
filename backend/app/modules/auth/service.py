from datetime import UTC, datetime, timedelta
from secrets import token_hex
from uuid import uuid4
from app.db import Database
from app.modules.auth.schemas import Credentials, RegisterInput
from app.modules.auth.security import N, R, P, hash_password, new_token, token_hash, verify_password

class DuplicateEmail(Exception):
    pass

class InvalidCredentials(Exception):
    pass

def now_iso() -> str:
    return datetime.now(UTC).isoformat()

class AuthService:
    def __init__(self, db: Database):
        self.db = db
        # An unknown email still runs one full scrypt verification. Only the
        # format and cost need to match a real hash, so skip scrypt at startup.
        self.dummy_hash = f"scrypt${N}${R}${P}${token_hex(16)}${token_hex(64)}"

    def register(self, payload: RegisterInput):
        user = {"id": str(uuid4()), "email": payload.email, "name": payload.name}
        password = hash_password(payload.password)
        try:
            with self.db.connection() as conn:
                self.db.execute(conn, "INSERT INTO users(id,email,name,password_hash,created_at) VALUES (?,?,?,?,?)",
                                (user["id"], user["email"], user["name"], password, now_iso()))
                token = self._create_session(conn, user["id"])
        except Exception as exc:
            if self.db.is_unique_violation(exc):
                raise DuplicateEmail from exc
            raise
        return user, token

    def login(self, payload: Credentials):
        with self.db.connection() as conn:
            row = self.db.execute(conn, "SELECT id,email,name,password_hash FROM users WHERE email = ?", (payload.email,)).fetchone()
            valid = verify_password(payload.password, row["password_hash"] if row else self.dummy_hash)
            if not row or not valid:
                raise InvalidCredentials
            user = {key: row[key] for key in ("id", "email", "name")}
            return user, self._create_session(conn, user["id"])

    def _create_session(self, conn, user_id: str):
        token = new_token()
        created = datetime.now(UTC)
        expires = created + timedelta(hours=self.db.settings.session_hours)
        self.db.execute(conn, "DELETE FROM auth_sessions WHERE expires_at <= ?", (created.isoformat(),))
        self.db.execute(conn, "INSERT INTO auth_sessions(token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)",
                        (token_hash(token), user_id, created.isoformat(), expires.isoformat()))
        return token

    def current_user(self, token: str | None):
        if not token or len(token) > 128:
            return None
        with self.db.connection() as conn:
            row = self.db.execute(conn, """SELECT u.id,u.email,u.name FROM auth_sessions s JOIN users u ON u.id = s.user_id
                                   WHERE s.token_hash = ? AND s.expires_at > ?""", (token_hash(token), now_iso())).fetchone()
            return {key: row[key] for key in ("id", "email", "name")} if row else None

    def logout(self, token: str | None):
        if token and len(token) <= 128:
            with self.db.connection() as conn:
                self.db.execute(conn, "DELETE FROM auth_sessions WHERE token_hash = ?", (token_hash(token),))

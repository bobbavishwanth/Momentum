"""Small DB-API adapter: SQLite locally, PostgreSQL through psycopg."""
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from app.config import Settings

class Database:
    def __init__(self, settings: Settings, *, connection=None):
        self._connection = connection
        self._pool = None
        self.settings = settings
        self.postgres = settings.database_url.startswith(("postgresql://", "postgres://"))
        if not self.postgres and not settings.database_url.startswith("sqlite:///"):
            raise ValueError("DATABASE_URL must be sqlite:/// or postgresql://")

    @contextmanager
    def lifespan(self):
        """Own one bounded pool per running PostgreSQL app, including startup."""
        if not self.postgres:
            yield
            return

        from psycopg.rows import dict_row
        from psycopg_pool import ConnectionPool

        # Start empty and release idle sessions on quiet serverless instances.
        # Check on checkout after freezes. Never replay an in-flight transaction.
        with ConnectionPool(
            self.settings.database_url,
            kwargs={"row_factory": dict_row, "prepare_threshold": None, "connect_timeout": 5},
            min_size=0, max_size=4, max_idle=60, timeout=10, max_waiting=32,
            check=ConnectionPool.check_connection, open=False,
        ) as pool:
            self._pool = pool
            try:
                yield
            finally:
                self._pool = None

    @contextmanager
    def transaction(self):
        """Give cooperating services a private adapter sharing one transaction."""
        with self.connection() as conn:
            yield Database(self.settings, connection=conn)

    @contextmanager
    def connection(self):
        if self._connection is not None:
            # Only the outer context commits, rolls back and closes this connection.
            yield self._connection
            return
        if self._pool is not None:
            # Psycopg commits or rolls back before returning the connection.
            with self._pool.connection() as conn:
                yield conn
            return
        if self.postgres:
            # Standalone scripts can still use the adapter without an app lifespan.
            import psycopg
            from psycopg.rows import dict_row
            conn = psycopg.connect(self.settings.database_url, row_factory=dict_row)
        else:
            path = self.settings.sqlite_file
            path.parent.mkdir(parents=True, exist_ok=True)
            conn = sqlite3.connect(path, timeout=10)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA foreign_keys = ON")
        try:
            yield conn
            conn.commit()
        except BaseException:
            conn.rollback()
            raise
        finally:
            conn.close()

    def execute(self, conn, query, params=()):
        return conn.execute(query.replace("?", "%s") if self.postgres else query, params)

    def initialize(self):
        sql_dir = Path(__file__).resolve().parents[1] / "migrations"
        with self.connection() as conn:
            if self.postgres:
                # Serialize migrations across concurrently started API processes.
                conn.execute("SELECT pg_advisory_xact_lock(63720517)")
            else:
                # SQLite DDL is transactional when begun explicitly.
                conn.execute("BEGIN IMMEDIATE")
            conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY)")
            # The migration lock keeps this snapshot valid until commit.
            applied = {
                row["version"] for row in conn.execute("SELECT version FROM schema_migrations").fetchall()
            }
            for migration in sorted(sql_dir.glob("*.sql")):
                if migration.name in applied:
                    continue
                # Phase-one migrations use simple statements; avoid procedural SQL here.
                for statement in migration.read_text().split(";"):
                    if statement.strip():
                        conn.execute(statement)
                self.execute(conn, "INSERT INTO schema_migrations(version) VALUES (?)", (migration.name,))

    def is_unique_violation(self, error: Exception) -> bool:
        if isinstance(error, sqlite3.IntegrityError):
            return "UNIQUE constraint failed" in str(error)
        return getattr(error, "sqlstate", None) == "23505"

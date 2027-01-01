import hashlib
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

from app.config import Settings
from app.db import Database
from app.modules.auth.schemas import Credentials
from app.modules.auth.security import N, R, P
from app.modules.auth.service import AuthService, InvalidCredentials


class ColdStartTests(unittest.TestCase):
    def test_missing_email_runs_one_full_verification_and_none_at_startup(self):
        db = MagicMock()
        db.execute.return_value.fetchone.return_value = None
        with patch("hashlib.scrypt", wraps=hashlib.scrypt) as scrypt:
            auth = AuthService(db)
            scrypt.assert_not_called()
            with self.assertRaises(InvalidCredentials):
                auth.login(Credentials(email="missing@example.com", password="wrong"))
            scrypt.assert_called_once()
            options = scrypt.call_args.kwargs
            self.assertEqual((options["n"], options["r"], options["p"]), (N, R, P))
            self.assertEqual(len(options["salt"]), 16)
            self.assertEqual(len(bytes.fromhex(auth.dummy_hash.split("$")[-1])), 64)

    def test_warm_schema_uses_one_version_read_after_advisory_lock(self):
        conn = MagicMock()
        versions = Path(__file__).resolve().parents[1] / "migrations"
        conn.execute.return_value.fetchall.return_value = [
            {"version": path.name} for path in versions.glob("*.sql")
        ]
        db = Database(Settings(database_url="postgresql://localhost/momentum"), connection=conn)
        db.initialize()
        queries = [call.args[0] for call in conn.execute.call_args_list]
        self.assertIn("pg_advisory_xact_lock", queries[0])
        self.assertIn("CREATE TABLE IF NOT EXISTS schema_migrations", queries[1])
        self.assertEqual(queries[2:], ["SELECT version FROM schema_migrations"])

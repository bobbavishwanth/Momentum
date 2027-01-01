"""Regression checks on SQL traffic and claims during workspace generation."""
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

from app.config import Settings
from app.db import Database
from app.modules.projects.schemas import ProjectCreate
from app.modules.projects.service import ProjectService
from app.modules.recurrence.schemas import RuleInput
from app.modules.recurrence.service import RecurrenceService


class RecurrencePerformanceTests(unittest.TestCase):
    today = date(2026, 1, 1)

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.db = Database(Settings(database_url="sqlite:///" + str(Path(tmp.name) / "test.db")))
        self.db.initialize()
        with self.db.connection() as conn:
            conn.execute("""INSERT INTO users(id, email, name, password_hash, created_at)
                            VALUES ('u', 'u@example.test', 'Tester', 'unused', '2026-01-01')""")

    def generate(self, day, expected, max_statements):
        statements = []
        with self.db.transaction() as db, db.connection() as conn:
            conn.set_trace_callback(statements.append)
            result = RecurrenceService(db).generate_for_day("u", day)
            conn.set_trace_callback(None)
        queries = [sql.strip() for sql in statements if not sql.startswith("BEGIN")]
        self.assertEqual(result["generated"], expected)
        self.assertLessEqual(len(queries), max_statements)
        if not expected:
            self.assertTrue(all(sql.startswith("SELECT") for sql in queries))

    def test_large_project_week_repeat_and_rollover(self):
        with self.db.transaction() as db:
            project = ProjectService(db).create("u", ProjectCreate(name="Work"))
            service = RecurrenceService(db)
            for i in range(100):
                service.create("u", RuleInput(
                    title=f"Task {i}", description="Details", project_id=project["id"],
                    priority="high", start_date=self.today, estimated_minutes=30,
                ))

        self.generate(self.today, 700, 7)
        self.generate(self.today, 0, 1)
        self.generate(self.today + timedelta(days=1), 100, 3)
        with self.db.connection() as conn:
            count = conn.execute("""
                SELECT COUNT(*) FROM tasks
                WHERE project_id = ? AND status = 'todo' AND priority = 'high'
                  AND description = 'Details' AND estimated_minutes = 30
                  AND planned_date = occurrence_date AND due_date IS NULL
                """, (project["id"],)).fetchone()[0]
            self.assertEqual(count, 800)

    def test_partial_conflict_between_read_and_claim(self):
        service = RecurrenceService(self.db)
        rule = service.create("u", RuleInput(title="Daily", start_date=self.today))
        execute = self.db.execute

        def race(conn, sql, params=()):
            if "INSERT INTO recurrence_occurrences" in sql:
                # Another generator won one date and its task has since been deleted.
                with self.db.connection() as other:
                    other.execute("INSERT INTO recurrence_occurrences VALUES (?, ?)",
                                  (rule["id"], "2026-01-03"))
            return execute(conn, sql, params)

        with patch.object(self.db, "execute", side_effect=race):
            self.assertEqual(service.generate_for_day("u", self.today)["generated"], 6)
        self.generate(self.today, 0, 1)
        with self.db.connection() as conn:
            days = {row[0] for row in conn.execute("SELECT occurrence_date FROM tasks")}
            self.assertEqual(len(days), 6)
            self.assertNotIn("2026-01-03", days)

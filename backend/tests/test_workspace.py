"""Exercise the actual authenticated bootstrap endpoint with a disposable database."""
import sqlite3
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

from app.config import Settings
from app.main import create_app
from test_auth import request


class WorkspaceTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.app = create_app(Settings(database_url="sqlite:///" + str(Path(tmp.name) / "workspace.db")))
        await self.enterAsyncContext(self.app.router.lifespan_context(self.app))
        self.cookie = await self.register("one")

    async def register(self, name):
        status, headers, _ = await request(self.app, "POST", "/api/v1/auth/register", {
            "name": name, "email": f"{name}@example.test", "password": "test-only-password",
        })
        self.assertEqual(status, 201)
        return headers[b"set-cookie"].decode().split(";")[0]

    async def call(self, method, path, data=None):
        status, _, result = await request(self.app, method, "/api/v1" + path, data, cookie=self.cookie)
        self.assertIn(status, (200, 201), result)
        return result

    async def bootstrap(self, view):
        return await self.call("POST", "/workspace/bootstrap", {"view": view, "timezone": "Asia/Calcutta"})

    async def test_private_and_scoped(self):
        path = "/api/v1/workspace/bootstrap"
        for options, expected in [({}, 401), ({"cookie": self.cookie, "client_header": False}, 403),
                                  ({"cookie": self.cookie, "origin": "https://other.example"}, 403)]:
            code, _, _ = await request(self.app, "POST", path, {"view": "today"}, **options)
            self.assertEqual(code, expected)
        await self.call("POST", "/tasks", {"title": "Private"})
        await self.call("POST", "/projects", {"name": "Private"})
        other = await self.register("two")
        code, headers, data = await request(self.app, "POST", path, {"view": "today"}, cookie=other)
        self.assertEqual(code, 200)
        self.assertEqual(headers[b"cache-control"], b"private, no-store")
        self.assertEqual(data["user"]["name"], "two")
        self.assertEqual(set(data["user"]), {"name", "email", "id"})
        self.assertEqual((data["tasks"], data["projects"]), ([], []))

    async def test_light_views_and_first_paint(self):
        project = await self.call("POST", "/projects", {"name": "Study"})
        await self.call("POST", "/recurrence-rules", {"title": "Daily", "start_date": "2020-01-01"})
        shell = await self.bootstrap("shell")
        self.assertEqual(shell["timezone"], "Asia/Kolkata")
        self.assertEqual(shell["projects"], [])
        editor = await self.bootstrap("new-task")
        self.assertEqual(editor["projects"], [project])
        self.assertEqual(await self.call("GET", "/tasks"), [])
        task = await self.call("POST", "/tasks", {"title": "Task", "subtasks": ["Step"],
            "resources": [{"kind": "link", "value": "https://example.com"}]})
        await self.call("PATCH", "/tasks/" + task["id"], {"archived": True})
        with patch("app.db.sqlite3.connect", wraps=sqlite3.connect) as connect:
            data = await self.bootstrap("today")
            self.assertEqual(connect.call_count, 2)  # session lookup + one workspace transaction
        self.assertEqual(len(data["tasks"]), 9)
        self.assertEqual(data["tasks"], await self.call("GET", "/tasks?include_archived=true"))
        self.assertEqual((await self.bootstrap("tasks"))["tasks"], data["tasks"])

    async def test_active_bootstrap_excludes_archived_families(self):
        archived = await self.call("POST", "/tasks", {"title": "Old", "subtasks": ["Child"]})
        await self.call("PATCH", "/tasks/" + archived["id"], {"archived": True})
        active = await self.call("POST", "/tasks", {"title": "Active"})
        for view in ("tasks", "today"):
            data = await self.call("POST", "/workspace/bootstrap", {"view": view, "include_archived": False})
            self.assertEqual(data["tasks"], [active])
            self.assertEqual(len((await self.bootstrap(view))["tasks"]), 3)

    async def test_saved_zone_and_calendar_boundaries(self):
        await self.call("PATCH", "/settings", {"timezone": "America/New_York"})
        for hour in (3, 4):
            await self.call("POST", "/time-blocks", {"title": str(hour),
                "start_at": f"2026-03-09T0{hour}:00:00Z", "end_at": f"2026-03-09T0{hour}:30:00Z"})
        with patch("app.modules.workspace.local_today", return_value=date(2026, 3, 8)):
            data = await self.bootstrap("today")
            self.assertEqual(data["timezone"], "America/New_York")
            self.assertEqual([b["title"] for b in data["blocks"]], ["3"])
            self.assertEqual((await self.bootstrap("tasks"))["blocks"], [])

    async def test_failed_read_rolls_back_generation(self):
        await self.call("POST", "/recurrence-rules", {"title": "Daily", "start_date": "2020-01-01"})
        with patch("app.modules.workspace.TaskService.list", side_effect=RuntimeError("failed read")):
            with self.assertRaisesRegex(RuntimeError, "failed read"):
                await self.bootstrap("today")
        self.assertEqual(await self.call("GET", "/tasks"), [])
        self.assertEqual(len((await self.bootstrap("today"))["tasks"]), 7)

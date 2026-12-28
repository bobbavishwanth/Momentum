"""Calendar block behavior and a synthetic Google OAuth/import flow."""
import asyncio
import base64
import hashlib
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit
from unittest.mock import patch

from app.config import Settings
from app.main import create_app
from app.modules.calendar.service import CalendarService
from app.modules.auth.security import token_hash
from app.modules.google_calendar.client import CALENDAR_SCOPE, EVENTS_URL, TOKEN_URL, USERINFO_URL, GoogleImportError
from app.modules.google_calendar.service import GoogleCalendarService
from test_auth import request

RANGE = {"start_at": "2026-12-24T00:00:00Z", "end_at": "2026-12-26T00:00:00Z"}
BLOCK = {"title": "Synthetic block", "start_at": "2026-12-25T09:11:00Z", "end_at": "2026-12-25T10:29:00Z"}
STATUS = "/google-calendar/status"
START = "/google-calendar/start"
CALLBACK = "/google-calendar/callback"
ERROR = b"http://localhost:3000/calendar?google_import=error"


def query(path, params):
    return path + "?" + urlencode(params)


async def inline(func, *args, **kwargs):
    return func(*args)


def event(event_id, start="2026-12-25T09:11:00Z", end="2026-12-25T10:29:00Z", **fields):
    return {"id": event_id, "summary": "Synthetic event", "start": {"dateTime": start},
            "end": {"dateTime": end}, **fields}


class CalendarTests(unittest.TestCase):
    def run_in_app(self, scenario, **settings):
        async def run():
            with tempfile.TemporaryDirectory() as tmp:
                config = Settings(database_url="sqlite:///" + str(Path(tmp) / "calendar.db"), **settings)
                app = create_app(config)
                async with app.router.lifespan_context(app):
                    async def call(method, path, payload=None, **kwargs):
                        return await request(app, method, "/api/v1" + path, payload, **kwargs)
                    async def register(email):
                        status, headers, user = await call("POST", "/auth/register",
                            {"name": "Synthetic User", "password": "synthetic-password", "email": email})
                        self.assertEqual(status, 201)
                        return headers[b"set-cookie"].decode().split(";")[0], user["id"]
                    await scenario(app, call, register)
        with patch("anyio.to_thread.run_sync", inline):
            asyncio.run(run())

    def test_color_and_conflicts(self):
        async def scenario(app, call, register):
            owner, _ = await register("owner@example.test")
            other, _ = await register("other@example.test")
            path = "/time-blocks"
            for invalid in ("#abc", "9A21AB", "#91zzbc", "#12345678", 123456, "#123456\n"):
                status, _, _ = await call("POST", path, {**BLOCK, "color": invalid}, cookie=owner)
                self.assertEqual(status, 422)
            code, _, first = await call("POST", path, {**BLOCK, "color": "#aB1234"}, cookie=owner)
            self.assertEqual((code, first["color"]), (201, "#aB1234"))
            edit_path = path + "/" + first["id"]
            _, _, edited = await call("PUT", edit_path, {**BLOCK, "title": "Renamed"}, cookie=owner)
            self.assertEqual(edited["color"], "#aB1234")
            _, _, edited = await call("PUT", edit_path, {**BLOCK, "color": None}, cookie=owner)
            self.assertIsNone(edited["color"])
            _, _, edited = await call("PUT", edit_path, {**BLOCK, "color": "#AAFF00"}, cookie=owner)
            self.assertEqual(edited["color"], "#AAFF00")
            self.assertEqual((await call("PUT", edit_path, {**BLOCK, "color": "#AAFF0000"}, cookie=owner))[0], 422)
            _, _, rows = await call("GET", query(path, RANGE), cookie=owner)
            self.assertEqual(rows[0]["color"], "#AAFF00")

            adjacent = {**BLOCK, "start_at": BLOCK["end_at"], "end_at": "2026-12-25T11:30:00Z"}
            ends_at_start = {**BLOCK, "start_at": "2026-12-25T08:00:00Z", "end_at": BLOCK["start_at"]}
            spanning = {**BLOCK, "start_at": "2026-12-24T15:00:00Z", "end_at": "2026-12-25T15:00:00Z"}
            for item in (adjacent, ends_at_start):
                self.assertEqual((await call("POST", path, item, cookie=owner))[0], 201)
            code, _, second = await call("POST", path, spanning, cookie=owner)
            self.assertEqual(code, 201)
            self.assertEqual((await call("POST", path, BLOCK, cookie=other))[0], 201)
            params = {"start_at": "2026-12-25T14:41:00+05:30", "end_at": "2026-12-25T15:59:00+05:30"}
            conflicts = path + "/conflicts"
            self.assertEqual((await call("GET", query(conflicts, params)))[0], 401)
            code, _, rows = await call("GET", query(conflicts, params), cookie=owner)
            self.assertEqual((code, [row["id"] for row in rows]), (200, [second["id"], first["id"]]))
            _, _, rows = await call("GET", query(conflicts, {**params, "exclude_id": first["id"]}), cookie=owner)
            self.assertEqual([row["id"] for row in rows], [second["id"]])
            for invalid_end in ("2026-12-26T09:12:00Z", "2026-12-25T09:11:00Z", "2026-12-25T10:29:00",
                                "2026-12-25T10:29:00-02:60", "1798181340"):
                invalid = {**params, "end_at": invalid_end}
                self.assertEqual((await call("GET", query(conflicts, invalid), cookie=owner))[0], 422)
        self.run_in_app(scenario)

    def test_migration_preserves_nullable_color_for_old_rows(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "upgrade.db"
            migrations = Path(__file__).resolve().parents[1] / "migrations"
            with closing(sqlite3.connect(path)) as conn, conn:
                conn.execute("CREATE TABLE schema_migrations(version TEXT PRIMARY KEY)")
                for part in sorted(migrations.glob("00[1-7]*.sql")):
                    conn.executescript(part.read_text())
                    conn.execute("INSERT INTO schema_migrations VALUES (?)", (part.name,))
                conn.execute("INSERT INTO users VALUES ('owner','owner@example.test','Synthetic User','unused','unused')")
                conn.execute("""INSERT INTO time_blocks(id,user_id,title,start_at,end_at,created_at,updated_at)
                    VALUES ('legacy','owner','Legacy','2026-12-25T09:11:00+00:00','2026-12-25T10:29:00+00:00','unused','unused')""")
            db = create_app(Settings(database_url="sqlite:///" + str(path))).state.db
            db.initialize()
            rows = CalendarService(db).conflicts("owner", BLOCK["start_at"], BLOCK["end_at"])
            self.assertEqual(rows[0]["id"], "legacy")
            self.assertIsNone(rows[0]["color"])

    def test_google_unconfigured_and_access_restrictions(self):
        async def scenario(app, call, register):
            owner, _ = await register("owner@example.test")
            self.assertEqual((await call("GET", STATUS))[0], 401)
            self.assertEqual((await call("GET", STATUS, cookie=owner))[2], {"configured": False})
            self.assertEqual((await call("POST", START, RANGE))[0], 401)
            self.assertEqual((await call("POST", START, RANGE, cookie=owner, origin="https://evil.test"))[0], 403)
            self.assertEqual((await call("POST", START, RANGE, cookie=owner))[0], 503)
            self.assertEqual((await call("GET", CALLBACK))[1][b"location"], ERROR)
        self.run_in_app(scenario, google_client_id="",
                        google_client_secret="")

    def test_google_import_binds_callback_and_deduplicates(self):
        async def scenario(app, call, register):
            owner, owner_id = await register("owner@example.test")
            other, _ = await register("other@example.test")
            self.assertEqual((await call("GET", STATUS, cookie=owner))[2], {"configured": True})
            for invalid in ("2026-12-26T00:00:00", "2026-12-23T00:00:00Z", "2027-02-25T00:00:01Z"):
                self.assertEqual((await call("POST", START, {**RANGE, "end_at": invalid}, cookie=owner))[0], 422)

            async def start(cookie=owner):
                status, headers, data = await call("POST", START, RANGE, cookie=cookie)
                self.assertEqual(status, 200)
                self.assertIn(b"HttpOnly", headers[b"set-cookie"])
                self.assertIn(b"SameSite=lax", headers[b"set-cookie"])
                proof = headers[b"set-cookie"].decode().split(";")[0]
                parsed = urlsplit(data["authorization_url"])
                self.assertEqual(parsed.netloc, "accounts.google.com")
                params = parse_qs(parsed.query)
                self.assertEqual(params["redirect_uri"], ["http://localhost:3000/api/v1/google-calendar/callback"])
                self.assertEqual(params["scope"], [f"openid {CALENDAR_SCOPE}"])
                self.assertEqual(params["access_type"], ["online"])
                self.assertEqual(params["code_challenge_method"], ["S256"])
                return proof, params

            proof, auth = await start()
            state = auth["state"][0]
            code_callback = query(CALLBACK, {"state": state, "code": "synthetic-code"})
            with app.state.db.connection() as conn:
                saved = conn.execute("SELECT * FROM google_calendar_imports").fetchone()
                self.assertEqual((saved["state_hash"], saved["user_id"]), (token_hash(state), owner_id))
                self.assertEqual(saved["browser_hash"], token_hash(proof.split("=")[1]))
                verifier = saved["code_verifier"]
                challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
                self.assertEqual(auth["code_challenge"], [challenge])

            def google_fetch(req, timeout):
                url = req.full_url
                if url == TOKEN_URL:
                    posted = parse_qs(req.data.decode())
                    self.assertEqual(posted["code"], ["synthetic-code"])
                    self.assertEqual(posted["redirect_uri"], auth["redirect_uri"])
                    self.assertRegex(posted["code_verifier"][0], r"^[A-Za-z0-9_-]{43}$")
                    return {"access_token": "synthetic-access-token", "refresh_token": "unused"}
                self.assertEqual(req.get_header("Authorization"), "Bearer synthetic-access-token")
                if url == USERINFO_URL:
                    return {"sub": google_subject}
                self.assertTrue(url.startswith(EVENTS_URL + "?"))
                params = parse_qs(urlsplit(url).query)
                self.assertEqual(params["singleEvents"], ["true"])
                self.assertEqual(params["timeMin"], ["2026-12-24T00:00:00+00:00"])
                self.assertEqual(params["timeMax"], ["2026-12-26T00:00:00+00:00"])
                if "pageToken" not in params:
                    return {"nextPageToken": "synthetic-next", "items": [
                        event("timed-first", summary="\0Synthetic\ud800 title"), event("all-day", start={"date": "2026-12-25"}),
                        event("long", start="2026-12-24T00:00:00Z"), event("cancelled", status="cancelled"),
                        event("outside", start="2026-12-26T00:00:00Z", end="2026-12-26T01:00:00Z"),
                        event("invalid", start="2026-12-25T09:11:00"), {"id": "malformed", "start": [1]},
                    ]}
                self.assertEqual(params["pageToken"], ["synthetic-next"])
                return {"items": [event("timed-second", end="2026-12-26T00:00:00Z", summary="")]}

            google_subject = "111222333"
            with patch("app.modules.google_calendar.client.fetch_json", side_effect=google_fetch) as fetch:
                self.assertEqual((await call("GET", code_callback))[1][b"location"], ERROR)
                self.assertEqual((await call("GET", code_callback, cookie=f"{other}; {proof}"))[1][b"location"], ERROR)
                tampered = query(CALLBACK, {"state": "z" * 43, "code": "synthetic-code"})
                self.assertEqual((await call("GET", tampered, cookie=proof))[1][b"location"], ERROR)
                fetch.assert_not_called()
                status, headers, _ = await call("GET", code_callback, cookie=proof)
                self.assertEqual(status, 303)
                self.assertEqual(headers[b"location"],
                                 b"http://localhost:3000/calendar?google_import=success&imported=2&skipped=6")
                self.assertEqual(headers[b"referrer-policy"], b"no-referrer")
                self.assertEqual(fetch.call_count, 4)
                self.assertEqual((await call("GET", code_callback, cookie=proof))[1][b"location"], ERROR)
                self.assertEqual(fetch.call_count, 4)
                proof, repeat = await start()
                callback = query(CALLBACK, {"state": repeat["state"][0], "code": "synthetic-code"})
                self.assertIn(b"imported=0&skipped=8", (await call("GET", callback, cookie=proof))[1][b"location"])
                google_subject = "different-google-account"
                proof, repeat = await start()
                callback = query(CALLBACK, {"state": repeat["state"][0], "code": "synthetic-code"})
                self.assertIn(b"imported=2&skipped=6", (await call("GET", callback, cookie=proof))[1][b"location"])
                google_subject = "111222333"
                proof, repeat = await start(other)
                callback = query(CALLBACK, {"state": repeat["state"][0], "code": "synthetic-code"})
                self.assertIn(b"imported=2&skipped=6", (await call("GET", callback, cookie=proof))[1][b"location"])
            _, _, rows = await call("GET", query("/time-blocks", RANGE), cookie=owner)
            self.assertEqual(sorted(row["title"] for row in rows),
                             ["Google Calendar event"] * 2 + ["Synthetic  title"] * 2)
            self.assertTrue(all(row["color"] is None and "google_event_key" not in row for row in rows))

        self.run_in_app(scenario, google_client_id="synthetic.apps.googleusercontent.com",
                        google_client_secret="synthetic-placeholder")

    def test_google_expiry_denial_and_logout(self):
        async def scenario(app, call, register):
            owner, user_id = await register("owner@example.test")
            service = GoogleCalendarService(app.state.db)

            async def start():
                _, headers, body = await call("POST", START, RANGE, cookie=owner)
                state = parse_qs(urlsplit(body["authorization_url"]).query)["state"][0]
                proof = headers[b"set-cookie"].decode().split(";")[0]
                return state, proof

            state, proof = await start()
            with app.state.db.connection() as conn:
                conn.execute("UPDATE google_calendar_imports SET expires_at=0")
            with patch("app.modules.google_calendar.client.fetch_json") as fetch:
                denied = query(CALLBACK, {"state": state, "error": "access_denied"})
                self.assertEqual((await call("GET", denied, cookie=proof))[1][b"location"], ERROR)
                state, proof = await start()
                denied = query(CALLBACK, {"state": state, "error": "access_denied"})
                self.assertEqual((await call("GET", denied, cookie=proof))[1][b"location"], ERROR)
                self.assertIsNone(service.consume(state, proof.split("=")[1], None))
                state, proof = await start()
                with ThreadPoolExecutor(max_workers=2) as pool:
                    claimed = list(pool.map(lambda _: service.consume(state, proof.split("=")[1], None), range(2)))
                self.assertEqual([flow["user_id"] for flow in claimed if flow], [user_id])
                state, proof = await start()
                await call("POST", "/auth/logout", cookie=owner)
                callback = query(CALLBACK, {"state": state, "code": "synthetic-code"})
                self.assertEqual((await call("GET", callback, cookie=proof))[1][b"location"], ERROR)
                fetch.assert_not_called()

        self.run_in_app(scenario, google_client_id="synthetic.apps.googleusercontent.com",
                        google_client_secret="synthetic-placeholder")

    def test_google_error_returns_generic_redirect_and_imports_nothing(self):
        async def scenario(app, call, register):
            owner, _ = await register("owner@example.test")
            _, headers, body = await call("POST", START, RANGE, cookie=owner)
            state = parse_qs(urlsplit(body["authorization_url"]).query)["state"][0]
            proof = headers[b"set-cookie"].decode().split(";")[0]
            callback = query(CALLBACK, {"state": state, "code": "synthetic-code"})

            with patch("app.modules.google_calendar.client.fetch_json", side_effect=[
                {"access_token": "synthetic-token"}, {"sub": "111"}, {"items": [event("first")], "nextPageToken": "next"},
                GoogleImportError("private provider error"),
            ]) as fetch:
                self.assertEqual((await call("GET", callback, cookie=proof))[1][b"location"], ERROR)
                self.assertEqual(fetch.call_count, 4)
            self.assertEqual((await call("GET", query("/time-blocks", RANGE), cookie=owner))[2], [])

        self.run_in_app(scenario, google_client_id="synthetic.apps.googleusercontent.com",
                        google_client_secret="synthetic-placeholder")

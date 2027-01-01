"""Phase 4 integration, concurrency and migration regression tests."""
import asyncio
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta, UTC, date
from pathlib import Path
from threading import Barrier
from unittest.mock import patch
from fastapi import HTTPException
from app.config import Settings
from app.main import create_app
from app.modules.auth.security import hash_password
from app.modules.execution.schemas import FocusStart
from app.modules.execution.service import Execution
from test_auth import request


class ExecutionTests(unittest.TestCase):
    def test_execution_workflows(self):
        async def run():
            with tempfile.TemporaryDirectory() as temp:
                config = Settings(database_url="sqlite:///"+str(Path(temp)/"execution.db"))
                app = create_app(config)
                current = datetime(2026,12,25,18,40,tzinfo=UTC) # Dec 26 in India
                with patch("app.modules.execution.service.clock", side_effect=lambda: current):
                    async with app.router.lifespan_context(app):
                        async def register(email):
                            status, headers, _ = await request(app,"POST","/api/v1/auth/register",{"name":"Execution","email":email,"password":"valid-password-12345"})
                            self.assertEqual(status,201)
                            return headers[b"set-cookie"].decode().split(";")[0]
                        owner = await register("owner@example.test")
                        other = await register("other@example.test")
                        async def call(method,path,payload=None,cookie=owner,**kwargs):
                            code,_,body = await request(app,method,"/api/v1"+path,payload,cookie=cookie,**kwargs)
                            return code,body
                        self.assertEqual((await call("GET","/focus",cookie=None))[0],401)
                        self.assertEqual((await call("GET","/focus?timezone=Asia%2FCalcutta"))[0],200)
                        self.assertEqual((await call("GET","/habits?timezone=Asia%2FCalcutta"))[1]["today"],"2026-12-26")
                        self.assertEqual((await call("GET","/focus"))[1]["preferences"],{"focus_minutes":25,"focus_seconds":1500,"break_minutes":5})
                        self.assertEqual((await call("PUT","/focus/preferences",{"focus_minutes":30,"break_minutes":10}))[0],200)
                        self.assertEqual((await call("GET","/focus",cookie=other))[1]["preferences"]["focus_minutes"],25)
                        self.assertEqual((await call("PATCH","/settings",{"timezone":"Asia/Kolkata"}))[0],200)
                        _,project = await call("POST","/projects",{"name":"Study"})
                        _,task = await call("POST","/tasks",{"title":"Practice","project_id":project["id"]})
                        self.assertEqual((await call("POST","/focus/start",{"task_id":task["id"]},cookie=other))[0],404)
                        self.assertEqual((await call("POST","/focus/start",{"task_id":""}))[0],422)
                        self.assertEqual((await call("POST","/focus/start",{"project_id":""}))[0],422)
                        self.assertEqual((await call("POST","/focus/start",{"kind":"break","task_id":task["id"]}))[0],422)
                        self.assertEqual((await call("POST","/focus/start",{},origin="https://evil.example"))[0],403)
                        code,state = await call("POST","/focus/start",{"task_id":task["id"]})
                        self.assertEqual(code,201)
                        session = state["active"]
                        sid = session["id"]
                        _,summary = await call("GET","/focus?summary=true")
                        self.assertEqual(summary["active"],session)
                        self.assertEqual(summary["history"],[])
                        self.assertEqual(session["target_seconds"],1800)
                        self.assertEqual(session["project_name"],"Study")
                        self.assertEqual((await call("POST","/focus/start",{}))[0],409)
                        self.assertIsNone((await call("GET","/focus",cookie=other))[1]["active"])
                        self.assertEqual((await call("POST",f"/focus/{sid}/stop",cookie=other))[0],404)
                        current += timedelta(seconds=91)
                        self.assertEqual((await call("GET","/focus"))[1]["active"]["elapsed_seconds"],91)
                        _,paused = await call("POST",f"/focus/{sid}/pause")
                        self.assertEqual(paused["active"]["status"],"paused")
                        current += timedelta(minutes=10)
                        self.assertEqual((await call("GET","/focus"))[1]["active"]["elapsed_seconds"],91)
                        # New app against same database: session survives a process restart.
                        restarted=create_app(config)
                        async with restarted.router.lifespan_context(restarted):
                            status,_,data=await request(restarted,"GET","/api/v1/focus",cookie=owner)
                            self.assertEqual(status,200)
                            self.assertEqual(data["active"]["id"],sid)
                            self.assertEqual(data["active"]["elapsed_seconds"],91)
                        _,resumed=await call("POST",f"/focus/{sid}/resume")
                        self.assertEqual(resumed["active"]["status"],"running")
                        expected_end=current+timedelta(seconds=1800-91)
                        current+=timedelta(hours=2)
                        _,state=await call("GET","/focus")
                        self.assertIsNone(state["active"])
                        self.assertEqual(state["history"][0]["elapsed_seconds"],1800)
                        self.assertEqual(state["history"][0]["status"],"completed")
                        self.assertEqual(state["history"][0]["ended_at"],expected_end.isoformat(timespec="seconds"))
                        self.assertEqual(state["today_focus_seconds"],1800)
                        self.assertEqual(state["today_focus_sessions"],1)
                        _,break_state=await call("POST","/focus/start",{"kind":"break"})
                        break_id=break_state["active"]["id"]
                        self.assertEqual(break_state["active"]["target_seconds"],600)
                        current+=timedelta(seconds=17)
                        _,state=await call("POST",f"/focus/{break_id}/stop")
                        self.assertEqual(state["history"][0]["elapsed_seconds"],17)
                        self.assertEqual(state["history"][0]["kind"],"break")
                        self.assertEqual(state["history"][0]["status"],"stopped")
                        self.assertEqual((await call("GET","/focus",cookie=other))[1]["history"],[])

                        payload={"title":"Reach Expert","unit":"rating","baseline":1500,"current_value":1500,"target":1900,"task_ids":[task["id"]],"milestones":[{"title":"Solve 50 problems"}]}
                        self.assertEqual((await call("POST","/goals",payload,cookie=other))[0],404)
                        self.assertEqual((await call("POST","/goals",{**payload,"target":1400}))[0],422)
                        code,goal=await call("POST","/goals",payload)
                        self.assertEqual(code,201)
                        gid=goal["id"]
                        self.assertEqual(goal["task_ids"],[task["id"]])
                        self.assertEqual((await call("GET","/goals",cookie=other))[1],[])
                        self.assertEqual((await call("PATCH",f"/goals/{gid}/progress",{"current_value":1700},cookie=other))[0],404)
                        self.assertEqual((await call("PATCH",f"/goals/{gid}/progress",{"current_value":1700}))[1]["current_value"],1700)
                        payload.update(current_value=1900,milestones=[{"title":"Solve 50 problems","completed":True}])
                        self.assertTrue((await call("PUT",f"/goals/{gid}",payload))[1]["milestones"][0]["completed"])
                        self.assertEqual((await call("PATCH",f"/goals/{gid}/archive",{"archived":True}))[0],204)
                        self.assertEqual((await call("PATCH",f"/goals/{gid}/progress",{"current_value":1950}))[0],409)
                        self.assertEqual((await call("PATCH",f"/goals/{gid}/archive",{"archived":False}))[0],204)
                        self.assertEqual((await call("DELETE",f"/tasks/{task['id']}"))[0],204)
                        self.assertEqual((await call("GET","/goals"))[1][0]["task_ids"],[])
                        self.assertEqual((await call("DELETE",f"/projects/{project['id']}"))[0],204)
                        history=next(x for x in (await call("GET","/focus"))[1]["history"] if x["id"]==sid)
                        self.assertIsNone(history["task_id"])
                        self.assertIsNone(history["project_id"])
                        self.assertEqual(history["task_title"],"Practice")
                        self.assertEqual(history["project_name"],"Study")
                        self.assertEqual((await call("DELETE",f"/goals/{gid}"))[0],204)

                        current=datetime(2026,12,25,18,40,tzinfo=UTC)
                        self.assertEqual((await call("GET","/habits?timezone=UTC"))[1]["today"],"2026-12-26")
                        self.assertEqual((await call("POST","/habits",{"title":"Invalid","frequency":"weekdays","weekdays":[],"start_date":"2026-12-26"}))[0],422)
                        _,habit=await call("POST","/habits",{"title":"Practice","start_date":"2026-12-26"})
                        hid=habit["id"]
                        _,weekend=await call("POST","/habits",{"title":"Weekend","start_date":"2026-12-26","frequency":"weekdays","weekdays":[5,6]})
                        with patch.object(app.state.db, "execute", wraps=app.state.db.execute) as execute:
                            code, listing = await call("GET", "/habits")
                            self.assertEqual(code, 200)
                            self.assertEqual(len(listing["habits"]), 2)
                            self.assertEqual(sum("FROM habit_checkins" in c.args[1] for c in execute.call_args_list), 1)
                        wid=weekend["id"]
                        def checkin(day, completed=True):
                            return {"date":day,"completed":completed,"timezone":"UTC"}
                        self.assertEqual((await call("PUT",f"/habits/{hid}/check-in",checkin("2026-12-25")))[0],409)
                        self.assertEqual((await call("PUT",f"/habits/{hid}/check-in",checkin("2026-12-26"),cookie=other))[0],409) # stranger's UTC date is the 25th
                        self.assertEqual((await call("PUT",f"/habits/{hid}/check-in",checkin("2026-12-25"),cookie=other))[0],404)
                        for _ in range(2):
                            code,item=await call("PUT",f"/habits/{hid}/check-in",checkin("2026-12-26"))
                            self.assertEqual(code,200)
                            self.assertEqual(item["streak"],1)
                            self.assertEqual(item["total_checkins"],1)
                        _,summary=await call("GET","/habits?summary=true")
                        self.assertEqual(len(summary["habits"]),2)
                        self.assertIn({"id":hid,"title":"Practice","checked_today":True},summary["habits"])
                        self.assertEqual((await call("GET","/habits?summary=true",cookie=other))[1]["habits"],[])
                        self.assertEqual((await call("PUT",f"/habits/{wid}/check-in",checkin("2026-12-26")))[0],200)
                        current+=timedelta(days=1)
                        self.assertEqual((await call("PUT",f"/habits/{wid}/check-in",checkin("2026-12-27")))[1]["streak"],2)
                        self.assertEqual((await call("PUT",f"/habits/{hid}/check-in",checkin("2026-12-27")))[1]["streak"],2)
                        self.assertEqual((await call("PUT",f"/habits/{hid}/check-in",checkin("2026-12-27",False)))[1]["streak"],1)
                        current+=timedelta(days=1)
                        habits=(await call("GET","/habits?timezone=UTC"))[1]["habits"]
                        self.assertEqual(next(h for h in habits if h["id"]==hid)["streak"],0)
                        weekend_item=next(h for h in habits if h["id"]==wid)
                        self.assertFalse(weekend_item["scheduled_today"])
                        self.assertEqual(weekend_item["streak"],2)
                        self.assertEqual((await call("PUT",f"/habits/{wid}/check-in",checkin("2026-12-28")))[0],409)
                        self.assertEqual((await call("PATCH",f"/habits/{hid}/archive",{"archived":True}))[0],204)
                        self.assertEqual((await call("PUT",f"/habits/{hid}/check-in",checkin("2026-12-28")))[0],409)
                        self.assertEqual((await call("DELETE",f"/habits/{hid}",cookie=other))[0],404)
                        self.assertEqual((await call("DELETE",f"/habits/{hid}"))[0],204)
                        self.assertEqual((await call("GET","/habits",cookie=other))[1]["habits"],[])
        async def inline(fn,*args,**kwargs):
            return fn(*args)
        with patch("anyio.to_thread.run_sync",inline):
            asyncio.run(run())

    def test_concurrent_focus_start(self):
        with tempfile.TemporaryDirectory() as temp:
            db=create_app(Settings(database_url="sqlite:///"+str(Path(temp)/"race.db"))).state.db
            db.initialize()
            with db.connection() as conn:
                db.execute(conn,"INSERT INTO users(id,email,name,password_hash,created_at) VALUES (?,?,?,?,?)",("owner","race@example.test","Owner",hash_password("password-123456"),"2026-12-25"))
            svc=Execution(db)
            barrier=Barrier(4)
            def start(_):
                barrier.wait(timeout=10)
                try:
                    svc.start_focus("owner",FocusStart())
                    return 201
                except HTTPException as exc:
                    return exc.status_code
            with ThreadPoolExecutor(max_workers=4) as pool:
                self.assertEqual(sorted(pool.map(start,range(4))),[201,409,409,409])
            with db.connection() as conn:
                self.assertEqual(conn.execute("SELECT COUNT(*) FROM focus_sessions").fetchone()[0],1)

    def test_phase3_upgrade(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/"phase3.db"
            with closing(sqlite3.connect(path)) as conn, conn:
                conn.execute("PRAGMA foreign_keys=ON")
                conn.execute("CREATE TABLE schema_migrations(version TEXT PRIMARY KEY)")
                for part in sorted((Path(__file__).resolve().parents[1]/"migrations").glob("00[123]*.sql")):
                    conn.executescript(part.read_text())
                    conn.execute("INSERT INTO schema_migrations VALUES (?)",(part.name,))
                conn.execute("INSERT INTO users(id,email,name,password_hash,created_at) VALUES (?,?,?,?,?)",("owner","test@example.test","Owner",hash_password("password-123456"),"2026-12-25"))
                conn.execute("INSERT INTO tasks(id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)",("task","owner","Keep","2026-12-25","2026-12-25"))
                conn.execute("INSERT INTO time_blocks(id,user_id,task_id,title,start_at,end_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)",("block","owner","task","Keep block","2026-12-25T04:30:00+00:00","2026-12-25T05:30:00+00:00","2026-12-25","2026-12-25"))
            db=create_app(Settings(database_url="sqlite:///"+str(path))).state.db
            db.initialize()
            db.initialize()
            with db.connection() as conn:
                self.assertEqual(conn.execute("SELECT task_id FROM time_blocks WHERE id='block'").fetchone()[0],"task")
                self.assertEqual(conn.execute("SELECT title FROM tasks WHERE id='task'").fetchone()[0],"Keep")
                self.assertEqual(
                    {row[0] for row in conn.execute("SELECT version FROM schema_migrations")},
                    {path.name for path in (Path(__file__).resolve().parents[1] / "migrations").glob("*.sql")},
                )
                self.assertEqual(conn.execute("PRAGMA foreign_key_check").fetchall(),[])

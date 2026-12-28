"""Phase 3 API integration tests, including an upgrade of a Phase 2 database."""
import asyncio
import sqlite3
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from threading import Barrier
from datetime import date
from pathlib import Path
from urllib.parse import urlencode
from unittest.mock import patch
from app.config import Settings
from app.main import create_app
from app.modules.auth.security import hash_password
from app.modules.recurrence.service import RecurrenceService
from app.modules.recurrence.schemas import RuleInput
from test_auth import request

class PlanningTests(unittest.TestCase):
    def test_planning_workflows(self):
        async def run():
            with tempfile.TemporaryDirectory() as tmp:
                config=Settings(database_url="sqlite:///"+str(Path(tmp)/"planning.db"))
                app=create_app(config)
                async with app.router.lifespan_context(app):
                    async def register(email):
                        status,headers,_=await request(app,"POST","/api/v1/auth/register",{"name":"Tester","email":email,"password":"safe-password-8765"})
                        self.assertEqual(status,201)
                        return headers[b"set-cookie"].decode().split(";")[0]
                    owner=await register("planning-owner@example.test")
                    stranger=await register("planning-stranger@example.test")
                    async def call(method,path,payload=None,cookie=owner,**kwargs):
                        status,_,body=await request(app,method,"/api/v1"+path,payload,cookie=cookie,**kwargs)
                        return status,body
                    self.assertEqual((await call("GET","/recurrence-rules",cookie=None))[0],401)
                    self.assertEqual((await call("PATCH","/settings",{"timezone":"Not/AZone"}))[0],422)
                    for invalid_zone in ("localtime","Factory","posix/Asia/Kolkata","right/UTC"):
                        self.assertEqual((await call("PATCH","/settings",{"timezone":invalid_zone}))[0],422)
                    self.assertEqual((await call("PATCH","/settings",{"timezone":"Asia/Calcutta"}))[1],{"timezone":"Asia/Kolkata"})
                    self.assertEqual((await call("GET","/settings"))[1],{"timezone":"Asia/Kolkata"})
                    self.assertEqual((await call("GET","/settings",cookie=stranger))[1],{"timezone":None})
                    _,project=await call("POST","/projects",{"name":"Planning"})
                    pid=project["id"]
                    base={"title":"Daily practice","start_date":"2026-12-23","frequency":"daily","project_id":pid,"due_on_occurrence":True}
                    self.assertEqual((await call("POST","/recurrence-rules",base,cookie=stranger))[0],404)
                    self.assertEqual((await call("POST","/recurrence-rules",{**base,"frequency":"weekdays","weekdays":[]}))[0],422)
                    code,rule=await call("POST","/recurrence-rules",base)
                    self.assertEqual(code,201);rid=rule["id"]
                    self.assertEqual((await call("GET","/recurrence-rules",cookie=stranger))[1],[])
                    self.assertEqual((await call("PATCH","/recurrence-rules/"+rid+"/active",{"active":False},cookie=stranger))[0],404)
                    self.assertEqual((await call("POST","/recurrence-rules/generate",{"timezone":"UTC"},origin="https://evil.test"))[0],403)
                    with patch("app.modules.recurrence.service.local_today",return_value=date(2026,12,25)) as clock:
                        status,gen=await call("POST","/recurrence-rules/generate",{"timezone":"UTC"})
                        self.assertEqual((status,gen["generated"]),(200,7))
                        clock.assert_called_with("Asia/Kolkata")
                        self.assertEqual((await call("POST","/recurrence-rules/generate",{"timezone":"Asia/Calcutta"},cookie=stranger))[0],200)
                        self.assertEqual((await call("POST","/recurrence-rules/generate",{"timezone":"UTC"}))[1]["generated"],0)
                        _,tasks=await call("GET","/tasks")
                        self.assertEqual(len(tasks),7)
                        self.assertEqual({t["planned_date"] for t in tasks},{"2026-12-"+str(d) for d in range(25,32)})
                        self.assertTrue(all(t["recurrence_id"]==rid and t["due_date"]==t["occurrence_date"] for t in tasks))
                        old=tasks[0];self.assertEqual((await call("DELETE","/tasks/"+old["id"]))[0],204)
                        self.assertEqual((await call("POST","/recurrence-rules/generate",{"timezone":"UTC"}))[1]["generated"],0)
                        self.assertEqual((await call("PUT","/recurrence-rules/"+rid,{**base,"title":"Updated future"}))[0],200)
                        self.assertTrue(all(t["title"]=="Daily practice" for t in (await call("GET","/tasks"))[1]))
                        self.assertEqual((await call("PATCH","/recurrence-rules/"+rid+"/active",{"active":False}))[0],200)
                        _,weekly=await call("POST","/recurrence-rules",{"title":"Weekly","start_date":"2026-12-25","frequency":"weekly"})
                        _,weekdays=await call("POST","/recurrence-rules",{"title":"Weekdays","start_date":"2026-12-25","frequency":"weekdays","weekdays":[0,2,4]})
                        _,ended=await call("POST","/recurrence-rules",{"title":"Limited","start_date":"2026-12-25","end_date":"2026-12-26","frequency":"daily"})
                        self.assertEqual((await call("POST","/recurrence-rules/generate",{"timezone":"UTC"}))[1]["generated"],6)
                        _,tasks=await call("GET","/tasks")
                        self.assertEqual(sum(t["recurrence_id"]==weekly["id"] for t in tasks),1)
                        self.assertEqual(sum(t["recurrence_id"]==weekdays["id"] for t in tasks),3)
                        self.assertEqual(sum(t["recurrence_id"]==ended["id"] for t in tasks),2)
                    with patch("app.modules.recurrence.service.local_today",return_value=date(2027,1,1)):
                        self.assertEqual((await call("PATCH","/recurrence-rules/"+rid+"/active",{"active":True}))[0],200)
                        self.assertEqual((await call("PATCH","/projects/"+pid,{"archived":True}))[0],200)
                        self.assertEqual((await call("POST","/recurrence-rules/generate",{"timezone":"UTC"}))[1]["generated"],4)
                        self.assertEqual((await call("PATCH","/projects/"+pid,{"archived":False}))[0],200)
                        self.assertEqual((await call("POST","/recurrence-rules/generate",{"timezone":"UTC"}))[1]["generated"],7)
                    _,tasks=await call("GET","/tasks")
                    linked=next(t for t in tasks if t["recurrence_id"]==rid)
                    self.assertEqual(linked["title"],"Updated future")
                    block={"title":"Deep work","task_id":linked["id"],"start_at":"2026-12-25T10:00:00+05:30","end_at":"2026-12-25T11:30:00+05:30"}
                    self.assertEqual((await call("POST","/time-blocks",block,cookie=stranger))[0],404)
                    self.assertEqual((await call("POST","/time-blocks",{**block,"end_at":"2026-12-25T09:00:00+05:30"}))[0],422)
                    self.assertEqual((await call("POST","/time-blocks",{**block,"start_at":"2026-12-25T10:00:00"}))[0],422)
                    code,b=await call("POST","/time-blocks",block)
                    self.assertEqual(code,201);bid=b["id"];self.assertIn("04:30:00",b["start_at"])
                    range_q="?"+urlencode({"start_at":"2026-12-25T00:00:00+05:30","end_at":"2026-12-26T00:00:00+05:30"})
                    self.assertEqual(len((await call("GET","/time-blocks"+range_q))[1]),1)
                    self.assertEqual((await call("GET","/time-blocks"+range_q,cookie=stranger))[1],[])
                    self.assertEqual((await call("PUT","/time-blocks/"+bid,block,cookie=stranger))[0],404)
                    self.assertEqual((await call("DELETE","/time-blocks/"+bid,cookie=stranger))[0],404)
                    edited={**block,"title":"Moved","start_at":"2026-12-25T23:00:00+05:30","end_at":"2026-12-26T01:00:00+05:30"}
                    self.assertEqual((await call("PUT","/time-blocks/"+bid,edited))[0],200)
                    next_q="?"+urlencode({"start_at":"2026-12-26T00:00:00+05:30","end_at":"2026-12-27T00:00:00+05:30"})
                    self.assertEqual(len((await call("GET","/time-blocks"+next_q))[1]),1)
                    self.assertEqual((await call("DELETE","/projects/"+pid))[0],204)
                    self.assertIsNone(next(r for r in (await call("GET","/recurrence-rules"))[1] if r["id"]==rid)["project_id"])
                    self.assertEqual((await call("DELETE","/recurrence-rules/"+rid))[0],204)
                    self.assertIsNone((await call("GET","/tasks/"+linked["id"]))[1]["recurrence_id"])
                    self.assertEqual((await call("DELETE","/tasks/"+linked["id"]))[0],204)
                    self.assertIsNone((await call("GET","/time-blocks"+next_q))[1][0]["task_id"])
                    self.assertEqual((await call("DELETE","/time-blocks/"+bid))[0],204)
                    self.assertEqual((await call("GET","/time-blocks"+next_q))[1],[])
        async def inline(fn,*args,**kwargs): return fn(*args)
        with patch("anyio.to_thread.run_sync",inline): asyncio.run(run())

    def test_upgrade_preserves_existing_tasks(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"existing.db"
            with closing(sqlite3.connect(path)) as conn, conn:
                conn.execute("CREATE TABLE schema_migrations(version TEXT PRIMARY KEY)")
                for part in ["001_foundation.sql","002_tasks_and_projects.sql"]:
                    conn.executescript((Path(__file__).resolve().parents[1]/"migrations"/part).read_text())
                    conn.execute("INSERT INTO schema_migrations VALUES (?)",(part,))
                conn.execute("INSERT INTO users(id,email,name,password_hash,created_at) VALUES (?,?,?,?,?)",("original","existing@example.test","Existing",hash_password("password-123456"),"2026-12-24"))
                conn.execute("INSERT INTO tasks(id,user_id,title,created_at,updated_at) VALUES (?,?,?,?,?)",("task-original","original","Existing task","2026-12-24","2026-12-24"))
            app=create_app(Settings(database_url="sqlite:///"+str(path)))
            app.state.db.initialize()
            app.state.db.initialize()
            with app.state.db.connection() as conn:
                row=conn.execute("SELECT title,recurrence_id FROM tasks WHERE id='task-original'").fetchone()
                self.assertEqual(row["title"],"Existing task");self.assertIsNone(row["recurrence_id"])
                self.assertEqual(
                    {row[0] for row in conn.execute("SELECT version FROM schema_migrations")},
                    {path.name for path in (Path(__file__).resolve().parents[1] / "migrations").glob("*.sql")},
                )


    def test_simultaneous_generators_do_not_duplicate(self):
        with tempfile.TemporaryDirectory() as tmp:
            app=create_app(Settings(database_url="sqlite:///"+str(Path(tmp)/"concurrent.db")))
            db=app.state.db
            db.initialize()
            with db.connection() as conn:
                db.execute(conn,"INSERT INTO users(id,email,name,password_hash,created_at) VALUES (?,?,?,?,?)",("generator","generator@example.test","Generator",hash_password("password-123456"),"2026-12-24"))
            service=RecurrenceService(db)
            rule=service.create("generator",RuleInput(title="Daily",start_date=date(2026,12,25)))
            barrier=Barrier(4)
            def generate():
                barrier.wait(timeout=10)
                return service.generate("generator","Asia/Kolkata")["generated"]
            with patch("app.modules.recurrence.service.local_today",return_value=date(2026,12,25)):
                with ThreadPoolExecutor(max_workers=4) as pool:
                    counts=list(pool.map(lambda _:generate(),range(4)))
            self.assertEqual(sum(counts),7)
            with db.connection() as conn:
                self.assertEqual(db.execute(conn,"SELECT COUNT(*) AS n FROM tasks WHERE recurrence_id=?",(rule["id"],)).fetchone()["n"],7)
                self.assertEqual(db.execute(conn,"SELECT COUNT(*) AS n FROM recurrence_occurrences WHERE rule_id=?",(rule["id"],)).fetchone()["n"],7)

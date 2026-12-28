"""Reconciliation and migration tests for real reporting records."""
import asyncio
from contextlib import closing
from datetime import date, datetime, timedelta, UTC
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
from zoneinfo import ZoneInfo

from app.config import Settings
from app.main import create_app
from app.modules.auth.security import hash_password
from app.modules.insights.service import local_midnight, period_bounds, split_interval, InsightsService
from app.modules.execution.service import Execution
from app.modules.execution.schemas import FocusStart
from test_auth import request


def utc(value):
    return datetime.fromisoformat(value.replace("Z","+00:00"))


class InsightsTests(unittest.TestCase):
    def test_local_boundaries_and_periods(self):
        self.assertEqual(period_bounds(date(2026,12,26),"week"),(date(2026,12,21),date(2026,12,28)))
        self.assertEqual(period_bounds(date(2024,2,29),"month"),(date(2024,2,1),date(2024,3,1)))
        ny=ZoneInfo("America/New_York")
        spring=date(2026,3,8)
        autumn=date(2026,11,1)
        self.assertEqual(local_midnight(spring+timedelta(days=1),ny)-local_midnight(spring,ny),timedelta(hours=23))
        self.assertEqual(local_midnight(autumn+timedelta(days=1),ny)-local_midnight(autumn,ny),timedelta(hours=25))
        apia=ZoneInfo("Pacific/Apia")
        self.assertEqual(local_midnight(date(2011,12,30),apia),local_midnight(date(2011,12,31),apia))
        santiago=ZoneInfo("America/Santiago")
        self.assertEqual(local_midnight(date(2026,9,6),santiago).astimezone(santiago).hour,1)
        bounds=[("a",utc("2026-12-24T18:30:00Z"),utc("2026-12-25T18:30:00Z")),("b",utc("2026-12-25T18:30:00Z"),utc("2026-12-26T18:30:00Z"))]
        self.assertEqual(list(split_interval(utc("2026-12-25T18:20:00Z"),utc("2026-12-25T18:40:00Z"),bounds)),[("a",600),("b",600)])

    def test_report_reconciles_and_isolates_accounts(self):
        async def run():
            with tempfile.TemporaryDirectory() as tmp:
                app=create_app(Settings(database_url="sqlite:///"+str(Path(tmp)/"report.db")))
                current=utc("2026-12-24T18:20:00Z")
                with patch("app.modules.execution.service.clock",side_effect=lambda:current):
                    async with app.router.lifespan_context(app):
                        async def register(email):
                            code,headers,body=await request(app,"POST","/api/v1/auth/register",{"name":"Review","email":email,"password":"disposable-password-123"})
                            self.assertEqual(code,201)
                            return headers[b"set-cookie"].decode().split(";")[0],body["id"]
                        owner,uid=await register("owner@example.test")
                        other,oid=await register("other@example.test")
                        async def call(method,path,payload=None,cookie=owner,**kw):
                            code,_,body=await request(app,method,"/api/v1"+path,payload,cookie=cookie,**kw)
                            return code,body
                        self.assertEqual((await call("GET","/insights",cookie=None))[0],401)
                        self.assertEqual((await call("GET","/insights?period=year"))[0],422)
                        self.assertEqual((await call("GET","/insights?anchor=0001-01-01"))[0],422)
                        self.assertEqual((await call("PATCH","/settings",{"timezone":"Asia/Calcutta"}))[0],200)
                        _,project=await call("POST","/projects",{"name":"Study"})
                        pid=project["id"]
                        _,state=await call("POST","/focus/start",{"minutes":60,"project_id":pid})
                        sid=state["active"]["id"]
                        current=utc("2026-12-24T18:35:00Z")
                        self.assertEqual((await call("POST",f"/focus/{sid}/pause"))[1]["active"]["elapsed_seconds"],900)
                        current=utc("2026-12-25T01:00:00Z")
                        await call("POST",f"/focus/{sid}/resume")
                        current=utc("2026-12-25T01:10:00Z")
                        self.assertEqual((await call("POST",f"/focus/{sid}/stop"))[1]["history"][0]["elapsed_seconds"],1500)

                        db=app.state.db
                        svc=Execution(db)
                        # Fixtures emulate Phase 4 records with no segment history
                        # and unrelated data belonging to a second account.
                        with db.connection() as conn:
                            def insert(table,fields):
                                svc.insert(conn,table,fields)
                            def instant(dt):
                                return utc(dt).isoformat(timespec="seconds")
                            def focus(id,ownerid,start,end,elapsed,kind="focus",project_id=None,project_name=None):
                                insert("focus_sessions",{"id":id,"user_id":ownerid,"kind":kind,"status":"stopped","target_seconds":max(60,elapsed),"elapsed_seconds":elapsed,"started_at":instant(start),"ended_at":instant(end),"project_id":project_id,"project_name":project_name})
                            focus("legacy-continuous",uid,"2026-12-25T18:20:00Z","2026-12-25T18:40:00Z",1200,project_name="Old project")
                            focus("legacy-paused",uid,"2026-12-25T19:00:00Z","2026-12-26T00:00:00Z",600)
                            focus("break",uid,"2026-12-25T02:00:00Z","2026-12-25T02:05:00Z",300,kind="break")
                            focus("stranger-focus",oid,"2026-12-25T03:00:00Z","2026-12-25T04:00:00Z",3600,project_name="Private")
                            def block(id,ownerid,start,end):
                                insert("time_blocks",{"id":id,"user_id":ownerid,"title":id,"start_at":instant(start),"end_at":instant(end),"created_at":instant(start),"updated_at":instant(start)})
                            block("overnight",uid,"2026-12-24T18:00:00Z","2026-12-24T19:00:00Z")
                            block("overlap",uid,"2026-12-24T18:45:00Z","2026-12-24T19:30:00Z")
                            block("future",uid,"2026-12-27T03:00:00Z","2026-12-27T04:00:00Z")
                            block("private-block",oid,"2026-12-25T03:00:00Z","2026-12-25T04:00:00Z")
                            def task(id,ownerid,created,planned=None,completed=None,parent=None,archived=None):
                                insert("tasks",{"id":id,"user_id":ownerid,"title":id,"created_at":instant(created),"updated_at":instant(created),"planned_date":planned,"completed_at":instant(completed) if completed else None,"status":"completed" if completed else "todo","parent_task_id":parent,"archived_at":instant(archived) if archived else None})
                            task("done",uid,"2026-12-21T00:00:00Z","2026-12-22","2026-12-25T05:00:00Z",archived="2026-12-26T08:00:00Z")
                            task("new",uid,"2026-12-25T04:00:00Z","2026-12-27")
                            task("local-edge",uid,"2026-12-20T19:00:00Z")
                            task("child",uid,"2026-12-25T04:00:00Z",completed="2026-12-25T05:00:00Z",parent="done")
                            task("private-task",oid,"2026-12-25T04:00:00Z",completed="2026-12-25T05:00:00Z")
                            def habit(id,ownerid,created,start,freq="daily",days="[]",archive=None):
                                insert("habits",{"id":id,"user_id":ownerid,"title":id,"created_at":instant(created),"updated_at":instant(created),"start_date":start,"frequency":freq,"weekdays":days,"archived_at":instant(archive) if archive else None})
                            habit("daily",uid,"2026-12-22T00:00:00Z","2026-12-20")
                            habit("weekend",uid,"2026-12-21T00:00:00Z","2026-12-21","weekdays","[5,6]")
                            habit("archived",uid,"2026-12-21T00:00:00Z","2026-12-21",archive="2026-12-25T00:00:00Z")
                            habit("private-habit",oid,"2026-12-21T00:00:00Z","2026-12-21")
                            for h,o,d in [("daily",uid,"2026-12-22"),("daily",uid,"2026-12-26"),("weekend",uid,"2026-12-26"),("archived",uid,"2026-12-22"),("private-habit",oid,"2026-12-22")]:
                                insert("habit_checkins",{"habit_id":h,"user_id":o,"local_date":d,"created_at":d+"T00:00:00+00:00"})
                        current=utc("2026-12-26T11:50:00Z")
                        _,state=await call("POST","/focus/start",{"minutes":1,"project_id":pid})
                        expired_id=state["active"]["id"]
                        current=utc("2026-12-26T12:00:00Z")
                        await call("POST","/goals",{"title":"Master graph algorithms","target":20,"current_value":10,"milestones":[{"title":"BFS","completed":True},{"title":"DP"}]})
                        await call("POST","/goals",{"title":"Private goal","target":10},cookie=other)
                        status,report=await call("GET","/insights?timezone=UTC")
                        self.assertEqual(status,200)
                        self.assertEqual(report["timezone"],"Asia/Kolkata")
                        self.assertEqual((report["start_date"],report["end_date"]),("2026-12-21","2026-12-27"))
                        self.assertEqual(len(report["days"]),7)
                        days={d["date"]:d for d in report["days"]}
                        self.assertEqual(days["2026-12-24"]["planned_seconds"],1800)
                        self.assertEqual(days["2026-12-25"]["planned_seconds"],4500)
                        self.assertEqual(days["2026-12-27"]["planned_seconds"],3600)
                        self.assertEqual(days["2026-12-24"]["focus_seconds"],600)
                        self.assertEqual(days["2026-12-25"]["focus_seconds"],1500)
                        self.assertEqual(days["2026-12-26"]["focus_seconds"],1260)
                        self.assertEqual(days["2026-12-26"]["legacy_focus_seconds"],600)
                        totals=report["summary"]
                        self.assertEqual(totals["planned_seconds"],9900)
                        self.assertEqual(totals["focus_seconds"],3360)
                        self.assertEqual(totals["sessions_ended"],4)
                        self.assertEqual(totals["tasks_created"],3)
                        self.assertEqual(totals["tasks_completed"],1)
                        self.assertEqual(totals["tasks_planned"],2)
                        self.assertEqual((totals["habits_checked"],totals["habits_scheduled"]),(3,6))
                        self.assertEqual(days["2026-12-27"]["habits_scheduled"],0)
                        self.assertEqual(sum(p["focus_seconds"] for p in report["projects"]),totals["focus_seconds"])
                        self.assertEqual({p["name"]:p["focus_seconds"] for p in report["projects"]},{"Study":1560,"Old project (deleted)":1200,"Unassigned":600})
                        self.assertEqual([g["title"] for g in report["goals"]],["Master graph algorithms"])
                        self.assertEqual(report["goals"][0]["milestones_completed"],1)
                        for metric,value in totals.items():
                            self.assertEqual(sum(d[metric] for d in report["days"]),value)
                        # Re-read idempotently after auto-expiry.
                        self.assertEqual((await call("GET","/insights?timezone=UTC"))[1]["summary"],totals)
                        with db.connection() as conn:
                            rows=conn.execute("SELECT start_at,end_at,elapsed_seconds FROM focus_segments WHERE session_id=? ORDER BY start_at",(sid,)).fetchall()
                            self.assertEqual([r["elapsed_seconds"] for r in rows],[900,600])
                            self.assertEqual(conn.execute("SELECT elapsed_seconds FROM focus_segments WHERE session_id=?",(expired_id,)).fetchone()[0],60)
                        _,month=await call("GET","/insights?period=month&anchor=2026-12-26")
                        self.assertEqual(len(month["days"]),31)
                        self.assertEqual(month["summary"]["focus_seconds"],totals["focus_seconds"])
                        _,empty=await call("GET","/insights?anchor=2026-11-01")
                        self.assertFalse(any(empty["summary"].values()))
                        _,private=await call("GET","/insights?timezone=Asia%2FCalcutta",cookie=other)
                        self.assertEqual(private["summary"]["focus_seconds"],3600)
                        self.assertEqual(private["summary"]["tasks_completed"],1)
                        self.assertEqual([g["title"] for g in private["goals"]],["Private goal"])
                        self.assertNotIn("Study",[p["name"] for p in private["projects"]])
        async def inline(fn,*args,**kwargs):
            return fn(*args)
        with patch("anyio.to_thread.run_sync",inline):
            asyncio.run(run())

    def test_phase4_upgrade_preserves_active_and_legacy(self):
        with tempfile.TemporaryDirectory() as tmp:
            path=Path(tmp)/"phase4.db"
            with closing(sqlite3.connect(path)) as conn,conn:
                conn.execute("PRAGMA foreign_keys=ON")
                conn.execute("CREATE TABLE schema_migrations(version TEXT PRIMARY KEY)")
                for part in sorted((Path(__file__).resolve().parents[1]/"migrations").glob("00[1234]*.sql")):
                    conn.executescript(part.read_text())
                    conn.execute("INSERT INTO schema_migrations VALUES (?)",(part.name,))
                conn.execute("INSERT INTO users(id,email,name,password_hash,created_at) VALUES (?,?,?,?,?)",("owner","test@example.test","Owner",hash_password("password-123456"),"2026-12-25T00:00:00+00:00"))
                conn.execute("""INSERT INTO focus_sessions(id,user_id,kind,status,target_seconds,elapsed_seconds,started_at,active_started_at)
                    VALUES ('active','owner','focus','running',600,120,'2026-12-25T10:00:00+00:00','2026-12-25T11:00:00+00:00')""")
            db=create_app(Settings(database_url="sqlite:///"+str(path))).state.db
            db.initialize();db.initialize()
            with patch("app.modules.execution.service.clock",return_value=utc("2026-12-25T11:03:00Z")):
                state=Execution(db).focus_action("owner","active","stop")
                self.assertEqual(state["history"][0]["elapsed_seconds"],300)
                report=InsightsService(db).report("owner","week",date(2026,12,25),"UTC")
                self.assertEqual(report["summary"]["focus_seconds"],300)
                self.assertEqual(report["summary"]["legacy_focus_seconds"],120)
            with db.connection() as conn:
                self.assertEqual(conn.execute("SELECT elapsed_seconds FROM focus_segments WHERE session_id='active'").fetchone()[0],180)
                self.assertEqual(
                    {row[0] for row in conn.execute("SELECT version FROM schema_migrations")},
                    {path.name for path in (Path(__file__).resolve().parents[1] / "migrations").glob("*.sql")},
                )
                self.assertEqual(conn.execute("PRAGMA foreign_key_check").fetchall(),[])

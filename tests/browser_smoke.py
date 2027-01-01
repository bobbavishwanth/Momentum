"""Disposable browser integration check. Requires Python playwright and Chromium.
Run after npm run build, with FastAPI and uvicorn installed. No real account/database is used.
"""
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
import httpx
if not os.getenv("MOMENTUM_HTTP_ONLY"):
    from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[1]
with tempfile.TemporaryDirectory() as temp:
    temp=Path(temp)
    import socket
    for port in (3000, 8000):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", port))
    env={**os.environ,"APP_ENV":"development","DATABASE_URL":"sqlite:///"+str(temp/"smoke.db"),"PUBLIC_ORIGIN":"http://localhost:3000","NEXT_TELEMETRY_DISABLED":"1"}
    with (temp/"backend.log").open("w+") as backend_log,(temp/"frontend.log").open("w+") as frontend_log:
        backend=subprocess.Popen([sys.executable,"-m","uvicorn","app.main:app","--host","127.0.0.1","--port","8000"],cwd=ROOT/"backend",env=env,stdout=backend_log,stderr=subprocess.STDOUT)
        frontend=subprocess.Popen(["node","node_modules/next/dist/bin/next","start","--hostname","127.0.0.1","--port","3000"],cwd=ROOT/"frontend",env=env,stdout=frontend_log,stderr=subprocess.STDOUT)
        try:
            with httpx.Client(trust_env=False) as client:
                for i in range(80):
                    if backend.poll() is not None or frontend.poll() is not None:
                        raise RuntimeError("A disposable server exited before the smoke test")
                    try:
                        response=client.get("http://127.0.0.1:3000/api/v1/health",timeout=1)
                        if response.status_code==200: break
                    except httpx.HTTPError: pass
                    time.sleep(.25)
                else: raise RuntimeError("Local services did not become ready")
            # Exercise actual production frontend proxy and backend through HTTP.
            with httpx.Client(base_url="http://localhost:3000",headers={"X-Momentum-Client":"web","Origin":"http://localhost:3000"},trust_env=False) as http:
                def check(method,path,payload=None):
                    result=http.request(method,path,json=payload)
                    result.raise_for_status()
                    return result.json() if result.content and "json" in result.headers.get("content-type","") else result
                day=datetime.now(ZoneInfo("Asia/Kolkata")).date().isoformat()
                check("POST","/api/v1/auth/register",{"name":"HTTP Tester","email":"http@example.test","password":"disposable-test-password"})
                assert check("GET","/api/v1/habits?timezone=Asia%2FCalcutta")["today"]==day
                assert check("PATCH","/api/v1/settings",{"timezone":"Asia/Calcutta"})["timezone"]=="Asia/Kolkata"
                check("POST","/api/v1/recurrence-rules",{"title":"HTTP Daily","start_date":day})
                assert check("POST","/api/v1/recurrence-rules/generate",{"timezone":"Asia/Kolkata"})["generated"]==7
                assert check("POST","/api/v1/recurrence-rules/generate",{"timezone":"Asia/Kolkata"})["generated"]==0
                task=next(t for t in check("GET","/api/v1/tasks") if t["planned_date"]==day)
                block=check("POST","/api/v1/time-blocks",{"title":"HTTP block","task_id":task["id"],"start_at":day+"T09:00:00+05:30","end_at":day+"T10:30:00+05:30"})
                from urllib.parse import urlencode
                from datetime import timedelta
                tomorrow=(datetime.fromisoformat(day)+timedelta(days=1)).date().isoformat()
                query=urlencode({"start_at":day+"T00:00:00+05:30","end_at":tomorrow+"T00:00:00+05:30"})
                assert check("GET","/api/v1/time-blocks?"+query)[0]["id"]==block["id"]
                data=check("POST","/api/v1/workspace/bootstrap",{"view":"today","timezone":"UTC"})
                assert data["timezone"]=="Asia/Kolkata" and data["blocks"][0]["id"]==block["id"]
                assert data["tasks"]==check("GET","/api/v1/tasks?include_archived=true")
                # Phase 4: verify the new modules through the real frontend proxy.
                goal=check("POST","/api/v1/goals",{"title":"HTTP goal","unit":"problems","baseline":0,"current_value":0,"target":10,"task_ids":[task["id"]],"milestones":[{"title":"First step"}]})
                assert check("PATCH","/api/v1/goals/"+goal["id"]+"/progress",{"current_value":5})["current_value"]==5
                habit=check("POST","/api/v1/habits",{"title":"HTTP habit","start_date":day})
                habit_id=habit["id"]
                checked=check("PUT","/api/v1/habits/"+habit_id+"/check-in",{"date":day,"completed":True,"timezone":"Asia/Kolkata"})
                assert checked["checked_today"] and checked["streak"]==1
                assert check("PUT","/api/v1/habits/"+habit_id+"/check-in",{"date":day,"completed":True,"timezone":"Asia/Kolkata"})["total_checkins"]==1
                focus=check("POST","/api/v1/focus/start",{"kind":"focus","minutes":1,"task_id":task["id"]})
                sid=focus["active"]["id"]
                assert check("GET","/api/v1/focus")["active"]["id"]==sid
                assert check("POST","/api/v1/focus/"+sid+"/pause")["active"]["status"]=="paused"
                assert check("POST","/api/v1/focus/"+sid+"/resume")["active"]["status"]=="running"
                time.sleep(1.2)
                stopped=check("POST","/api/v1/focus/"+sid+"/stop")
                assert stopped["active"] is None and stopped["history"][0]["id"]==sid
                assert stopped["today_focus_sessions"]==1
                report=check("GET","/api/v1/insights?period=week&timezone=Asia%2FCalcutta")
                assert len(report["days"])==7
                assert report["summary"]["sessions_ended"]==1
                assert report["summary"]["focus_seconds"]==stopped["history"][0]["elapsed_seconds"]
                assert report["summary"]["planned_seconds"]>=5400
                assert report["summary"]["habits_checked"]==1
                assert sum(p["focus_seconds"] for p in report["projects"])==report["summary"]["focus_seconds"]
                assert any(g["id"]==goal["id"] for g in report["goals"])
                month=check("GET","/api/v1/insights?period=month&timezone=Asia%2FCalcutta")
                assert 28<=len(month["days"])<=31
                assert month["summary"]["focus_seconds"]==report["summary"]["focus_seconds"]
                for route in ("/","/calendar","/recurring","/settings","/focus","/goals","/habits","/insights"):
                    assert check("GET",route).status_code==200
                print("PASS: production Next.js proxy, live registration, preferences, recurrence generation, deduplication, linked block, goal progress, habit check-in, focus lifecycle, weekly/monthly insights and page routes")
            if os.getenv("MOMENTUM_HTTP_ONLY"):
                sys.exit(0)
            with sync_playwright() as playwright:
                browser=playwright.chromium.launch(headless=True,executable_path=shutil.which("chromium") or shutil.which("google-chrome"),args=["--no-sandbox"])
                page=browser.new_page(viewport={"width":1440,"height":950},timezone_id="Asia/Kolkata")
                page.on("pageerror",lambda exc: print("PAGE ERROR:",exc))
                page.goto("http://localhost:3000/")
                page.get_by_role("button",name="Create an account").click()
                page.get_by_label("Name",exact=True).fill("Preview Tester")
                page.get_by_label("Email",exact=True).fill("preview@example.test")
                page.get_by_label("Password",exact=True).fill("disposable-test-password")
                page.get_by_role("button",name="Create account",exact=True).click()
                expect(page.get_by_role("heading",name="Today.")).to_be_visible(timeout=20000)
                # A fresh signed-in page should render from one bootstrap without a second load.
                requests=[]
                def record(req):
                    if "/api/v1/" in req.url:
                        path=req.url.split("/api/v1/")[1].split("?")[0]
                        if path not in ("focus", "habits"):
                            requests.append((path, req.post_data_json["view"] if path=="workspace/bootstrap" else None))
                page.on("request",record)
                page.reload()
                expect(page.get_by_role("button",name="Add task",exact=True).first).to_be_visible()
                assert requests==[("workspace/bootstrap","today")], requests
                requests.clear()
                page.goto("http://localhost:3000/?page=new-task")
                expect(page.get_by_label("Task title",exact=True)).to_be_visible()
                assert requests==[("workspace/bootstrap","new-task")], requests
                page.keyboard.press("Escape")
                expect(page.get_by_role("button",name="Add task",exact=True).first).to_be_visible()
                assert requests==[("workspace/bootstrap","new-task"),("workspace/bootstrap","today")], requests
                page.remove_listener("request",record)
                page.set_viewport_size({"width":390,"height":844})
                opener=page.get_by_role("button",name="Open navigation")
                opener.click()
                expect(page.get_by_role("button",name="Close navigation")).to_be_focused()
                page.keyboard.press("Escape")
                expect(opener).to_be_focused()
                add=page.get_by_role("button",name="Add task",exact=True).first
                add.click()
                expect(page.get_by_label("Task title",exact=True)).to_be_focused()
                page.keyboard.press("Escape")
                expect(add).to_be_focused()
                page.set_viewport_size({"width":1440,"height":950})
                page.get_by_role("link",name="Settings",exact=True).click()
                page.get_by_label("IANA time zone").fill("Asia/Kolkata")
                page.get_by_role("button",name="Save time zone").click()
                expect(page.get_by_text("Time zone saved.")).to_be_visible()
                page.get_by_role("link",name="Recurring",exact=True).click()
                page.get_by_role("button",name="New rule",exact=True).click()
                page.get_by_label("Task title").fill("Daily CP practice")
                page.get_by_label("Estimated minutes").fill("60")
                page.get_by_role("button",name="Create rule").click()
                expect(page.get_by_role("heading",name="Daily CP practice")).to_be_visible(timeout=15000)
                page.get_by_role("link",name="Today",exact=True).click()
                expect(page.get_by_role("button",name="Daily CP practice",exact=True)).to_be_visible()
                page.get_by_role("link",name="Calendar",exact=True).click()
                page.get_by_role("button",name="Day",exact=True).click()
                page.get_by_title("Schedule Daily CP practice",exact=True).click()
                expect(page.get_by_label("Title",exact=True)).to_have_value("Daily CP practice")
                day=datetime.now(ZoneInfo("Asia/Kolkata")).date().isoformat()
                page.get_by_label("Start",exact=True).fill(day+"T09:00")
                page.get_by_label("End",exact=True).fill(day+"T10:00")
                page.get_by_role("button",name="Create block").click()
                expect(page.locator(".calendar-block").filter(has_text="Daily CP practice")).to_be_visible(timeout=15000)
                page.locator(".calendar-block").filter(has_text="Daily CP practice").click()
                page.get_by_label("Title",exact=True).fill("Focused CP practice")
                page.get_by_role("button",name="Save changes").click()
                expect(page.locator(".calendar-block").filter(has_text="Focused CP practice")).to_be_visible()
                page.reload()
                expect(page.locator(".calendar-block").filter(has_text="Focused CP practice")).to_be_visible(timeout=15000)
                if os.getenv("MOMENTUM_SMOKE_SCREENSHOT"):
                    page.screenshot(path=os.environ["MOMENTUM_SMOKE_SCREENSHOT"],full_page=True)
                page.set_viewport_size({"width":390,"height":844})
                page.get_by_role("button",name="Day",exact=True).click()
                expect(page.locator(".calendar-block").filter(has_text="Focused CP practice")).to_be_visible()
                if os.getenv("MOMENTUM_SMOKE_MOBILE_SCREENSHOT"):
                    page.screenshot(path=os.environ["MOMENTUM_SMOKE_MOBILE_SCREENSHOT"],full_page=True)
                page.set_viewport_size({"width":1440,"height":950})
                page.get_by_role("link",name="Focus",exact=True).click()
                page.get_by_label("Duration (minutes)").fill("1")
                page.get_by_role("button",name="Start focus",exact=True).click()
                expect(page.get_by_role("button",name="Pause",exact=True)).to_be_visible(timeout=15000)
                page.get_by_role("button",name="Pause",exact=True).click()
                expect(page.get_by_role("button",name="Resume",exact=True)).to_be_visible()
                page.reload()
                expect(page.get_by_role("button",name="Resume",exact=True)).to_be_visible(timeout=15000)
                page.get_by_role("button",name="Stop",exact=True).click()
                expect(page.get_by_text("Stopped",exact=True)).to_be_visible()
                page.get_by_role("link",name="Goals",exact=True).click()
                page.get_by_role("button",name="New goal",exact=True).first.click()
                page.get_by_label("Goal title").fill("Practice goal")
                page.get_by_role("button",name="Create goal",exact=True).click()
                expect(page.get_by_role("heading",name="Practice goal",exact=True)).to_be_visible()
                page.get_by_role("button",name="Update progress",exact=True).click()
                page.get_by_label("Current value").fill("50")
                page.get_by_role("button",name="Save progress",exact=True).click()
                expect(page.get_by_role("progressbar",name="Practice goal progress")).to_have_attribute("aria-valuenow","50")
                page.get_by_role("link",name="Habits",exact=True).click()
                page.get_by_role("button",name="New habit",exact=True).first.click()
                page.get_by_label("Habit name").fill("Daily practice")
                page.get_by_role("button",name="Create habit",exact=True).click()
                page.get_by_role("button",name="Check in today",exact=True).click()
                expect(page.get_by_role("button",name="Checked in · Undo",exact=True)).to_be_visible()
                page.reload()
                expect(page.get_by_role("button",name="Checked in · Undo",exact=True)).to_be_visible(timeout=15000)
                page.get_by_role("link",name="Today",exact=True).click()
                expect(page.get_by_role("button",name="Daily practice",exact=True)).to_have_attribute("aria-pressed","true")
                page.get_by_role("link",name="Insights",exact=True).click()
                expect(page.get_by_role("heading",name="Insights.")).to_be_visible(timeout=15000)
                expect(page.get_by_role("heading",name="Planned vs recorded time")).to_be_visible(timeout=15000)
                page.get_by_role("button",name="Month",exact=True).click()
                expect(page.get_by_role("heading",name="Planned vs recorded time")).to_be_visible(timeout=15000)
                page.get_by_text("Daily records",exact=True).click()
                expect(page.get_by_role("table")).to_be_visible()
                browser.close()
                print("PASS: Sign up, time zone, recurring rule, generated Today task, task-linked block, edit, refresh persistence, mobile day view; timer recovery, goals and habits")
        except Exception:
            backend_log.seek(0);frontend_log.seek(0);print("Backend:",backend_log.read());print("Frontend:",frontend_log.read());raise
        finally:
            frontend.terminate();backend.terminate()
            for proc in (frontend,backend):
                try: proc.wait(timeout=5)
                except subprocess.TimeoutExpired:proc.kill()

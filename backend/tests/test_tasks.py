"""Phase 2 endpoint integration tests using isolated temporary databases."""
import asyncio
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from app.config import Settings
from app.main import create_app
from test_auth import request

class TaskTests(unittest.TestCase):
    def test_task_and_project_lifecycle(self):
        async def run():
            with tempfile.TemporaryDirectory() as tmp:
                config=Settings(database_url="sqlite:///"+str(Path(tmp)/"phase2.db"))
                app=create_app(config)
                async with app.router.lifespan_context(app):
                    async def register(email):
                        code,headers,_=await request(app,"POST","/api/v1/auth/register",{"name":"Tester","email":email,"password":"safe-password-8765"})
                        self.assertEqual(code,201)
                        return headers[b"set-cookie"].decode().split(";")[0]
                    owner=await register("owner@example.com")
                    stranger=await register("other@example.com")
                    async def call(method,path,data=None,cookie=owner,**kwargs):
                        code,_,body=await request(app,method,"/api/v1"+path,data,cookie=cookie,**kwargs)
                        return code,body
                    self.assertEqual((await call("GET","/tasks",cookie=None))[0],401)
                    self.assertEqual((await call("POST","/projects",{"name":"Backend"},origin="https://other.test"))[0],403)
                    code,p=await call("POST","/projects",{"name":"  Backend  ","color":"#315bd7","description":"API work"})
                    self.assertEqual(code,201);self.assertEqual(p["name"],"Backend")
                    pid=p["id"]
                    invalid={"title":"Incomplete","subtasks":["First","  "]}
                    self.assertEqual((await call("POST","/tasks",invalid))[0],422)
                    self.assertEqual((await call("GET","/tasks"))[1],[])
                    code,parent=await call("POST","/tasks",{"title":"Plan","project_id":pid,"subtasks":[" Write ","Review"]})
                    self.assertEqual(code,201)
                    children=[t for t in (await call("GET","/tasks"))[1] if t["parent_task_id"]==parent["id"]]
                    self.assertEqual([t["title"] for t in children],["Write","Review"])
                    self.assertTrue(all(t["project_id"]==pid for t in children))
                    nested={"parent_task_id":parent["id"],"title":"Nested","subtasks":["Too deep"]}
                    self.assertEqual((await call("POST","/tasks",nested))[0],422)
                    self.assertEqual((await call("GET","/tasks",cookie=stranger))[1],[])
                    await call("DELETE","/tasks/"+parent["id"])
                    self.assertEqual((await call("GET","/projects",cookie=stranger))[1],[])
                    self.assertEqual((await call("GET","/projects/"+pid,cookie=stranger))[0],404)
                    code,t=await call("POST","/tasks",{"title":"Implement API","project_id":pid,"planned_date":"2026-12-25","due_date":"2026-12-28","priority":"high","estimated_minutes":90})
                    self.assertEqual(code,201);tid=t["id"]
                    self.assertEqual(t["planned_date"],"2026-12-25");self.assertEqual(t["due_date"],"2026-12-28");self.assertIsNone(t["completed_at"])
                    self.assertEqual((await call("POST","/tasks",{"title":"Bad","due_date":"2026-02-30"}))[0],422)
                    self.assertEqual((await call("POST","/tasks",{"title":"  "}))[0],422)
                    self.assertEqual((await call("POST","/tasks",{"title":"Foreign project","project_id":pid},cookie=stranger))[0],404)
                    self.assertEqual((await call("PATCH","/tasks/"+tid,{"title":"Stolen"},cookie=stranger))[0],404)
                    self.assertEqual((await call("POST","/tasks",{"title":"Foreign parent","parent_task_id":tid},cookie=stranger))[0],404)
                    self.assertEqual((await call("DELETE","/tasks/"+tid,cookie=stranger))[0],404)
                    code,c=await call("POST","/tasks",{"title":"Write tests","parent_task_id":tid});self.assertEqual(code,201)
                    resources=[{"kind":"link","label":"Docs","value":"https://example.com/docs"},{"kind":"note","label":"","value":"Chapter 3"}]
                    path="/tasks/"+c["id"]
                    self.assertEqual((await call("PATCH",path,{"resources":resources}))[1]["resources"],resources)
                    self.assertEqual((await call("PATCH",path,{"resources":[{"kind":"link","value":"javascript:alert(1)"}]}))[0],422)
                    self.assertEqual((await call("GET",path,cookie=stranger))[0],404)
                    self.assertEqual((await call("GET",path))[1]["resources"],resources)
                    self.assertEqual((await call("PATCH",path,{"resources":[]}))[1]["resources"],[])
                    cid=c["id"];self.assertEqual(c["project_id"],pid)
                    self.assertEqual((await call("POST","/tasks",{"title":"Third level","parent_task_id":cid}))[0],422)
                    self.assertEqual((await call("PATCH","/tasks/"+cid,{"due_date":"2026-12-27"}))[0],422)
                    self.assertEqual((await call("PATCH","/tasks/"+cid,{"project_id":None}))[0],422)
                    code,t=await call("PATCH","/tasks/"+tid,{"status":"completed"});self.assertEqual(code,200);self.assertIsNotNone(t["completed_at"])
                    completed_at=t["completed_at"]
                    self.assertEqual((await call("PATCH","/tasks/"+tid,{"title":"Implement and test"}))[1]["completed_at"],completed_at)
                    code,t=await call("PATCH","/tasks/"+tid,{"status":"todo","due_date":None});self.assertEqual(code,200);self.assertIsNone(t["completed_at"]);self.assertIsNone(t["due_date"])
                    code,second=await call("POST","/projects",{"name":"New project"});self.assertEqual(code,201)
                    sid=second["id"]
                    self.assertEqual((await call("PATCH","/tasks/"+tid,{"project_id":sid}))[0],200)
                    self.assertEqual((await call("GET","/tasks/"+cid))[1]["project_id"],sid)
                    self.assertEqual((await call("PATCH","/projects/"+sid,{"archived":True}))[0],200)
                    self.assertEqual((await call("POST","/tasks",{"title":"Can't assign","project_id":sid}))[0],409)
                    self.assertEqual((await call("PATCH","/projects/"+sid,{"archived":False}))[0],200)
                    self.assertEqual((await call("PATCH","/tasks/"+tid,{"archived":True}))[0],200)
                    self.assertEqual((await call("GET","/tasks"))[1],[])
                    self.assertEqual((await call("PATCH","/tasks/"+cid,{"archived":False}))[0],409)
                    self.assertEqual((await call("PATCH","/tasks/"+tid,{"archived":False}))[0],200)
                    self.assertEqual((await call("GET","/tasks/"+cid))[1]["archived_at"],None)
                    self.assertEqual((await call("DELETE","/projects/"+sid))[0],204)
                    self.assertEqual((await call("GET","/tasks/"+tid))[1]["project_id"],None)
                    self.assertEqual((await call("GET","/tasks/"+cid))[1]["project_id"],None)
                app=create_app(config)
                async with app.router.lifespan_context(app):
                    code,_,task=await request(app,"GET","/api/v1/tasks/"+tid,cookie=owner)
                    self.assertEqual(code,200);self.assertEqual(task["title"],"Implement and test")
                    self.assertEqual((await request(app,"DELETE","/api/v1/tasks/"+tid,cookie=owner))[0],204)
                    self.assertEqual((await request(app,"GET","/api/v1/tasks/"+cid,cookie=owner))[0],404)
        async def inline(func,*args,**kwargs): return func(*args)
        with patch("anyio.to_thread.run_sync",inline):
            asyncio.run(run())

if __name__=="__main__":
    unittest.main()

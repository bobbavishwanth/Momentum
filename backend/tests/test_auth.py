"""Integration tests exercising the real ASGI app without network sockets."""
import asyncio
import json
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path
from urllib.parse import urlsplit
from app.config import Settings
from app.main import create_app

async def request(app, method, path, payload=None, cookie=None, origin="http://localhost:3000", client_header=True):
    headers = [(b"host", b"localhost:3000"), (b"content-type", b"application/json")]
    if origin:
        headers.append((b"origin", origin.encode()))
    if client_header:
        headers.append((b"x-momentum-client", b"web"))
    if cookie:
        headers.append((b"cookie", cookie.encode()))
    parsed=urlsplit(path)
    scope = {"type":"http","asgi":{"version":"3.0"},"http_version":"1.1","method":method,
             "scheme":"http","path":parsed.path,"raw_path":parsed.path.encode(),"query_string":parsed.query.encode(),
             "root_path":"","headers":headers,"server":("localhost",3000),"client":("127.0.0.1",10000)}
    sent = False
    messages = []
    async def receive():
        nonlocal sent
        if not sent:
            sent = True
            return {"type":"http.request","body":json.dumps(payload).encode() if payload is not None else b"","more_body":False}
        return {"type":"http.disconnect"}
    async def send(message):
        messages.append(message)
    await app(scope,receive,send)
    start = next(m for m in messages if m["type"]=="http.response.start")
    body = b"".join(m.get("body",b"") for m in messages if m["type"]=="http.response.body")
    return start["status"], dict(start["headers"]), json.loads(body) if body else None

class AuthTests(unittest.TestCase):
    def test_full_session_lifecycle(self):
        async def run():
            with tempfile.TemporaryDirectory() as tmp:
                settings = Settings(database_url="sqlite:///"+str(Path(tmp)/"test.db"))
                payload={"name":"Vishwanth","email":"Example@Example.com","password":"strong-password-2026"}
                app=create_app(settings)
                async with app.router.lifespan_context(app):
                    status,health_headers,body=await request(app,"GET","/api/v1/health")
                    self.assertRegex(health_headers[b"server-timing"], rb"^app;dur=\d+\.\d{2}$")
                    self.assertEqual((status,body["status"]),(200,"ok"))
                    self.assertEqual((await request(app,"GET","/api/v1/auth/me"))[0],401)
                    self.assertEqual((await request(app,"POST","/api/v1/auth/register",payload,origin="https://evil.example"))[0],403)
                    self.assertEqual((await request(app,"POST","/api/v1/auth/register",payload,client_header=False))[0],403)
                    self.assertEqual((await request(app,"POST","/api/v1/auth/register",{**payload,"password":"short"}))[0],422)
                    status,headers,user=await request(app,"POST","/api/v1/auth/register",payload)
                    self.assertEqual(status,201)
                    self.assertEqual(user["email"],"example@example.com")
                    self.assertNotIn("password_hash",user)
                    self.assertIn(b"HttpOnly",headers[b"set-cookie"])
                    self.assertIn(b"SameSite=strict",headers[b"set-cookie"])
                    cookie=headers[b"set-cookie"].decode().split(";")[0]
                    self.assertEqual((await request(app,"POST","/api/v1/auth/register",payload))[0],409)
                    self.assertEqual((await request(app,"POST","/api/v1/auth/login",{"email":payload["email"],"password":"incorrect"}))[0],401)
                    self.assertEqual((await request(app,"GET","/api/v1/auth/me",cookie=cookie))[2],user)
                    with app.state.db.connection() as conn:
                        row=conn.execute("SELECT password_hash FROM users").fetchone()
                        self.assertNotEqual(row["password_hash"],payload["password"])
                        self.assertTrue(row["password_hash"].startswith("scrypt$"))
                        token=conn.execute("SELECT token_hash FROM auth_sessions").fetchone()["token_hash"]
                        self.assertNotEqual(token,cookie.split("=")[1])
                # The account and session are still valid after a process restart.
                app=create_app(settings)
                async with app.router.lifespan_context(app):
                    self.assertEqual((await request(app,"GET","/api/v1/auth/me",cookie=cookie))[0],200)
                    self.assertEqual((await request(app,"POST","/api/v1/auth/logout",cookie=cookie))[0],204)
                    self.assertEqual((await request(app,"GET","/api/v1/auth/me",cookie=cookie))[0],401)
                    status,headers,_=await request(app,"POST","/api/v1/auth/login",{"email":payload["email"],"password":payload["password"]})
                    self.assertEqual(status,200)
                    new_cookie=headers[b"set-cookie"].decode().split(";")[0]
                    self.assertNotEqual(cookie,new_cookie)
                    with app.state.db.connection() as conn:
                        conn.execute("UPDATE auth_sessions SET expires_at = '2000-01-01T00:00:00+00:00'")
                    self.assertEqual((await request(app,"GET","/api/v1/auth/me",cookie=new_cookie))[0],401)
        # The in-process ASGI harness executes sync route handlers inline;
        # the deployed app still uses FastAPI's normal threadpool.
        async def run_inline(func, *args, **kwargs):
            return func(*args)
        with patch("anyio.to_thread.run_sync", run_inline):
            asyncio.run(run())

if __name__=="__main__":
    unittest.main()

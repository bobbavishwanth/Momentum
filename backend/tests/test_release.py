import asyncio
import tempfile
import unittest
from unittest.mock import patch
from app.config import Settings
from app.main import create_app
from test_auth import request


class ReleaseTests(unittest.TestCase):
    def test_invalid_configuration(self):
        for origin in ["http://example.org", "https://", "https://x:bad", "https://x/path",
                       "https://me@x", "https://x?query", "https://x#frag"]:
            with self.subTest(origin=origin), self.assertRaises(ValueError):
                Settings(environment="production", public_origin=origin).validate()
        with self.assertRaises(ValueError):
            Settings(environment="prodution").validate()

    def test_production_responses(self):
        async def inline(func, *args, **kwargs):
            return func(*args)

        async def run(directory):
            origin = "https://tasks.example.org"
            app = create_app(Settings(environment="production", public_origin=origin,
                                      database_url=f"sqlite:///{directory}/test.db"))
            async with app.router.lifespan_context(app):
                for path in ["/docs", "/redoc", "/openapi.json"]:
                    self.assertEqual((await request(app, "GET", path))[0], 404)
                data = dict(name="Tester", email="tester@example.org", password="too-short")
                status, headers, body = await request(app, "POST", "/api/v1/auth/register", data, origin=origin)
                self.assertEqual(status, 422)
                self.assertNotIn(data["password"], str(body))
                self.assertIn(b"no-store", headers[b"cache-control"])
                data["password"] = "test-only-password"
                status, headers, _ = await request(app, "POST", "/api/v1/auth/register", data, origin=origin)
                self.assertEqual(status, 201)
                self.assertIn(b"Secure", headers[b"set-cookie"])
                cookie = headers[b"set-cookie"].decode().split(";")[0]
                status, headers, _ = await request(app, "GET", "/api/v1/tasks", cookie=cookie)
                self.assertEqual(status, 200)
                self.assertEqual(headers[b"cache-control"], b"private, no-store")

        with tempfile.TemporaryDirectory() as directory, patch("anyio.to_thread.run_sync", inline):
            asyncio.run(run(directory))

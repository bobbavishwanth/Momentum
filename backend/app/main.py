from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.datastructures import MutableHeaders
from app.config import Settings, settings
from app.db import Database
from app.modules.auth.router import router
from app.modules.auth.service import AuthService
from app.modules.projects.router import router as projects_router
from app.modules.tasks.router import router as tasks_router
from app.modules.recurrence.router import router as recurrence_router
from app.modules.calendar.router import router as calendar_router
from app.modules.google_calendar.router import router as google_calendar_router
from app.modules.settings.router import router as settings_router
from app.modules.execution.router import router as execution_router
from app.modules.workspace import router as workspace_router
from app.modules.insights.router import router as insights_router

class PrivateResponses:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        async def private_send(message):
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)["Cache-Control"] = "private, no-store"
            await send(message)
        await self.app(scope, receive, private_send)


def create_app(config: Settings = settings) -> FastAPI:
    config.validate()
    db = Database(config)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        with db.lifespan():
            db.initialize()
            app.state.auth = AuthService(db)
            yield

    production = config.environment == "production"
    app = FastAPI(title="Momentum API", version="0.6.0", lifespan=lifespan,
                  openapi_url=None if production else "/openapi.json")
    app.add_middleware(PrivateResponses)

    @app.exception_handler(RequestValidationError)
    async def invalid_request(request, exc):
        # Pydantic's default error body includes the rejected input, including passwords.
        errors = [{"loc": e["loc"], "msg": e["msg"], "type": e["type"]} for e in exc.errors()]
        return JSONResponse(status_code=422, content={"detail": errors})

    app.state.settings = config
    app.state.db = db
    app.include_router(router, prefix="/api/v1")
    app.include_router(projects_router, prefix="/api/v1")
    app.include_router(workspace_router, prefix="/api/v1")
    app.include_router(tasks_router, prefix="/api/v1")
    app.include_router(recurrence_router, prefix="/api/v1")
    app.include_router(calendar_router, prefix="/api/v1")
    app.include_router(google_calendar_router, prefix="/api/v1")
    app.include_router(settings_router, prefix="/api/v1")
    app.include_router(execution_router, prefix="/api/v1")
    app.include_router(insights_router, prefix="/api/v1")

    @app.get("/api/v1/health", tags=["System"])
    def health():
        with db.connection() as conn:
            conn.execute("SELECT 1")
        return {"status": "ok", "version": "0.6.0"}

    return app

app = create_app()

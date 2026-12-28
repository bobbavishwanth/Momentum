import logging
from datetime import timedelta
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.modules.auth.dependencies import require_user
from app.modules.auth.router import COOKIE, require_same_origin
from app.modules.calendar.schemas import CALENDAR_RANGE_MESSAGE, iso_time, validate_range
from app.modules.google_calendar.client import GoogleImportError
from app.modules.google_calendar.service import GoogleCalendarService, STATE_LIFETIME

router = APIRouter(prefix="/google-calendar", tags=["Google Calendar"])
logger = logging.getLogger(__name__)


class ImportRange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    start_at: str = Field(max_length=100)
    end_at: str = Field(max_length=100)

    @model_validator(mode="after")
    def validate_window(self):
        validate_range(iso_time(self.start_at), iso_time(self.end_at), timedelta(days=62), CALENDAR_RANGE_MESSAGE)
        return self


def browser_cookie_name(secure: bool) -> str:
    if secure:
        return "__Host-momentum_google_import"
    return "momentum_google_import"


@router.get("/status")
def status(request: Request, user: dict = Depends(require_user)):
    return {"configured": request.app.state.settings.google_calendar_configured}


@router.post("/start", dependencies=[Depends(require_same_origin)])
def start(payload: ImportRange, request: Request, response: Response, user: dict = Depends(require_user)):
    config = request.app.state.settings
    if not config.google_calendar_configured:
        raise HTTPException(503, "Google Calendar import is unavailable")
    service = GoogleCalendarService(request.app.state.db)
    try:
        url, proof = service.start(user["id"], request.cookies[COOKIE], iso_time(payload.start_at), iso_time(payload.end_at))
    except GoogleImportError:
        raise HTTPException(401, "Sign in to continue") from None
    # Google returns through a top-level GET without Momentum's Strict session cookie.
    secure = config.public_origin.startswith("https://")
    response.set_cookie(browser_cookie_name(secure), proof, httponly=True, secure=secure,
                        samesite="lax", max_age=int(STATE_LIFETIME.total_seconds()), path="/")
    return {"authorization_url": url}


@router.get("/callback")
def callback(request: Request):
    config = request.app.state.settings
    secure = config.public_origin.startswith("https://")
    cookie = browser_cookie_name(secure)
    params = request.query_params
    result = {"google_import": "error"}
    flow = None
    if config.google_calendar_configured and len(params.getlist("state")) == 1:
        service = GoogleCalendarService(request.app.state.db)
        try:
            flow = service.consume(params["state"], request.cookies.get(cookie), request.cookies.get(COOKIE))
            code = params.get("code")
            if flow and code and len(code) <= 4096 and len(params.getlist("code")) == 1 and "error" not in params:
                imported, skipped = service.import_events(flow, code)
                result = {"google_import": "success", "imported": imported, "skipped": skipped}
        except GoogleImportError:
            pass
        except Exception as exc:
            # Driver exceptions can contain row data, so log the exception type alone.
            logger.error("Google Calendar import failed (%s)", type(exc).__name__)
    response = RedirectResponse(config.public_origin + "/calendar?" + urlencode(result), status_code=303,
                                headers={"Referrer-Policy": "no-referrer"})
    if flow:
        response.delete_cookie(cookie, path="/", httponly=True, secure=secure, samesite="lax")
    return response

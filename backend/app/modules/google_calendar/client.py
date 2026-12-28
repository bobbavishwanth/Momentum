"""A bounded, read-only client for a single Google Calendar authorization."""
import base64
import hashlib
import json
import re
import time
from datetime import datetime, timedelta
from http.client import HTTPException as HTTPClientError
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import HTTPRedirectHandler, Request, build_opener

from app.config import Settings
from app.modules.calendar.schemas import BlockInput, iso_time

AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo"
EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events"
CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events.owned.readonly"
CALLBACK_PATH = "/api/v1/google-calendar/callback"
MAX_RESPONSE_BYTES = 2 * 1024 * 1024
MAX_PAGES = 40


class GoogleImportError(Exception):
    pass


class RejectRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        # A provider redirect must never forward credentials to another host.
        return None


def authorization_url(config: Settings, state: str, verifier: str) -> str:
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    return AUTHORIZE_URL + "?" + urlencode({
        "client_id": config.google_client_id,
        "redirect_uri": config.public_origin + CALLBACK_PATH,
        "response_type": "code",
        "scope": f"openid {CALENDAR_SCOPE}",
        "access_type": "online",
        "include_granted_scopes": "false",
        "prompt": "select_account",
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    })


def fetch_json(request: Request, timeout: float) -> dict:
    try:
        with build_opener(RejectRedirects()).open(request, timeout=timeout) as response:
            data = response.read(MAX_RESPONSE_BYTES + 1)
        if len(data) > MAX_RESPONSE_BYTES:
            raise GoogleImportError
        result = json.loads(data)
    except HTTPError as exc:
        exc.close()
        raise GoogleImportError from None
    except (OSError, ValueError, HTTPClientError, RecursionError):
        raise GoogleImportError from None
    if not isinstance(result, dict):
        raise GoogleImportError
    return result


def to_block(event: object, start: datetime, end: datetime) -> tuple[str, BlockInput] | None:
    if not isinstance(event, dict) or event.get("status") == "cancelled":
        return None
    event_id = event.get("id")
    if not isinstance(event_id, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,1024}", event_id):
        return None

    try:
        dates = [event[field]["dateTime"] for field in ("start", "end")]
        if any(not isinstance(value, str) or len(value) > 100 for value in dates):
            return None
        event_start, event_end = map(iso_time, dates)
    except (KeyError, TypeError, ValueError):
        return None
    if not (timedelta(0) < event_end - event_start <= timedelta(hours=24)
            and event_start < end and event_end > start):
        return None

    summary = event.get("summary")
    title = ""
    if isinstance(summary, str):
        # Remove NUL, controls and lone UTF-16 surrogates before database encoding.
        title = re.sub(r"[\x00-\x1f\x7f-\x9f\ud800-\udfff]", " ", summary[:200]).strip()
    return event_id, BlockInput(title=title or "Google Calendar event", start_at=event_start, end_at=event_end)


class GoogleCalendarClient:
    def __init__(self, config: Settings):
        self.config = config
        self.deadline = time.monotonic() + 25

    def request(self, url: str, *, data: bytes | None = None, token: str | None = None) -> dict:
        remaining = self.deadline - time.monotonic()
        if remaining <= 0:
            raise GoogleImportError
        headers = {"Accept": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return fetch_json(Request(url, data=data, headers=headers), min(5, remaining))

    def read_events(self, code: str, verifier: str, start: datetime, end: datetime):
        result = self.request(TOKEN_URL, data=urlencode({
            "code": code,
            "client_id": self.config.google_client_id,
            "client_secret": self.config.google_client_secret,
            "code_verifier": verifier,
            "redirect_uri": self.config.public_origin + CALLBACK_PATH,
            "grant_type": "authorization_code",
        }).encode())
        token = result.get("access_token")
        if not isinstance(token, str) or not re.fullmatch(r"[A-Za-z0-9._~+/=-]{1,4096}", token):
            raise GoogleImportError

        subject = self.request(USERINFO_URL, token=token).get("sub")
        if not isinstance(subject, str) or not re.fullmatch(r"[A-Za-z0-9._-]{1,255}", subject):
            raise GoogleImportError

        params = {
            "timeMin": start.isoformat(),
            "timeMax": end.isoformat(),
            "timeZone": "UTC",
            "singleEvents": "true",
            "showDeleted": "false",
            "maxResults": 250,
            "fields": "nextPageToken,items(id,status,summary,start(dateTime),end(dateTime))",
        }
        candidates = []
        skipped = 0
        seen_page_tokens = set()
        for _ in range(MAX_PAGES):
            page = self.request(EVENTS_URL + "?" + urlencode(params), token=token)
            items = page.get("items", [])
            if not isinstance(items, list):
                raise GoogleImportError
            for event in items:
                parsed = to_block(event, start, end)
                if parsed is None:
                    skipped += 1
                    continue
                event_id, block = parsed
                key = hashlib.sha256(f"{subject}/primary/{event_id}".encode()).hexdigest()
                candidates.append((key, block))
            next_token = page.get("nextPageToken")
            if next_token is None or next_token == "":
                return candidates, skipped
            if not isinstance(next_token, str) or len(next_token) > 4096 or next_token in seen_page_tokens:
                raise GoogleImportError
            seen_page_tokens.add(next_token)
            params["pageToken"] = next_token
        raise GoogleImportError

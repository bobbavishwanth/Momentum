from zoneinfo import ZoneInfo, ZoneInfoNotFoundError, TZPATH
from functools import lru_cache
from pathlib import Path
from fastapi import APIRouter, Depends, Request, HTTPException
from pydantic import BaseModel, Field
from app.modules.auth.dependencies import require_user
from app.modules.auth.router import require_same_origin

router=APIRouter(prefix="/settings",tags=["Settings"])

@lru_cache(maxsize=1)
def timezone_aliases():
    # Some OS images ship canonical zone files and tzdata metadata but omit
    # backward-compatibility symlinks. Browsers still report those aliases.
    aliases = {
        "Asia/Calcutta": "Asia/Kolkata", "Asia/Katmandu": "Asia/Kathmandu",
        "Asia/Rangoon": "Asia/Yangon", "Asia/Saigon": "Asia/Ho_Chi_Minh",
        "Europe/Kiev": "Europe/Kyiv", "America/Godthab": "America/Nuuk",
        "US/Eastern": "America/New_York", "US/Central": "America/Chicago",
        "US/Mountain": "America/Denver", "US/Pacific": "America/Los_Angeles",
    }
    for directory in reversed(TZPATH):
        try:
            with (Path(directory) / "tzdata.zi").open(encoding="utf-8") as source:
                for line in source:
                    parts = line.split()
                    if len(parts) >= 3 and parts[0] in {"L", "Link"}:
                        aliases[parts[2]] = parts[1]
        except (OSError, UnicodeError):
            continue
    return aliases


def valid_timezone(value):
    # OS-local/implementation-specific zones are not interoperable IANA names.
    if value in {"localtime", "Factory", "posixrules"} or value.startswith(("posix/", "right/")):
        raise HTTPException(422,"Choose a valid IANA time zone")
    if value == "UTC":
        try:
            ZoneInfo(value)
            return value
        except ZoneInfoNotFoundError:
            pass
    canonical = value
    aliases = timezone_aliases()
    visited = set()
    while canonical in aliases and canonical not in visited:
        visited.add(canonical)
        canonical = aliases[canonical]
    for candidate in (canonical, value):
        try:
            ZoneInfo(candidate)
            return candidate
        except (ZoneInfoNotFoundError, ValueError):
            continue
    raise HTTPException(422,"Choose a valid IANA time zone")

class SettingsInput(BaseModel):
    timezone: str = Field(min_length=1,max_length=100)

def get_timezone(db,user_id):
    with db.connection() as conn:
        row=db.execute(conn,"SELECT timezone FROM user_settings WHERE user_id=?",(user_id,)).fetchone()
        if not row:
            return None
        try:
            return valid_timezone(row["timezone"])
        except HTTPException:
            # An obsolete saved zone should not block all workspace requests.
            # Device fallback is used until the user saves a new preference.
            return None

@router.get("")
def settings(request:Request,user:dict=Depends(require_user)):
    return {"timezone":get_timezone(request.app.state.db,user["id"])}

@router.patch("",dependencies=[Depends(require_same_origin)])
def update_settings(payload:SettingsInput,request:Request,user:dict=Depends(require_user)):
    zone=valid_timezone(payload.timezone)
    db=request.app.state.db
    with db.connection() as conn:
        db.execute(conn,"INSERT INTO user_settings(user_id,timezone) VALUES (?,?) ON CONFLICT(user_id) DO UPDATE SET timezone=excluded.timezone",(user["id"],zone))
    return {"timezone":zone}

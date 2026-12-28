"""Shared authorization dependency for private workspace endpoints."""
from fastapi import HTTPException, Request
from app.modules.auth.router import COOKIE

def require_user(request: Request) -> dict:
    user = request.app.state.auth.current_user(request.cookies.get(COOKIE))
    if not user:
        raise HTTPException(401, "Sign in to continue")
    return user

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from app.modules.auth.schemas import Credentials, RegisterInput, UserResponse
from app.modules.auth.service import DuplicateEmail, InvalidCredentials

COOKIE = "momentum_session"
router = APIRouter(prefix="/auth", tags=["Authentication"])

def service(request: Request):
    return request.app.state.auth

def require_same_origin(request: Request):
    origin = request.headers.get("origin")
    if (request.headers.get("x-momentum-client") != "web"
        or request.headers.get("sec-fetch-site") == "cross-site"
        or (origin and origin.rstrip("/") != request.app.state.settings.public_origin)):
        raise HTTPException(403, "Request origin not allowed")

def set_cookie(request: Request, response: Response, token: str):
    settings = request.app.state.settings
    response.set_cookie(COOKIE, token, httponly=True, secure=settings.secure_cookie,
                        samesite="strict", max_age=settings.session_hours * 3600, path="/")
    response.headers["Cache-Control"] = "no-store"

@router.post("/register", response_model=UserResponse, status_code=201, dependencies=[Depends(require_same_origin)])
def register(payload: RegisterInput, request: Request, response: Response):
    try:
        user, token = service(request).register(payload)
    except DuplicateEmail:
        raise HTTPException(409, "An account with this email already exists")
    set_cookie(request, response, token)
    return user

@router.post("/login", response_model=UserResponse, dependencies=[Depends(require_same_origin)])
def login(payload: Credentials, request: Request, response: Response):
    try:
        user, token = service(request).login(payload)
    except InvalidCredentials:
        raise HTTPException(401, "Incorrect email or password")
    set_cookie(request, response, token)
    return user

@router.get("/me", response_model=UserResponse)
def me(request: Request, response: Response):
    user = service(request).current_user(request.cookies.get(COOKIE))
    if not user:
        raise HTTPException(401, "Sign in to continue", headers={"Cache-Control": "no-store"})
    response.headers["Cache-Control"] = "no-store"
    return user

@router.post("/logout", status_code=204, dependencies=[Depends(require_same_origin)])
def logout(request: Request):
    service(request).logout(request.cookies.get(COOKIE))
    response = Response(status_code=204)
    response.delete_cookie(COOKIE, path="/", httponly=True, secure=request.app.state.settings.secure_cookie, samesite="strict")
    response.headers["Cache-Control"] = "no-store"
    return response

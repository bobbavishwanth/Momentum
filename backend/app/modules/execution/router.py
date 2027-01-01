from typing import Literal
from fastapi import APIRouter, Depends, Request, Response, Query
from app.modules.auth.dependencies import require_user
from app.modules.auth.router import require_same_origin
from app.modules.execution.schemas import FocusStart, FocusPreferences, GoalInput, ProgressInput, ArchiveInput, HabitInput, CheckinInput
from app.modules.execution.service import Execution

router = APIRouter(tags=["Execution"])
mutation = [Depends(require_same_origin)]


def service(request):
    return Execution(request.app.state.db)


@router.get("/focus")
def focus_state(request: Request, timezone: str = Query(default="UTC", min_length=1, max_length=100), summary: bool = False, user: dict = Depends(require_user)):
    return service(request).focus_state(user["id"], timezone, summary=summary)


@router.put("/focus/preferences", dependencies=mutation)
def focus_preferences(payload: FocusPreferences, request: Request, user: dict = Depends(require_user)):
    return service(request).save_preferences(user["id"], payload)


@router.post("/focus/start", status_code=201, dependencies=mutation)
def start_focus(payload: FocusStart, request: Request, timezone: str = Query(default="UTC", min_length=1, max_length=100), user: dict = Depends(require_user)):
    return service(request).start_focus(user["id"], payload, timezone)


@router.post("/focus/{session_id}/{action}", dependencies=mutation)
def focus_action(session_id: str, action: Literal["pause","resume","stop"], request: Request, timezone: str = Query(default="UTC", min_length=1, max_length=100), user: dict = Depends(require_user)):
    return service(request).focus_action(user["id"], session_id, action, timezone)


@router.get("/goals")
def goals(request: Request, user: dict = Depends(require_user)):
    return service(request).goals(user["id"])


@router.post("/goals", status_code=201, dependencies=mutation)
def create_goal(payload: GoalInput, request: Request, user: dict = Depends(require_user)):
    return service(request).save_goal(user["id"], payload)


@router.put("/goals/{goal_id}", dependencies=mutation)
def update_goal(goal_id: str, payload: GoalInput, request: Request, user: dict = Depends(require_user)):
    return service(request).save_goal(user["id"], payload, goal_id)


@router.patch("/goals/{goal_id}/progress", dependencies=mutation)
def goal_progress(goal_id: str, payload: ProgressInput, request: Request, user: dict = Depends(require_user)):
    return service(request).goal_progress(user["id"], goal_id, payload.current_value)


@router.patch("/goals/{goal_id}/archive", status_code=204, dependencies=mutation)
def archive_goal(goal_id: str, payload: ArchiveInput, request: Request, user: dict = Depends(require_user)):
    service(request).archive("goals", user["id"], goal_id, payload.archived)
    return Response(status_code=204)


@router.delete("/goals/{goal_id}", status_code=204, dependencies=mutation)
def delete_goal(goal_id: str, request: Request, user: dict = Depends(require_user)):
    service(request).delete("goals", user["id"], goal_id)
    return Response(status_code=204)


@router.get("/habits")
def habits(request: Request, timezone: str = Query(default="UTC", min_length=1, max_length=100), summary: bool = False, user: dict = Depends(require_user)):
    return service(request).habits(user["id"], timezone, summary=summary)


@router.post("/habits", status_code=201, dependencies=mutation)
def create_habit(payload: HabitInput, request: Request, user: dict = Depends(require_user)):
    return service(request).save_habit(user["id"], payload)


@router.put("/habits/{habit_id}", dependencies=mutation)
def update_habit(habit_id: str, payload: HabitInput, request: Request, user: dict = Depends(require_user)):
    return service(request).save_habit(user["id"], payload, habit_id)


@router.put("/habits/{habit_id}/check-in", dependencies=mutation)
def checkin(habit_id: str, payload: CheckinInput, request: Request, user: dict = Depends(require_user)):
    return service(request).checkin(user["id"], habit_id, payload)


@router.patch("/habits/{habit_id}/archive", status_code=204, dependencies=mutation)
def archive_habit(habit_id: str, payload: ArchiveInput, request: Request, user: dict = Depends(require_user)):
    service(request).archive("habits", user["id"], habit_id, payload.archived)
    return Response(status_code=204)


@router.delete("/habits/{habit_id}", status_code=204, dependencies=mutation)
def delete_habit(habit_id: str, request: Request, user: dict = Depends(require_user)):
    service(request).delete("habits", user["id"], habit_id)
    return Response(status_code=204)

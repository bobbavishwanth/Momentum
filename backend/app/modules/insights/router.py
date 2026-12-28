from datetime import date
from typing import Literal
from fastapi import APIRouter, Depends, Query, Request
from app.modules.auth.dependencies import require_user
from app.modules.insights.service import InsightsService

router = APIRouter(prefix="/insights", tags=["Insights"])

@router.get("")
def insights(request: Request, period: Literal["week","month"] = "week",
             anchor: date | None = None, timezone: str = Query(default="UTC",min_length=1,max_length=100),
             user: dict = Depends(require_user)):
    return InsightsService(request.app.state.db).report(user["id"],period,anchor,timezone)

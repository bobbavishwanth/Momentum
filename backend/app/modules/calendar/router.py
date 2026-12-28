from datetime import datetime
from typing import Annotated
from fastapi import APIRouter,Depends,Query,Request,Response
from app.modules.auth.dependencies import require_user
from app.modules.auth.router import require_same_origin
from app.modules.calendar.schemas import BlockInput,BlockResponse
from app.modules.calendar.service import CalendarService

router=APIRouter(prefix="/time-blocks",tags=["Calendar"])
def service(request): return CalendarService(request.app.state.db)

@router.get("",response_model=list[BlockResponse])
def list_blocks(start_at:datetime,end_at:datetime,request:Request,user:dict=Depends(require_user)):
    return service(request).list(user["id"],start_at,end_at)

@router.get("/conflicts",response_model=list[BlockResponse])
def list_conflicts(
    start_at:Annotated[str,Query(max_length=100)],
    end_at:Annotated[str,Query(max_length=100)],
    request:Request,
    user:dict=Depends(require_user),
    exclude_id:Annotated[str|None,Query(min_length=1,max_length=100)]=None,
):
    return service(request).conflicts(user["id"],start_at,end_at,exclude_id)

@router.post("",response_model=BlockResponse,status_code=201,dependencies=[Depends(require_same_origin)])
def create_block(payload:BlockInput,request:Request,user:dict=Depends(require_user)):
    return service(request).create(user["id"],payload)

@router.put("/{block_id}",response_model=BlockResponse,dependencies=[Depends(require_same_origin)])
def update_block(block_id:str,payload:BlockInput,request:Request,user:dict=Depends(require_user)):
    return service(request).update(user["id"],block_id,payload)

@router.delete("/{block_id}",status_code=204,dependencies=[Depends(require_same_origin)])
def delete_block(block_id:str,request:Request,user:dict=Depends(require_user)):
    service(request).delete(user["id"],block_id)
    return Response(status_code=204)

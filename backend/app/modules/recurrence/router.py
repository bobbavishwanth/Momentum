from fastapi import APIRouter,Depends,Request,Response
from pydantic import BaseModel
from app.modules.auth.dependencies import require_user
from app.modules.auth.router import require_same_origin
from app.modules.recurrence.schemas import RuleInput,RuleResponse,GenerateInput
from app.modules.recurrence.service import RecurrenceService

router=APIRouter(prefix="/recurrence-rules",tags=["Recurring tasks"])
def service(request): return RecurrenceService(request.app.state.db)

@router.get("",response_model=list[RuleResponse])
def rules(request:Request,user:dict=Depends(require_user)):
    return service(request).list(user["id"])

@router.post("",response_model=RuleResponse,status_code=201,dependencies=[Depends(require_same_origin)])
def create_rule(payload:RuleInput,request:Request,user:dict=Depends(require_user)):
    return service(request).create(user["id"],payload)

@router.post("/generate",dependencies=[Depends(require_same_origin)])
def generate(payload:GenerateInput,request:Request,user:dict=Depends(require_user)):
    return service(request).generate(user["id"],payload.timezone)

@router.put("/{rule_id}",response_model=RuleResponse,dependencies=[Depends(require_same_origin)])
def update_rule(rule_id:str,payload:RuleInput,request:Request,user:dict=Depends(require_user)):
    return service(request).update(user["id"],rule_id,payload)

class ActiveInput(BaseModel):
    active:bool

@router.patch("/{rule_id}/active",response_model=RuleResponse,dependencies=[Depends(require_same_origin)])
def toggle_rule(rule_id:str,payload:ActiveInput,request:Request,user:dict=Depends(require_user)):
    return service(request).set_active(user["id"],rule_id,payload.active)

@router.delete("/{rule_id}",status_code=204,dependencies=[Depends(require_same_origin)])
def delete_rule(rule_id:str,request:Request,user:dict=Depends(require_user)):
    service(request).delete(user["id"],rule_id)
    return Response(status_code=204)

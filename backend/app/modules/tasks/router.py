from fastapi import APIRouter, Depends, Request, Response
from app.modules.auth.dependencies import require_user
from app.modules.auth.router import require_same_origin
from app.modules.tasks.schemas import Status, TaskCreate, TaskUpdate, TaskResponse
from app.modules.tasks.service import TaskService

router=APIRouter(prefix="/tasks",tags=["Tasks"])

def service(request:Request):
    return TaskService(request.app.state.db)

@router.get("",response_model=list[TaskResponse])
def list_tasks(request:Request,include_archived:bool=False,project_id:str|None=None,status:Status|None=None,user:dict=Depends(require_user)):
    return service(request).list(user["id"],include_archived,project_id,status)

@router.post("",response_model=TaskResponse,status_code=201,dependencies=[Depends(require_same_origin)])
def create_task(payload:TaskCreate,request:Request,user:dict=Depends(require_user)):
    return service(request).create(user["id"],payload)

@router.get("/{task_id}",response_model=TaskResponse)
def get_task(task_id:str,request:Request,user:dict=Depends(require_user)):
    return service(request).get(user["id"],task_id)

@router.patch("/{task_id}",response_model=TaskResponse,dependencies=[Depends(require_same_origin)])
def update_task(task_id:str,payload:TaskUpdate,request:Request,user:dict=Depends(require_user)):
    return service(request).update(user["id"],task_id,payload)

@router.delete("/{task_id}",status_code=204,dependencies=[Depends(require_same_origin)])
def delete_task(task_id:str,request:Request,user:dict=Depends(require_user)):
    service(request).delete(user["id"],task_id)
    return Response(status_code=204)

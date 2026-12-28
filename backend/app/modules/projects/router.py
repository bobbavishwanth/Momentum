from fastapi import APIRouter, Depends, Request, Response
from app.modules.auth.dependencies import require_user
from app.modules.auth.router import require_same_origin
from app.modules.projects.schemas import ProjectCreate, ProjectResponse, ProjectUpdate
from app.modules.projects.service import ProjectService

router = APIRouter(prefix="/projects",tags=["Projects"])

def service(request: Request):
    return ProjectService(request.app.state.db)

@router.get("",response_model=list[ProjectResponse])
def list_projects(request: Request, include_archived: bool = False,user: dict=Depends(require_user)):
    return service(request).list(user["id"],include_archived)

@router.post("",response_model=ProjectResponse,status_code=201,dependencies=[Depends(require_same_origin)])
def create_project(payload: ProjectCreate,request: Request,user: dict=Depends(require_user)):
    return service(request).create(user["id"],payload)

@router.get("/{project_id}",response_model=ProjectResponse)
def get_project(project_id: str,request: Request,user: dict=Depends(require_user)):
    return service(request).get(user["id"],project_id)

@router.patch("/{project_id}",response_model=ProjectResponse,dependencies=[Depends(require_same_origin)])
def update_project(project_id: str,payload: ProjectUpdate,request: Request,user: dict=Depends(require_user)):
    return service(request).update(user["id"],project_id,payload)

@router.delete("/{project_id}",status_code=204,dependencies=[Depends(require_same_origin)])
def delete_project(project_id: str,request: Request,user: dict=Depends(require_user)):
    service(request).delete(user["id"],project_id)
    return Response(status_code=204)

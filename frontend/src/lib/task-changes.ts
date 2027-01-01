import type {Task} from "./tasks";
import type {WorkspaceCache} from "./workspace";

// New records are listed newest first. Edits preserve order and unrelated rows.
export function upsert<T extends {id:string}>(rows:T[], saved:T):T[] {
  const index=rows.findIndex(row=>row.id===saved.id);
  if(index<0)return [saved,...rows];
  const next=rows.slice();
  next[index]=saved;
  return next;
}

export function indexSubtasks(tasks:Task[]) {
  const children=new Map<string,Task[]>();
  for(const task of tasks){
    if(!task.parent_task_id)continue;
    const group=children.get(task.parent_task_id);
    if(group)group.push(task);
    else children.set(task.parent_task_id,[task]);
  }
  return children;
}

export async function toggleCompletion(
  cache:Pick<WorkspaceCache,"pending"|"write"|"update">,
  task:Task,
  save:(status:"todo"|"completed")=>Promise<Task>
) {
  if(task.archived_at||cache.pending(task.id))return;
  const status=task.status==="completed"?"todo":"completed";
  const pending:Task={...task,status,completed_at:status==="completed"?new Date().toISOString():null};
  // Match by identity so a late response cannot recreate a deleted row or
  // replace a newer snapshot. Independent toggles may finish in either order.
  function replace(before:Task,after:Task) {
    cache.update(data=>({...data,tasks:data.tasks.map(row=>row===before?after:row)}));
  }
  await cache.write(task.id,async()=>{
    replace(task,pending);
    try {
      replace(pending,await save(status));
    } catch(error) {
      replace(pending,task);
      throw error;
    }
  });
}

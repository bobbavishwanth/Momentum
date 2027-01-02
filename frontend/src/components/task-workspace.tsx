"use client";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Archive, ArrowLeft, CalendarDays, Check, CheckCircle2, ChevronDown, Circle, Clock, Flag, Folder, ListTodo, MoreHorizontal, Plus, Search, SlidersHorizontal, X, Pencil, Trash2, RotateCcw, AlertCircle, Repeat2 } from "lucide-react";
import {collectResources, emptyLink, type ResourceDraft} from "@/lib/task-resources";
import {ResourceEditor,ResourceLinks} from "./task-resources";
import Link from "./workspace-link";
import { api } from "@/lib/api";
import EditorPage,{useEditorRoute,MissingEditor} from "./editor-page";
import {taskLink, useTaskSnapshot, type WorkspaceCache} from "@/lib/workspace";
import {indexSubtasks, toggleCompletion, upsert} from "@/lib/task-changes";
import {shortTime} from "@/lib/planning";
import TodayFocus from "./today-focus";
import {TodayHabits} from "./habits-workspace";
import {type Task, type TaskInput, type Project, type ProjectInput, type Priority, type TaskStatus, priorities, priorityLabels, statuses, colors, localDate, relativeDate, prettyDate, isOverdue, todayTask, nextDate, sortTasks} from "@/lib/tasks";

type Filter = "active"|"all"|"completed"|"archived";
type TaskDraft = {task?:Task;parent?:Task;projectId?:string|null;planned?:string|null};
type ProjectDraft = {project?:Project};
type Confirmation = {title:string;message:string;action:()=>Promise<void>};
function message(e:unknown) {return e instanceof Error?e.message:"Something went wrong. Please try again.";}

type DraftStep = {key:number; title:string};

function SubtaskList({rows,change,busy}:{rows:DraftStep[];change:(rows:DraftStep[])=>void;busy:boolean}){
  const nextKey = useRef(1);
  const list = useRef<HTMLFieldSetElement>(null);
  const pendingFocus = useRef<number | null>(null);
  useEffect(() => {
    if (pendingFocus.current === null) return;
    list.current?.querySelector<HTMLInputElement>(`[data-step="${pendingFocus.current}"]`)?.focus();
    pendingFocus.current = null;
  }, [rows]);

  function advance(index:number) {
    const next = rows[index+1];
    if (next) {
      list.current?.querySelector<HTMLInputElement>(`[data-step="${next.key}"]`)?.focus();
    } else if (rows[index].title.trim()) {
      const key = nextKey.current++;
      pendingFocus.current = key;
      change([...rows, {key, title:""}]);
    }
  }

  return <fieldset className="draft-steps" ref={list} disabled={busy}>
    <legend>Subtasks</legend>
    {rows.map((row,i)=>{
      const last = i === rows.length-1;
      return <div className="draft-step" key={row.key}>
        <Circle size={15} aria-hidden="true"/>
        <input data-step={row.key} aria-label={`Subtask ${i+1}`} placeholder="Type a subtask and press Enter"
          maxLength={200} value={row.title}
          onChange={e=>change(rows.map(r=>r.key===row.key?{...r,title:e.target.value}:r))}
          onKeyDown={e=>{
            if(e.key!=="Enter"||e.nativeEvent.isComposing)return;
            e.preventDefault();
            advance(i);
          }}/>
        {last ? <button type="button" className="secondary add-step" aria-label="Add subtask"
          disabled={!row.title.trim()} onClick={()=>advance(i)}><Plus size={16}/>Add</button> :
          <button type="button" className="icon-btn" aria-label={`Remove subtask ${i+1}`}
            onClick={()=>{
              pendingFocus.current = rows[i+1].key;
              change(rows.filter(r=>r.key!==row.key));
            }}><X size={17}/></button>}
      </div>;
    })}
  </fieldset>;
}

function TaskEditor({draft,projects,onClose,onSave}: {draft:TaskDraft;projects:Project[];onClose:()=>void;onSave:(data:TaskInput & {subtasks?:string[]},id?:string)=>Promise<void>}) {
  const [steps,setSteps]=useState<DraftStep[]>([{key:0,title:""}]);
  const t=draft.task, child=Boolean(t?.parent_task_id||draft.parent);
  const [form,setForm]=useState<TaskInput>({resources:t?.resources??[],title:t?.title??"",description:t?.description??"",status:t?.status??"todo",priority:t?.priority??"none",project_id:t?.project_id??draft.parent?.project_id??draft.projectId??null,planned_date:t?.planned_date??draft.planned??null,due_date:t?.due_date??null,estimated_minutes:t?.estimated_minutes??null});
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  function update<K extends keyof TaskInput>(k:K,v:TaskInput[K]){setForm(old=>({...old,[k]:v}));}
  const [resourceDraft, setResourceDraft] = useState<ResourceDraft>(emptyLink);
  const [resourceError, setResourceError] = useState("");
  function editResource(draft:ResourceDraft) {
    setResourceDraft(draft);
    setResourceError("");
  }
  function readResources() {
    try {
      return collectResources(form.resources, resourceDraft);
    } catch (err) {
      setResourceError(message(err));
      document.querySelector<HTMLElement>(".task-compose [data-resource-value]")?.focus();
      return null;
    }
  }
  function commitResource() {
    const resources = readResources();
    if (!resources) return false;
    update("resources", resources);
    editResource(emptyLink);
    return true;
  }
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const resources = readResources();
    if (!resources) return;
    setBusy(true);
    setError("");
    try {
      await onSave({
        ...form, resources,
        ...(!t && !child ? {subtasks:steps.map(s=>s.title.trim()).filter(Boolean)} : {}),
        ...(draft.parent && !t ? {parent_task_id:draft.parent.id} : {})
      }, t?.id);
      onClose();
    } catch (err) { setError(message(err)); }
    finally { setBusy(false); }
  }
  return <EditorPage title={t?"Edit task":child?"Add subtask":"Add task"} onClose={onClose} busy={busy}>
    <form className="editor-form task-compose" onSubmit={submit}>
      <div className="task-writing">
      {draft.parent&&<p className="muted editor-context">Under {draft.parent.title}</p>}
      <label>Task title<input autoFocus maxLength={200} required value={form.title} onChange={e=>update("title",e.target.value)} placeholder="What do you need to do?"/></label>
      <label>Description<textarea rows={4} maxLength={5000} value={form.description} onChange={e=>update("description",e.target.value)} placeholder="Add notes or context (optional)"/></label>
      <fieldset className="task-priorities"><legend>Priority</legend>
        <div>{priorities.map(level=><button key={level} type="button" data-level={level}
          aria-pressed={form.priority===level} onClick={()=>update("priority",level)}>
          {level==="none"?<Circle size={14}/>:<Flag size={14} fill="currentColor"/>}
          {level==="none"?"None":priorityLabels[level]}
        </button>)}</div>
      </fieldset>
      {!t&&!child&&<SubtaskList rows={steps} change={setSteps} busy={busy}/>}
      </div>
      <div className="task-plan">
      <label>Status<select value={form.status} onChange={e=>update("status",e.target.value as TaskStatus)}>{Object.entries(statuses).map(([k,v])=><option value={k} key={k}>{v}</option>)}</select></label>
      <label>Project<select value={form.project_id??""} disabled={child} onChange={e=>update("project_id",e.target.value||null)}><option value="">No project</option>{projects.filter(p=>!p.archived_at||p.id===form.project_id).map(p=><option key={p.id} value={p.id}>{p.name}{p.archived_at?" (archived)":""}</option>)}</select>{child&&<small className="muted">Subtasks inherit their parent's project and schedule.</small>}</label>
      {!child&&<div className="form-grid"><label>Planned date<input type="date" value={form.planned_date??""} onChange={e=>update("planned_date",e.target.value||null)}/></label><label>Due date<input type="date" value={form.due_date??""} onChange={e=>update("due_date",e.target.value||null)}/></label></div>}
      <label>Estimated minutes<input type="number" min={1} max={1440} step={1} value={form.estimated_minutes??""} onChange={e=>update("estimated_minutes",e.target.value?Number(e.target.value):null)} placeholder="Optional"/></label>
      <ResourceEditor items={form.resources} change={items=>update("resources",items)} busy={busy}
        draft={resourceDraft} setDraft={editResource} commit={commitResource} error={resourceError}/>
      </div>
      {error&&<p className="error" role="alert">{error}</p>}
      <div className="editor-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="primary" disabled={busy||!form.title.trim()}>{busy?"Saving…":t?"Save changes":child?"Add subtask":"Create task"}</button></div>
    </form>
  </EditorPage>;
}
function ProjectEditor({draft,onSave,onClose}:{draft:ProjectDraft;onSave:(data:ProjectInput,id?:string)=>Promise<void>;onClose:()=>void}) {
  const p=draft.project;
  const [form,setForm]=useState<ProjectInput>({name:p?.name??"",description:p?.description??"",color:p?.color??colors[0]});
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  async function submit(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError("");try{await onSave(form,p?.id);onClose();}catch(e){setError(message(e));}finally{setBusy(false);}}
  return <EditorPage title={p?"Edit project":"New project"} onClose={onClose} busy={busy}><form onSubmit={submit} className="editor-form">
    <label>Project name<input required autoFocus maxLength={80} value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="e.g. Backend development"/></label>
    <label>Description<textarea rows={3} maxLength={2000} value={form.description} onChange={e=>setForm({...form,description:e.target.value})} placeholder="What is this project about?"/></label>
    <fieldset className="color-field"><legend>Project color</legend><div className="color-options">{colors.map((c,i)=><button type="button" key={c} aria-label={["Blue","Purple","Green","Amber","Red","Teal","Slate"][i]} aria-pressed={form.color===c} onClick={()=>setForm({...form,color:c})} style={{background:c}}>{form.color===c&&<Check size={18}/>}</button>)}</div></fieldset>
    {error&&<p className="error" role="alert">{error}</p>}
    <div className="editor-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button className="primary" type="submit" disabled={busy||!form.name.trim()}>{busy?"Saving…":p?"Save changes":"Create project"}</button></div>
  </form></EditorPage>;
}
type TaskActions={edit:(t:Task)=>void;toggle:(t:Task)=>void;subtask:(t:Task)=>void;archive:(t:Task)=>void;remove:(t:Task)=>void;busy:boolean;pending:(id:string)=>boolean;};
function TaskRow({task,children,projects,today,actions,sub=false}:{task:Task;children:Task[];projects:Project[];today:string;actions:TaskActions;sub?:boolean}) {
  const [open,setOpen]=useState(false),[menu,setMenu]=useState(false);
  const project=projects.find(p=>p.id===task.project_id),done=task.status==="completed",archived=!!task.archived_at;
  const pending=actions.pending(task.id);
  const plannedLabel=useMemo(()=>prettyDate(task.planned_date),[task.planned_date]);
  const dueLabel=useMemo(()=>prettyDate(task.due_date),[task.due_date]);
  const childCount=children.filter(c=>!c.archived_at).length,childDone=children.filter(c=>!c.archived_at&&c.status==="completed").length;
  return <div className={"task-item "+(sub?"subtask-item":"")}>
    <div className="task-row" data-priority={task.priority}>
      <button className={"task-check "+(done?"checked":"")} disabled={actions.busy||pending||archived} aria-busy={pending} aria-label={done?"Reopen "+task.title:"Complete "+task.title} title={done?"Reopen task":"Complete task"} onClick={()=>actions.toggle(task)}>{done?<Check size={15} strokeWidth={2.7}/>:null}</button>
      <div className="task-main">
        <button className={"task-title "+(done?"done":"")} disabled={archived||pending} onClick={()=>actions.edit(task)}>{task.title}</button>
        <div className="task-meta">
          {task.status==="in_progress"&&<span className="task-status">In progress</span>}{task.recurrence_id&&<span title="Generated from a recurring rule"><Repeat2 size={12}/>Recurring</span>}
          {project&&!sub&&<span className="project-label"><i style={{background:project.color}}/>{project.name}</span>}
          {task.priority!=="none"&&<span className={"priority-label "+task.priority}><Flag size={12}/>{priorityLabels[task.priority]}</span>}
          {task.planned_date&&<span className={task.planned_date===today?"planned-today":""}><CalendarDays size={12}/>Planned {plannedLabel}</span>}
          {task.due_date&&<span className={isOverdue(task,today)?"overdue-label":""}><Clock size={12}/>{task.due_date===today?"Due today":"Due "+dueLabel}</span>}
          {task.estimated_minutes&&<span>{task.estimated_minutes} min</span>}
          {sub&&archived&&<span>Archived subtask</span>}
        </div>
        <ResourceLinks items={task.resources}/>
        {!sub&&children.length>0&&<button className="subtask-toggle" onClick={()=>setOpen(!open)} aria-expanded={open}><ChevronDown size={14} className={open?"rotate":""}/>{childDone}/{childCount} subtasks{children.some(c=>c.archived_at)?" · archived available":""}</button>}
      </div>
      <div className="task-actions">
        {archived?<button className="icon-btn" title="Restore task" aria-label={"Restore "+task.title} disabled={actions.busy||pending} onClick={()=>actions.archive(task)}><RotateCcw size={17}/></button>:!sub&&<button className="icon-btn sub-add" title="Add subtask" aria-label={"Add subtask to "+task.title} disabled={actions.busy||pending} onClick={()=>{setOpen(true);actions.subtask(task);}}><Plus size={18}/></button>}
        <div className="task-menu-wrap"><button className="icon-btn" aria-label={"Actions for "+task.title} title="Task actions" disabled={pending||actions.busy} aria-expanded={menu} onClick={()=>setMenu(!menu)}><MoreHorizontal size={19}/></button>
          {menu&&!pending&&!actions.busy&&<div className="task-menu"><button onClick={()=>{setMenu(false);if(archived)actions.archive(task);else actions.edit(task);}}>{archived?<RotateCcw size={15}/>:<Pencil size={15}/>} {archived?"Restore":"Edit"}</button>{!archived&&<button onClick={()=>{setMenu(false);actions.archive(task);}}><Archive size={15}/>Archive</button>}{!sub&&!archived&&<button onClick={()=>{setMenu(false);setOpen(true);actions.subtask(task);}}><Plus size={15}/>Add subtask</button>}<button className="danger-text" onClick={()=>{setMenu(false);actions.remove(task);}}><Trash2 size={15}/>Delete</button></div>}
        </div>
      </div>
    </div>
    {children.length>0&&<div className="subtask-disclosure" inert={!open}>
      <div className="subtask-clip">
        <div className="subtask-list">{children.map(c=><TaskRow key={c.id} task={c} children={[]} projects={projects} today={today} actions={actions} sub/>)}</div>
      </div>
    </div>}
  </div>;
}
function TaskGroup({title,tasks,childrenByParent,projects,today,actions,empty}:{title:string;tasks:Task[];childrenByParent:Map<string,Task[]>;projects:Project[];today:string;actions:TaskActions;empty?:string}) {
  return <section className="panel task-group" data-group={title}><div className="panel-heading"><h2>{title} <span className="group-count">{tasks.length}</span></h2><ListTodo size={18}/></div>{tasks.length?sortTasks(tasks).map(t=><TaskRow key={t.id} task={t} children={childrenByParent.get(t.id)??[]} projects={projects} today={today} actions={actions} sub={!!t.parent_task_id}/>):<div className="task-empty"><div className="empty-icon"><CheckCircle2 size={25}/></div><h3>{empty??"Nothing here yet"}</h3><p>{empty?"Add or plan a task to get started.":"No tasks match this view."}</p></div>}</section>;
}

type TaskWorkspaceProps = {
  section:string; userName:string; userId:string; timezone:string; cache:WorkspaceCache;
};

export default function TaskWorkspace({section,userName,userId,timezone,cache}:TaskWorkspaceProps) {
  const [failure,setFailure]=useState(""),[busy,setBusy]=useState(false);
  const {page,id,query,open,close}=useEditorRoute();
  const [showTools,setShowTools]=useState(false);
  const [search,setSearch]=useState(""),[filter,setFilter]=useState<Filter>(section==="today"?"all":"active"),[priority,setPriority]=useState<Priority|"any">("any");
  const [selectedProject,setSelectedProject]=useState<string|null>(null),[showArchivedProjects,setShowArchivedProjects]=useState(false);
  const [today,setToday]=useState(()=>localDate(new Date(),timezone));
  // Search also matches archived subtask titles. Keep the input and local
  // matches mounted while the first non-empty search upgrades the list.
  const {snapshot,includeArchived}=useTaskSnapshot(cache,section,timezone,today,
    filter==="archived"||!!search.trim(),taskLink(page)?id:null);
  const needsArchive=includeArchived&&!snapshot?.includeArchived;
  const needsLoad=!snapshot || (snapshot.view==="new-task" && page!=="new-task");
  // Keep an open editor mounted while the data for a new day loads.
  const previous=useRef(snapshot);
  useEffect(()=>{if(snapshot)previous.current=snapshot;},[snapshot]);
  const data=snapshot??(page&&previous.current?.user.id===userId?previous.current:null);
  const tasks=data?.tasks??[],projects=data?.projects??[],blocks=data?.blocks??[];
  const loading=!failure&&((needsLoad&&(!page||!data))||(needsArchive&&taskLink(page)&&!data?.tasks.some(t=>t.id===id)));
  const refresh=()=>cache.refresh(section,timezone,includeArchived);
  function load(){setFailure("");void refresh().catch(e=>setFailure(message(e)));}
  useEffect(()=>{setToday(localDate(new Date(),timezone));const timer=setInterval(()=>setToday(localDate(new Date(),timezone)),60000);return()=>clearInterval(timer);},[timezone]);
  useEffect(()=>{
    if(needsLoad||needsArchive)load();
  },[cache,section,timezone,today,needsLoad,needsArchive]);
  useEffect(()=>{setFilter(section==="today"?"all":"active");setSearch("");setPriority("any");setSelectedProject(null);},[section]);
  const childrenByParent=useMemo(()=>indexSubtasks(tasks),[tasks]);
  async function mutate(key:string,fn:()=>Promise<void>,reload=false) {
    setBusy(true);
    setFailure("");
    try {
      await cache.write(key,fn);
      if(reload){
        cache.invalidate();
        try{await refresh();}
        catch{setFailure("Change saved, but the workspace could not refresh. Click Retry.");}
      }
    } catch(e) {
      setFailure(message(e));
      throw e;
    } finally {setBusy(false);}
  }
  async function saveTask(data:TaskInput & {subtasks?:string[]},id?:string) {
    // POST returns only the parent. Moving a parent also moves its children.
    const reload=!!data.subtasks?.length || !!(id && childrenByParent.has(id) &&
      tasks.find(t=>t.id===id)?.project_id!==data.project_id);
    await mutate(id??"new-task",async()=>{
      const saved=await api<Task>(id?"/tasks/"+id:"/tasks",id?"PATCH":"POST",data);
      if(!reload)cache.update(current=>({...current,tasks:upsert(current.tasks,saved)}));
    },reload);
  }
  async function saveProject(data:ProjectInput|{archived:boolean},id?:string) {
    await mutate(id??"new-project",async()=>{
      const saved=await api<Project>(id?"/projects/"+id:"/projects",id?"PATCH":"POST",data);
      cache.update(current=>({...current,projects:upsert(current.projects,saved)}));
      setSelectedProject(saved.id);
    });
  }
  function archiveTask(task:Task) {
    const reload=childrenByParent.has(task.id)||(!task.parent_task_id&&!!task.archived_at);
    void mutate(task.id,async()=>{
      const saved=await api<Task>("/tasks/"+task.id,"PATCH",{archived:!task.archived_at});
      if(!reload)cache.update(current=>({...current,tasks:upsert(current.tasks,saved)}));
    },reload).catch(()=>{});
  }
  function toggle(task:Task) {
    setFailure("");
    void toggleCompletion(cache,task,status=>api<Task>("/tasks/"+task.id,"PATCH",{status}))
      .catch(e=>setFailure(message(e)));
  }
  const actions:TaskActions={
    edit:t=>open("edit-task",{id:t.id}),toggle,
    subtask:t=>open("new-subtask",{id:t.id}),archive:archiveTask,
    remove:t=>open("delete-task",{id:t.id}),busy,pending:id=>cache.pending(id)
  };
  const root=useMemo(()=>tasks.filter(t=>!t.parent_task_id),[tasks]);
  const active=useMemo(()=>root.filter(t=>!t.archived_at),[root]);
  const currentProject=projects.find(p=>p.id===selectedProject);
  function matches(t:Task){if(filter==="archived"?!t.archived_at:!!t.archived_at)return false;if(filter==="active"&&t.status==="completed"||filter==="completed"&&t.status!=="completed")return false;if(priority!=="any"&&t.priority!==priority)return false;const q=search.trim().toLowerCase();return !q||[t.title,t.description,...t.resources.flatMap(r=>[r.label,r.value]),projects.find(p=>p.id===t.project_id)?.name,...(childrenByParent.get(t.id)??[]).map(c=>c.title)].some(s=>s?.toLowerCase().includes(q));}
  function newTask(){open("new-task",{project:currentProject?.id});}
  const archivedParents=filter==="archived"?new Set(root.filter(t=>t.archived_at).map(t=>t.id)):null;
  const filtered=(archivedParents?tasks.filter(t=>!t.parent_task_id||!archivedParents.has(t.parent_task_id)):root).filter(matches);
  const group=(title:string,items:Task[],empty?:string)=><TaskGroup key={title} title={title} tasks={items} childrenByParent={childrenByParent} projects={projects} today={today} actions={actions} empty={empty}/>;
  const todaysTasks=useMemo(()=>new Set(section==="today"?
    active.filter(t=>todayTask(t,today,timezone)):[]),[section,active,today,timezone]);
  const todayItems=filtered.filter(t=>todaysTasks.has(t)),todayCount=todaysTasks.size;
  const completed=Array.from(todaysTasks).filter(t=>t.status==="completed").length;
  const upcoming=new Map<string,Task[]>();
  if(section==="upcoming")for(const task of filtered){
    const date=nextDate(task,today);
    if(!date)continue;
    const group=upcoming.get(date);
    if(group)group.push(task);
    else upcoming.set(date,[task]);
  }
  const upcomingDates=[...upcoming.keys()].sort();
  const todayGroups=[{label:"Overdue",items:todayItems.filter(t=>isOverdue(t,today))},{label:"Carryover",items:todayItems.filter(t=>t.status!=="completed"&&!isOverdue(t,today)&&!!t.planned_date&&t.planned_date<today)},{label:"For today",items:todayItems.filter(t=>t.status!=="completed"&&!isOverdue(t,today)&&!(t.planned_date&&t.planned_date<today))},{label:"Completed today",items:todayItems.filter(t=>t.status==="completed")}];
  const header=section==="today"?"Today":section==="inbox"?"Inbox":section==="upcoming"?"Upcoming":section==="all"?"All tasks":currentProject?.name??"Projects";
  const desc=section==="today"?`Good to see you, ${userName.split(" ")[0]}.`:section==="inbox"?"Capture first, organize when you're ready.":section==="upcoming"?"Your upcoming planned work and deadlines.":section==="all"?"All your tasks, in one place.":currentProject?.description||"Organize your work into meaningful projects.";
  const projectOverview=section==="projects"&&!currentProject;
  const toolbar=<div className="task-toolbar"><div className="task-search"><Search size={17}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search tasks" aria-label="Search tasks"/></div><select aria-label="Filter by status" value={filter} onChange={e=>setFilter(e.target.value as Filter)}><option value="active">Active</option><option value="all">All statuses</option><option value="completed">Completed</option>{(section==="all"||currentProject)&&<option value="archived">Archived</option>}</select><select aria-label="Filter by priority" value={priority} onChange={e=>setPriority(e.target.value as Priority|"any")}><option value="any">All priorities</option>{priorities.map(p=><option key={p} value={p}>{priorityLabels[p]}</option>)}</select></div>;
 
 const task=tasks.find(t=>t.id===id),project=projects.find(p=>p.id===id);
 const editor:TaskDraft|null=page==="edit-task"&&task?{task}:page==="new-subtask"&&task?{parent:task}:page==="new-task"?{
   projectId:projects.find(p=>p.id===query.get("project"))?.id,
   planned:section==="today"?today:section==="upcoming"?relativeDate(1,timezone):null
 }:null;
 const projectEditor:ProjectDraft|null=page==="new-project"?{}:page==="edit-project"&&project?{project}:null;
 const confirmation:Confirmation|null=page==="delete-task"&&task?{
   title:"Delete task?",message:`“${task.title}” and any subtasks will be permanently deleted.`,
   action:()=>mutate(task.id,()=>api<void>("/tasks/"+task.id,"DELETE"),true)
 }:page==="delete-project"&&project?{
   title:"Delete project?",message:`“${project.name}” will be deleted. Its tasks will be kept without a project.`,
   action:async()=>{await mutate(project.id,()=>api<void>("/projects/"+project.id,"DELETE"),true);setSelectedProject(null);}
 }:null;
 if(page&&(loading||(!editor&&!projectEditor&&!confirmation)))return <MissingEditor loading={loading} error={failure} onClose={close}/>;
 if(editor)return <TaskEditor draft={editor} projects={projects} onSave={saveTask} onClose={close}/>;
 if(projectEditor)return <ProjectEditor draft={projectEditor} onSave={saveProject} onClose={close}/>;
 if(confirmation)return <EditorPage title={confirmation.title} onClose={close} busy={busy}><div className="editor-form"><p className="muted">{confirmation.message}</p>{failure&&<p className="error" role="alert">{failure}</p>}<div className="editor-actions"><button className="secondary" disabled={busy} onClick={close}>Cancel</button><button className="danger-button" disabled={busy} onClick={()=>{void confirmation.action().then(()=>close()).catch(()=>{});}}>{busy?"Deleting…":"Delete"}</button></div></div></EditorPage>;
 return <>
    <div className="page-heading task-page-heading">
      <div>{section==="today"&&<div className="date-label">{new Intl.DateTimeFormat("en",{weekday:"long",month:"long",day:"numeric"}).format(new Date(today+"T12:00:00"))}</div>}{currentProject&&<button className="text-btn back-link" onClick={()=>setSelectedProject(null)}><ArrowLeft size={15}/> All projects</button>}<h1>{header}<span className="brand-dot">.</span></h1><p className="muted">{desc}</p></div>
      {section!=="today"&&<div className="heading-actions">{projectOverview?<button className="primary" onClick={()=>open("new-project")}><Plus size={17}/>New project</button>:<button className="primary" onClick={newTask} disabled={!!currentProject?.archived_at}><Plus size={17}/>Add task</button>}</div>}
    </div>
    {failure&&<div className="error board-error" role="alert">{failure}<button className="text-btn" onClick={load}>Retry</button></div>}
    {loading?<div className="panel task-empty"><p className="muted">Loading your workspace…</p></div>:<>
    {projectOverview?<><div className="project-toolbar"><span className="muted">{projects.filter(p=>!p.archived_at).length} active projects</span><label className="checkbox-label"><input type="checkbox" checked={showArchivedProjects} onChange={e=>setShowArchivedProjects(e.target.checked)}/>Show archived</label></div><div className="project-grid">
      {projects.filter(p=>showArchivedProjects||!p.archived_at).map(p=>{const ts=active.filter(t=>t.project_id===p.id),done=ts.filter(t=>t.status==="completed").length;return <button key={p.id} className="panel project-card" onClick={()=>{setSelectedProject(p.id);setFilter("all");setSearch("");setPriority("any");}}><div className="project-card-top"><div className="project-icon" style={{background:p.color+"20",color:p.color}}><Folder size={24}/></div>{p.archived_at&&<span className="task-status">Archived</span>}</div><h2>{p.name}</h2><p className="muted">{p.description||"No description"}</p><div className="project-progress"><div style={{width:ts.length?done/ts.length*100+"%":"0",background:p.color}}/></div><small>{done} of {ts.length} tasks completed</small></button>;})}
      {!projects.filter(p=>showArchivedProjects||!p.archived_at).length&&<div className="panel task-empty project-empty"><div className="empty-icon"><Folder size={28}/></div><h3>Create your first project</h3><p>Group related tasks together and track completion.</p><button className="primary" onClick={()=>open("new-project")}><Plus size={16}/>New project</button></div>}
    </div></>:<>
      {currentProject&&<div className="project-detail-actions"><button className="secondary" onClick={()=>open("edit-project",{id:currentProject.id})}><Pencil size={15}/> Edit project</button><button className="secondary" disabled={busy} onClick={()=>void saveProject({archived:!currentProject.archived_at},currentProject.id).catch(()=>{})}>{currentProject.archived_at?<RotateCcw size={15}/>:<Archive size={15}/>} {currentProject.archived_at?"Restore":"Archive"}</button><button className="secondary danger-text" onClick={()=>open("delete-project",{id:currentProject.id})}><Trash2 size={15}/>Delete</button></div>}
      {section!=="today"&&toolbar}
      {filter==="archived"&&needsArchive?(!failure&&<p role="status">Loading archived tasks…</p>):section==="today"?<div className="today-layout"><div className="task-groups">
        <div className="today-controls">
          <h2>Tasks</h2><span className="done-count"><Check size={15}/>{completed} of {todayCount} done</span>
          <button className="icon-btn" aria-label="Search and filter tasks" aria-expanded={showTools} onClick={()=>setShowTools(!showTools)}><Search size={18}/><SlidersHorizontal size={17}/></button>
          <button className="primary" onClick={newTask}><Plus size={16}/>Add task</button>
        </div>
        {(showTools||search||priority!=="any"||filter!=="all")&&toolbar}
        {todayGroups.filter(g=>g.items.length).length?todayGroups.filter(g=>g.items.length).map(g=>g.label==="Completed today"&&filter==="all"?<details key={g.label} className="finished"><summary>✓ Completed ({g.items.length})</summary>{group(g.label,g.items)}</details>:group(g.label,g.items)):group("Today's tasks",[],"Your day starts here")}</div><aside className="today-aside"><section className="panel"><div className="panel-heading"><h2>Schedule</h2><CalendarDays size={18}/></div><div className="upcoming-preview">{blocks.length?blocks.map(b=><Link key={b.id} href="/calendar" className="preview-row block-time" title={shortTime(b.start_at,timezone)+" – "+shortTime(b.end_at,timezone)}><small>{shortTime(b.start_at,timezone)}</small><span>{b.title}</span></Link>):<p className="muted">No time blocks for today.</p>}<Link href="/calendar" className="text-btn">Open calendar →</Link></div></section><TodayFocus timezone={timezone}/><TodayHabits timezone={timezone}/><details className="coming"><summary>Coming up</summary><section className="panel"><div className="upcoming-preview">{active.filter(t=>t.status!=="completed"&&nextDate(t,today)).sort((a,b)=>nextDate(a,today)!.localeCompare(nextDate(b,today)!)).slice(0,4).map(t=><button key={t.id} className="preview-row" disabled={actions.pending(t.id)} onClick={()=>actions.edit(t)}><span>{t.title}</span><small>{prettyDate(nextDate(t,today))}</small></button>)}{!active.some(t=>t.status!=="completed"&&nextDate(t,today))&&<p className="muted">Nothing scheduled ahead.</p>}<Link href="/upcoming" className="text-btn">View upcoming →</Link></div></section></details></aside></div>:
      <div className="task-groups">{section==="inbox"?group("Inbox",filtered.filter(t=>!t.project_id&&!t.planned_date),"Your inbox is clear"):section==="upcoming"?(upcomingDates.length?upcomingDates.map(d=>group(prettyDate(d),upcoming.get(d)!)):group("Upcoming tasks",[],"No upcoming tasks")):group(currentProject?"Project tasks":filter==="archived"?"Archived tasks":"All tasks",filtered.filter(t=>!currentProject||t.project_id===currentProject.id),"No tasks here yet")}</div>}
    </>}
    </>}
  </>;
}

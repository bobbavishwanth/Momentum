"use client";
import {useEffect,useState,type FormEvent} from "react";
import {Archive,CalendarDays,Check,Link2,Plus,Pencil,RotateCcw,Target,Trash2} from "lucide-react";
import {api} from "@/lib/api";
import {type Goal,type GoalInput,goalProgress,errorMessage} from "@/lib/execution";
import {type Task,prettyDate} from "@/lib/tasks";
import EditorPage,{useEditorRoute,MissingEditor} from "./editor-page";

const emptyGoal:GoalInput={title:"",description:"",unit:"",baseline:0,current_value:0,target:100,target_date:null,milestones:[],task_ids:[]};
function GoalEditor({goal,tasks,onSave,onClose}:{goal:Goal|null;tasks:Task[];onSave:(input:GoalInput)=>Promise<void>;onClose:()=>void}){
 const [form,setForm]=useState<GoalInput>(()=>goal?{title:goal.title,description:goal.description,unit:goal.unit,baseline:goal.baseline,current_value:goal.current_value,target:goal.target,target_date:goal.target_date,milestones:goal.milestones,task_ids:goal.task_ids}:emptyGoal);
 const [baseline,setBaseline]=useState(String(form.baseline)),[current,setCurrent]=useState(String(form.current_value)),[target,setTarget]=useState(String(form.target));
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[search,setSearch]=useState("");
 function change<K extends keyof GoalInput>(key:K,value:GoalInput[K]){setForm(old=>({...old,[key]:value}));}
 const matching=tasks.filter(t=>(!t.archived_at||form.task_ids.includes(t.id))&&t.title.toLowerCase().includes(search.toLowerCase()));
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{const v={...form,baseline:Number(baseline),current_value:Number(current),target:Number(target)};if(v.target<=v.baseline)throw Error("Target must exceed the baseline.");await onSave(v);onClose();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 return <EditorPage title={goal?"Edit goal":"New goal"} onClose={onClose} busy={busy}><form className="editor-form task-compose" onSubmit={submit}>
  <div className="task-writing"><label>Goal title<input value={form.title} required maxLength={200} onChange={e=>change("title",e.target.value)} placeholder="e.g. Reach Expert on Codeforces"/></label>
  <label>Description<textarea value={form.description} maxLength={5000} rows={2} onChange={e=>change("description",e.target.value)} placeholder="Why this goal matters"/></label>
  <div className="form-grid"><label>Baseline<input type="number" step="any" required value={baseline} onChange={e=>setBaseline(e.target.value)}/></label><label>Target<input type="number" step="any" required value={target} onChange={e=>setTarget(e.target.value)}/></label></div>
  <div className="form-grid"><label>Current value<input type="number" step="any" required value={current} onChange={e=>setCurrent(e.target.value)}/></label><label>Unit<input maxLength={40} value={form.unit} onChange={e=>change("unit",e.target.value)} placeholder="e.g. rating"/></label></div>
  <label>Target date (optional)<input type="date" value={form.target_date??""} onChange={e=>change("target_date",e.target.value||null)}/></label>
  </div>
 <div className="task-plan"><fieldset className="color-field"><legend>Milestones</legend><div className="milestone-editor">{form.milestones.map((m,i)=><div className="milestone-edit-row" key={i}><input type="checkbox" aria-label={`Complete milestone ${i+1}`} checked={m.completed} onChange={e=>change("milestones",form.milestones.map((x,j)=>j===i?{...x,completed:e.target.checked}:x))}/><input aria-label={`Milestone ${i+1}`} required maxLength={200} value={m.title} onChange={e=>change("milestones",form.milestones.map((x,j)=>j===i?{...x,title:e.target.value}:x))} placeholder="Describe a milestone"/><button type="button" className="icon-btn danger-text" aria-label={`Remove milestone ${i+1}`} onClick={()=>change("milestones",form.milestones.filter((_,j)=>i!==j))}><Trash2 size={16}/></button></div>)}</div><button type="button" className="secondary mini-action" disabled={form.milestones.length>=30} onClick={()=>change("milestones",[...form.milestones,{title:"",completed:false}])}><Plus size={15}/>Add milestone</button></fieldset>
  <fieldset className="color-field"><legend>Linked tasks ({form.task_ids.length})</legend><input aria-label="Search tasks to link" placeholder="Search tasks" value={search} onChange={e=>setSearch(e.target.value)}/><div className="goal-task-picker">{matching.length?matching.map(t=><label key={t.id} className="inline-checkbox"><input type="checkbox" checked={form.task_ids.includes(t.id)} disabled={!form.task_ids.includes(t.id)&&form.task_ids.length>=100} onChange={e=>change("task_ids",e.target.checked?[...form.task_ids,t.id]:form.task_ids.filter(id=>id!==t.id))}/><span>{t.title}{t.archived_at?" (archived)":""}</span></label>):<p className="muted">No matching tasks</p>}</div></fieldset>
  </div>
 {error&&<p className="error" role="alert">{error}</p>}<div className="editor-actions"><button className="secondary" type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="primary" disabled={busy||!form.title.trim()}>{busy?"Saving…":goal?"Save changes":"Create goal"}</button></div>
 </form></EditorPage>;
}
function ProgressEditor({goal,onSave,onClose}:{goal:Goal;onSave:(n:number)=>Promise<void>;onClose:()=>void}){
 const [value,setValue]=useState(String(goal.current_value)),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{await onSave(Number(value));onClose();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 return <EditorPage title="Update progress" onClose={onClose} busy={busy}><form className="editor-form" onSubmit={submit}><p className="muted">{goal.title} · Target: {goal.target} {goal.unit}</p><label>Current value<input required type="number" step="any" value={value} onChange={e=>setValue(e.target.value)}/></label>{error&&<p className="error" role="alert">{error}</p>}<div className="editor-actions"><button className="secondary" type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="primary" disabled={busy}>Save progress</button></div></form></EditorPage>;
}
export default function GoalsWorkspace(){
 const [goals,setGoals]=useState<Goal[]>([]),[tasks,setTasks]=useState<Task[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState(""),[busy,setBusy]=useState(false),[archived,setArchived]=useState(false);

 async function load(){setLoading(true);setError("");try{const [g,t]=await Promise.all([api<Goal[]>("/goals"),api<Task[]>("/tasks?include_archived=true")]);setGoals(g);setTasks(t);}catch(e){setError(errorMessage(e));}finally{setLoading(false);}}
 useEffect(()=>{void load();},[]);
 async function mutate(fn:()=>Promise<unknown>){setBusy(true);setError("");try{await fn();try{setGoals(await api<Goal[]>("/goals"));}catch{setError("Saved, but refreshing failed. Click Retry.");}}finally{setBusy(false);}}
 const filtered=goals.filter(g=>archived?!!g.archived_at:!g.archived_at),active=goals.filter(g=>!g.archived_at),done=active.filter(g=>g.current_value>=g.target);

 const {page,id,open,close}=useEditorRoute();
 const selected=goals.find(row=>row.id===id);
 const editor=page==="new-goal"?null:page==="edit-goal"?selected:undefined;
 const deleting=page==="delete-goal"?selected:null;
 const progress=page==="progress"?selected:null;
 if(page&&(loading||(editor===undefined&&!deleting&&!progress)))return <MissingEditor loading={loading} error={error} onClose={close}/>;
 if(editor!==undefined)return <GoalEditor goal={editor} tasks={tasks} onClose={close} onSave={data=>mutate(()=>api(editor?"/goals/"+editor.id:"/goals",editor?"PUT":"POST",data))}/>;
 if(progress)return <ProgressEditor goal={progress} onClose={close} onSave={current_value=>mutate(()=>api("/goals/"+progress.id+"/progress","PATCH",{current_value}))}/>;
 if(deleting)return <EditorPage title="Delete goal?" onClose={close} busy={busy}><div className="editor-form"><p className="muted">Delete “{deleting.title}” permanently? Linked tasks will be kept.</p>{error&&<p role="alert" className="error">{error}</p>}<div className="editor-actions"><button className="secondary" disabled={busy} onClick={close}>Cancel</button><button className="danger-button" disabled={busy} onClick={()=>void mutate(()=>api("/goals/"+deleting.id,"DELETE")).then(()=>close()).catch(e=>setError(errorMessage(e)))}>Delete goal</button></div></div></EditorPage>;
 return <>
 <div className="page-heading task-page-heading"><div><h1>Goals<span className="brand-dot">.</span></h1><p className="muted">Turn long-term outcomes into measurable progress.</p></div><div className="heading-actions"><button className="primary" onClick={()=>open("new-goal")} disabled={loading}><Plus size={17}/>New goal</button></div></div>
 {error&&<div className="error board-error" role="alert">{error}<button className="text-btn" onClick={()=>void load()}>Retry</button></div>}
 <div className="execution-toolbar"><span className="muted">{active.length-done.length} in progress · {done.length} reached</span><div className="segmented"><button aria-pressed={!archived} onClick={()=>setArchived(false)}>Current</button><button aria-pressed={archived} onClick={()=>setArchived(true)}>Archived</button></div></div>
 {loading?<div className="panel task-empty"><p>Loading goals…</p></div>:<div className="goal-grid">
 {filtered.map(g=>{const linked=tasks.filter(t=>g.task_ids.includes(t.id)),complete=g.current_value>=g.target,pct=goalProgress(g);return <section key={g.id} className="panel goal-card"><div className="goal-card-top"><div className="project-icon goal-icon"><Target size={23}/></div><span className={"goal-status "+(complete?"reached":"")}>{g.archived_at?"Archived":complete?"Reached":"In progress"}</span><div className="goal-card-actions"><button className="icon-btn" aria-label={"Edit "+g.title} onClick={()=>open("edit-goal",{id:g.id})} disabled={busy||!!g.archived_at}><Pencil size={17}/></button><button className="icon-btn" aria-label={(g.archived_at?"Restore ":"Archive ")+g.title} disabled={busy} onClick={()=>void mutate(()=>api("/goals/"+g.id+"/archive","PATCH",{archived:!g.archived_at})).catch(e=>setError(errorMessage(e)))}>{g.archived_at?<RotateCcw size={17}/>:<Archive size={17}/>}</button><button className="icon-btn danger-text" aria-label={"Delete "+g.title} disabled={busy} onClick={()=>open("delete-goal",{id:g.id})}><Trash2 size={17}/></button></div></div><h2>{g.title}</h2>{g.description&&<p className="muted">{g.description}</p>}{g.target_date&&<span className="goal-deadline muted"><CalendarDays size={15}/> Target {prettyDate(g.target_date)}</span>}
 <div className="goal-measure"><div><strong>{g.current_value.toLocaleString()}</strong><span> / {g.target.toLocaleString()} {g.unit}</span></div><b>{Math.round(pct)}%</b></div><div className="project-progress" role="progressbar" aria-label={g.title+" progress"} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><div style={{width:pct+"%",background:complete?"#23966b":"var(--accent)"}}/></div><small className="muted">Baseline: {g.baseline.toLocaleString()} {g.unit}</small>
 {!!g.milestones.length&&<div className="goal-details"><div className="goal-details-heading"><strong>Milestones</strong><span className="muted">{g.milestones.filter(m=>m.completed).length}/{g.milestones.length}</span></div>{g.milestones.map((m,i)=><div className="goal-milestone" key={i}><span className={"milestone-check "+(m.completed?"done":"")}>{m.completed&&<Check size={12}/>}</span><span className={m.completed?"milestone-done":""}>{m.title}</span></div>)}</div>}
 {!!linked.length&&<div className="goal-details"><div className="goal-details-heading"><strong><Link2 size={14}/> Linked tasks</strong><span className="muted">{linked.filter(t=>t.status==="completed").length}/{linked.length}</span></div>{linked.map(t=><div className="goal-milestone" key={t.id}><span className={"milestone-check "+(t.status==="completed"?"done":"")}>{t.status==="completed"&&<Check size={12}/>}</span><span>{t.title}</span></div>)}</div>}
 <button className="secondary goal-progress-btn" disabled={!!g.archived_at||busy} onClick={()=>open("progress",{id:g.id})}>Update progress</button></section>})}
 {!filtered.length&&<section className="panel task-empty project-empty"><div className="empty-icon"><Target size={28}/></div><h3>{archived?"No archived goals":"Create your first goal"}</h3><p>{archived?"Archived goals will appear here.":"Set a baseline, a target and milestones."}</p>{!archived&&<button className="primary" onClick={()=>open("new-goal")}><Plus size={16}/>New goal</button>}</section>}
 </div>}
 </>;
}

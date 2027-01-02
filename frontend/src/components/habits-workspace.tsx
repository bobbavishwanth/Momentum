"use client";
import {useCallback,useEffect,useRef,useState,type FormEvent} from "react";
import Link from "./workspace-link";
import {Archive,Check,Flame,Pencil,Plus,Repeat2,RotateCcw,Trash2} from "lucide-react";
import {api} from "@/lib/api";
import {type Habit,type HabitInput,type HabitState,habitPath,errorMessage} from "@/lib/execution";
import {localDate,prettyDate} from "@/lib/tasks";
import {dayNames} from "@/lib/planning";
import EditorPage,{useEditorRoute,MissingEditor} from "./editor-page";
import {IDLE_REFRESH_MS,useVisiblePolling} from "./use-visible-polling";

const weekday = new Intl.DateTimeFormat("en",{weekday:"narrow",timeZone:"UTC"});

type TodayHabit = Pick<Habit,"id"|"title"|"checked_today"> & Partial<Pick<Habit,"scheduled_today"|"archived_at">>;
export function useHabits<Brief extends boolean=false>(timezone:string,summary?:Brief){
 type Data = Brief extends true ? {today:string;habits:TodayHabit[]} : HabitState;
 const path=habitPath(timezone)+(summary?"&summary=true":"");
 const [state,setState]=useState<Data|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const lastRequest=useRef(0),mutating=useRef(false);
 const load=useCallback(async()=>{
  if(mutating.current)return;
  const serial=++lastRequest.current;
  try{const s=await api<Data>(path);if(serial===lastRequest.current){setState(s);setError("");}}
  catch(e){if(serial===lastRequest.current)setError(errorMessage(e));}
 },[path]);
 useEffect(()=>()=>{++lastRequest.current;},[load]);
 useVisiblePolling(load,IDLE_REFRESH_MS);
 async function mutate(fn:()=>Promise<unknown>){
  if(mutating.current)return;mutating.current=true;++lastRequest.current;setBusy(true);setError("");
  try{await fn();try{setState(await api<Data>(path));}catch{setError("Saved, but refreshing failed. Click Retry.");}}
  finally{mutating.current=false;setBusy(false);}
 }
 function toggle(h:TodayHabit){if(!state)return;void mutate(()=>api("/habits/"+h.id+"/check-in","PUT",{date:state.today,completed:!h.checked_today,timezone})).catch(e=>{setError(errorMessage(e));});}
 return {state,error,setError,busy,load,mutate,toggle};
}
function HabitEditor({habit,timezone,onSave,onClose}:{habit:Habit|null;timezone:string;onSave:(input:HabitInput)=>Promise<void>;onClose:()=>void}){
 const [form,setForm]=useState<HabitInput>(()=>habit?{title:habit.title,description:habit.description,frequency:habit.frequency,weekdays:habit.weekdays,start_date:habit.start_date}:{title:"",description:"",frequency:"daily",weekdays:[0,1,2,3,4],start_date:localDate(new Date(),timezone)}),[busy,setBusy]=useState(false),[error,setError]=useState("");
 function change<K extends keyof HabitInput>(key:K,value:HabitInput[K]){setForm(old=>({...old,[key]:value}));}
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{await onSave(form);onClose();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 return <EditorPage title={habit?"Edit habit":"New habit"} onClose={onClose} busy={busy}><form className="editor-form" onSubmit={submit}>
  <label>Habit name<input required maxLength={200} value={form.title} onChange={e=>change("title",e.target.value)} placeholder="e.g. Solve one problem"/></label>
  <label>Description<textarea maxLength={5000} rows={2} value={form.description} onChange={e=>change("description",e.target.value)} placeholder="Optional"/></label>
  <label>Schedule<select value={form.frequency} onChange={e=>change("frequency",e.target.value as HabitInput["frequency"])}><option value="daily">Every day</option><option value="weekdays">Selected weekdays</option></select></label>
  {form.frequency==="weekdays"&&<fieldset className="color-field"><legend>Repeat on</legend><div className="weekday-options">{dayNames.map((d,i)=><button type="button" key={d} aria-pressed={form.weekdays.includes(i)} onClick={()=>change("weekdays",form.weekdays.includes(i)?form.weekdays.filter(n=>n!==i):[...form.weekdays,i].sort())}>{d}</button>)}</div></fieldset>}
  <label>Start date<input type="date" required value={form.start_date} onChange={e=>change("start_date",e.target.value)}/></label>
  {habit&&<p className="muted">Past check-ins stay saved. Streaks are calculated using your current schedule.</p>}
  {error&&<p className="error" role="alert">{error}</p>}<div className="editor-actions"><button type="button" className="secondary" disabled={busy} onClick={onClose}>Cancel</button><button className="primary" disabled={busy||!form.title.trim()||form.frequency==="weekdays"&&!form.weekdays.length}>{busy?"Saving…":habit?"Save changes":"Create habit"}</button></div>
 </form></EditorPage>;
}
export default function HabitsWorkspace({timezone}:{timezone:string}){
 const {state,error,setError,busy,load,mutate,toggle}=useHabits(timezone);
 const [archived,setArchived]=useState(false);
 const habits=state?.habits??[],active=habits.filter(h=>!h.archived_at),scheduled=active.filter(h=>h.scheduled_today),checked=scheduled.filter(h=>h.checked_today),filtered=habits.filter(h=>archived?!!h.archived_at:!h.archived_at);

 const {page,id,open,close}=useEditorRoute();
 const selected=habits.find(row=>row.id===id);
 const editor=page==="new-habit"?null:page==="edit-habit"?selected:undefined;
 const deleting=page==="delete-habit"?selected:null;
 if(page&&(!state||(editor===undefined&&!deleting)))return <MissingEditor loading={!state} error={error} onClose={close}/>;
 if(editor!==undefined)return <HabitEditor habit={editor} timezone={timezone} onClose={close} onSave={data=>mutate(()=>api(editor?"/habits/"+editor.id:"/habits",editor?"PUT":"POST",data))}/>;
 if(deleting)return <EditorPage title="Delete habit?" onClose={close} busy={busy}><div className="editor-form"><p className="muted">Permanently delete “{deleting.title}” and its check-in history?</p>{error&&<p className="error" role="alert">{error}</p>}<div className="editor-actions"><button className="secondary" disabled={busy} onClick={close}>Cancel</button><button className="danger-button" disabled={busy} onClick={()=>void mutate(()=>api("/habits/"+deleting.id,"DELETE")).then(()=>close()).catch(e=>setError(errorMessage(e)))}>Delete habit</button></div></div></EditorPage>;
 return <>
 <div className="page-heading task-page-heading"><div><h1>Habits<span className="brand-dot">.</span></h1><p className="muted">Build consistency, one check-in at a time.</p></div><div className="heading-actions"><button className="primary" disabled={!state} onClick={()=>open("new-habit")}><Plus size={17}/>New habit</button></div></div>
 {error&&<div className="error board-error" role="alert">{error}<button className="text-btn" onClick={()=>void load()}>Retry</button></div>}
 <div className="habit-summary panel"><div><span className="muted">Today's check-ins {state&&" · "+prettyDate(state.today)}</span><strong>{checked.length}<span> / {scheduled.length}</span></strong></div><div className="habit-summary-progress"><div className="project-progress" role="progressbar" aria-label="Today's habits completed" aria-valuenow={checked.length} aria-valuemin={0} aria-valuemax={Math.max(scheduled.length,1)}><div style={{width:(scheduled.length?checked.length/scheduled.length*100:0)+"%",background:"var(--accent)"}}/></div><small className="muted">{scheduled.length?checked.length===scheduled.length?"All scheduled habits complete":"Check in as you finish":"No habits scheduled today"}</small></div></div>
 <div className="execution-toolbar"><span className="muted">14-day history</span><div className="segmented"><button aria-pressed={!archived} onClick={()=>setArchived(false)}>Current</button><button aria-pressed={archived} onClick={()=>setArchived(true)}>Archived</button></div></div>
 {!state?<div className="panel task-empty"><p>Loading habits…</p></div>:<div className="habit-grid">
 {filtered.map(h=><section className="panel habit-card" key={h.id}><div className="habit-card-top"><div className="project-icon goal-icon"><Repeat2 size={21}/></div><div className="habit-title"><h2>{h.title}</h2><span className="muted">{h.frequency==="daily"?"Every day":h.weekdays.map(i=>dayNames[i]).join(", ")} · From {prettyDate(h.start_date)}</span></div><div className="goal-card-actions"><button className="icon-btn" disabled={busy||!!h.archived_at} aria-label={"Edit "+h.title} onClick={()=>open("edit-habit",{id:h.id})}><Pencil size={17}/></button><button className="icon-btn" disabled={busy} aria-label={(h.archived_at?"Restore ":"Archive ")+h.title} onClick={()=>void mutate(()=>api("/habits/"+h.id+"/archive","PATCH",{archived:!h.archived_at})).catch(e=>setError(errorMessage(e)))}>{h.archived_at?<RotateCcw size={17}/>:<Archive size={17}/>}</button><button className="icon-btn danger-text" disabled={busy} aria-label={"Delete "+h.title} onClick={()=>open("delete-habit",{id:h.id})}><Trash2 size={17}/></button></div></div>{h.description&&<p className="muted">{h.description}</p>}
 <div className="habit-stats"><span><Flame size={17}/> <strong>{h.streak}</strong> {h.streak===1?"check-in":"check-ins"} streak</span><span className="muted">{h.total_checkins} total</span></div>
 <div className="habit-history">{h.history.map(d=><div key={d.date} className="habit-day"><span>{weekday.format(new Date(d.date+"T12:00:00Z"))}</span><div title={`${prettyDate(d.date)}: ${d.completed?"Completed":d.scheduled?"Not checked in":"Not scheduled"}`} aria-label={`${d.date} ${d.completed?"completed":d.scheduled?"not checked in":"not scheduled"}`} className={"habit-square "+(d.completed?"complete":!d.scheduled?"off":"")+(d.date===state.today?" current":"")}>{d.completed&&<Check size={13}/>}</div></div>)}</div>
 {h.archived_at?<span className="muted">Archived · history retained</span>:h.scheduled_today||h.checked_today?<button className={h.checked_today?"secondary habit-check-button":"primary habit-check-button"} disabled={busy} onClick={()=>toggle(h)}><Check size={17}/>{h.checked_today?"Checked in · Undo":"Check in today"}</button>:<span className="muted habit-off">Not scheduled today</span>}
 </section>)}
 {!filtered.length&&<section className="panel task-empty project-empty"><div className="empty-icon"><Repeat2 size={28}/></div><h3>{archived?"No archived habits":"Build your first habit"}</h3><p>{archived?"Archived habits will appear here.":"Choose a routine and its schedule."}</p>{!archived&&<button className="primary" onClick={()=>open("new-habit")}><Plus size={16}/>New habit</button>}</section>}
 </div>}
 </>;
}

export function TodayHabits({timezone}:{timezone:string}){
 const {state,error,busy,load,toggle}=useHabits(timezone,true);
 const habits=state?.habits.filter(h=>!h.archived_at&&(h.scheduled_today!==false||h.checked_today))??[];
 return <section className="panel"><div className="panel-heading"><h2>Habits</h2><Repeat2 size={18}/></div><div className="upcoming-preview">{error?<p className="error" role="alert">{error} <button className="text-btn" onClick={()=>void load()}>Retry</button></p>:!state?<p className="muted">Loading habits…</p>:habits.length?habits.map(h=><button key={h.id} className="today-habit-row" disabled={busy} aria-pressed={h.checked_today} onClick={()=>toggle(h)}><span className={"milestone-check "+(h.checked_today?"done":"")}>{h.checked_today&&<Check size={12}/>}</span><span>{h.title}</span></button>):<p className="muted">No habits scheduled today.</p>}<Link className="text-btn" href="/habits">View habits →</Link></div></section>;
}

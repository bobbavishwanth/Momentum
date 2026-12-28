"use client";
import {useEffect,useMemo,useRef,useState,type FormEvent} from "react";
import {CalendarDays,ChevronLeft,ChevronRight,Clock,Plus,Trash2,Link2,AlertCircle,Repeat2} from "lucide-react";
import Link from "next/link";
import EditorPage,{useEditorRoute,MissingEditor} from "./editor-page";
import {api} from "@/lib/api";
import {type Task,type Project,localDate,shiftDate,prettyDate} from "@/lib/tasks";
import {type TimeBlock,type BlockInput,weekStart,rangeQuery,layoutDay,wallDateTime,localToUTC,addLocalMinutes,initialBlockEnd,defaultStart,shortTime} from "@/lib/planning";

type Draft = {block?:TimeBlock;task?:Task;date:string;time?:string};
function err(e:unknown){return e instanceof Error?e.message:"Unable to complete your request.";}
function BlockEditor({draft,tasks,blocks,timezone,onSave,onDelete,onClose}:{draft:Draft;tasks:Task[];blocks:TimeBlock[];timezone:string;onSave:(data:BlockInput,id?:string)=>Promise<void>;onDelete:(b:TimeBlock)=>Promise<void>;onClose:()=>void}){
 const b=draft.block,t=draft.task;
 const initialStart=b?wallDateTime(b.start_at,timezone):draft.time?draft.date+"T"+draft.time:defaultStart(draft.date,timezone);
 const [title,setTitle]=useState(b?.title??t?.title??""),[notes,setNotes]=useState(b?.notes??""),[taskId,setTaskId]=useState(b?.task_id??t?.id??"");
 const [start,setStart]=useState(initialStart),[end,setEnd]=useState(()=>b?wallDateTime(b.end_at,timezone):initialBlockEnd(initialStart,t?.estimated_minutes??60,timezone));
 const [busy,setBusy]=useState(false),[error,setError]=useState(""),[deleting,setDeleting]=useState(false);
 let overlap=false,duration=0,validationError="";
 try{const s=Date.parse(localToUTC(start,timezone,b?.start_at)),e=Date.parse(localToUTC(end,timezone,b?.end_at));duration=(e-s)/60000;overlap=duration>0&&blocks.some(x=>x.id!==b?.id&&Date.parse(x.start_at)<e&&Date.parse(x.end_at)>s);}catch(e){validationError=err(e);}
 function chooseTask(id:string){setTaskId(id);const task=tasks.find(x=>x.id===id);if(task&&!title.trim()){setTitle(task.title);if(task.estimated_minutes)try{setEnd(addLocalMinutes(start,task.estimated_minutes,timezone,b?.start_at));}catch{}}}
 function changeStart(value:string){let length=duration>0?duration:60;setStart(value);try{setEnd(addLocalMinutes(value,length,timezone,b?.start_at));}catch{}}
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{const start_at=localToUTC(start,timezone,b?.start_at),end_at=localToUTC(end,timezone,b?.end_at);if(Date.parse(end_at)<=Date.parse(start_at))throw Error("End time must be after start time.");await onSave({title,notes,task_id:taskId||null,start_at,end_at},b?.id);onClose();}catch(e){setError(err(e));}finally{setBusy(false);}}
 async function remove(){if(!b)return;setBusy(true);setError("");try{await onDelete(b);onClose();}catch(e){setError(err(e));}finally{setBusy(false);}}
 return <EditorPage title={b?"Edit time block":"New time block"} onClose={onClose} busy={busy}><form className="editor-form" onSubmit={submit}>
 <label>Title<input autoFocus required maxLength={200} value={title} onChange={e=>setTitle(e.target.value)} placeholder="e.g. Deep work"/></label>
 <label>Linked task<select value={taskId} onChange={e=>chooseTask(e.target.value)}><option value="">No task</option>{tasks.filter(x=>!x.parent_task_id&&(!x.archived_at||x.id===taskId)).map(x=><option key={x.id} value={x.id}>{x.title}{x.archived_at?" (archived)":x.status==="completed"?" (completed)":""}</option>)}</select></label>
 <div className="form-grid"><label>Start<input type="datetime-local" required value={start} onChange={e=>changeStart(e.target.value)}/></label>
 <label>End<input type="datetime-local" required value={end} onChange={e=>setEnd(e.target.value)}/></label>
 </div><p className="muted calendar-form-duration"><Clock size={15}/> {duration>0?`${Math.floor(duration/60)}h ${Math.round(duration%60)}m`:"Choose a valid interval"} · {timezone}</p>
 {validationError&&<p className="error" role="alert">{validationError}</p>}
 {duration>1440&&<p className="error" role="alert">A time block cannot exceed 24 hours.</p>}
 {overlap&&<div className="overlap-warning"><AlertCircle size={17}/>This overlaps another visible time block. You can still save it.</div>}
 <label>Notes<textarea rows={3} maxLength={5000} value={notes} onChange={e=>setNotes(e.target.value)} placeholder="Optional"/></label>
 {error&&<p className="error" role="alert">{error}</p>}
 {deleting?<div className="delete-confirm"><p>Delete this time block? The linked task is kept.</p><button type="button" className="secondary" onClick={()=>setDeleting(false)} disabled={busy}>Keep block</button><button type="button" className="danger-button" onClick={remove} disabled={busy}>Delete block</button></div>:<div className="editor-actions">{b&&<button type="button" className="secondary danger-text editor-delete" onClick={()=>setDeleting(true)} disabled={busy}><Trash2 size={15}/>Delete</button>}<button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="primary" disabled={busy||!title.trim()||duration<=0||duration>1440}>{busy?"Saving…":b?"Save changes":"Create block"}</button></div>}
 </form></EditorPage>;
}

export default function CalendarWorkspace({timezone}:{timezone:string}){
 const {page,id,query,open,close}=useEditorRoute();
 const day=query.get("date")||"";
 const validDay=/^\d{4}-\d{2}-\d{2}$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().startsWith(day);
 const [date,setDate]=useState(()=>validDay?day:localDate(new Date(),timezone)),[mode,setMode]=useState<"day"|"week">(query.get("mode")==="day"?"day":"week");
 const [tasks,setTasks]=useState<Task[]>([]),[projects,setProjects]=useState<Project[]>([]),[blocks,setBlocks]=useState<TimeBlock[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState("");
 const [now,setNow]=useState(()=>new Date());
 const scrollRef=useRef<HTMLDivElement>(null);
 const today=localDate(now,timezone),start=mode==="week"?weekStart(date):date,days=mode==="week"?7:1;
 const dates=useMemo(()=>Array.from({length:days},(_,i)=>shiftDate(start,i)),[start,days]);
 const requestKey=rangeQuery(start,days,timezone);
 async function load(visible=true){
   if(visible)setLoading(true);setError("");
   try{await api("/recurrence-rules/generate","POST",{timezone});const [bs,ts,ps]=await Promise.all([api<TimeBlock[]>("/time-blocks?"+requestKey),api<Task[]>("/tasks?include_archived=true"),api<Project[]>("/projects?include_archived=true")]);setBlocks(bs);setTasks(ts);setProjects(ps);}
   catch(e){setError(err(e));if(visible)setBlocks([]);}finally{if(visible)setLoading(false);}
 }
 useEffect(()=>{let cancelled=false;setLoading(true);setError("");(async()=>{try{await api("/recurrence-rules/generate","POST",{timezone});const [bs,ts,ps]=await Promise.all([api<TimeBlock[]>("/time-blocks?"+requestKey),api<Task[]>("/tasks?include_archived=true"),api<Project[]>("/projects?include_archived=true")]);if(!cancelled){setBlocks(bs);setTasks(ts);setProjects(ps);}}catch(e){if(!cancelled){setError(err(e));setBlocks([]);}}finally{if(!cancelled)setLoading(false);}})();return()=>{cancelled=true;};},[requestKey,timezone]);
 useEffect(()=>{const timer=setInterval(()=>setNow(new Date()),60000);return()=>clearInterval(timer);},[]);
 useEffect(()=>{if(!loading&&scrollRef.current)scrollRef.current.scrollTop=8*48;},[loading,mode,start,page]);
 async function save(data:BlockInput,id?:string){
   const result=await api<TimeBlock>(id?"/time-blocks/"+id:"/time-blocks",id?"PUT":"POST",data);
   const next=localDate(new Date(result.start_at),timezone);if(next<dates[0]||next>dates[dates.length-1])setDate(next);else await load(false);
 }
 async function remove(b:TimeBlock){await api("/time-blocks/"+b.id,"DELETE");await load(false);}
 const rangeLabel=mode==="day"?new Intl.DateTimeFormat("en",{weekday:"long",month:"long",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(date+"T12:00:00Z")):`${prettyDate(dates[0])} – ${prettyDate(dates[6])}`;
 const taskById=new Map(tasks.map(t=>[t.id,t])),projectById=new Map(projects.map(p=>[p.id,p]));
 function setDraft(d:Draft){open(d.block?"edit-block":"new-block",{id:d.block?.id,date:d.date,time:d.time,task:d.task?.id,mode});}
 function openBlock(block:TimeBlock){setDraft({block,date:localDate(new Date(block.start_at),timezone)});}
 function scheduleTask(task:Task,d:string){setDraft({task,date:d});}
 const nowMin=+wallDateTime(now,timezone).slice(11,13)*60 + +wallDateTime(now,timezone).slice(14,16);

 const block=blocks.find(b=>b.id===id),task=taskById.get(query.get("task")||"");
 const time=query.get("time")||undefined;
 const draft:Draft|null=page==="edit-block"&&block?{block,date:day}:page==="new-block"&&validDay&&(!time||/^([01]\d|2[0-3]):[0-5]\d$/.test(time))?{date:day,time,task}:null;
 if(page&&(loading||!draft))return <MissingEditor loading={loading} error={error} onClose={close}/>;
 if(draft)return <BlockEditor draft={draft} tasks={tasks} blocks={blocks} timezone={timezone} onSave={save} onDelete={remove} onClose={close}/>;
 return <>
 <div className="page-heading task-page-heading"><div><h1>Calendar<span className="brand-dot">.</span></h1><p className="muted">Plan your time and turn tasks into scheduled work.</p></div><div className="heading-actions"><button className="primary" onClick={()=>setDraft({date})}><Plus size={17}/>Add block</button></div></div>
 {error&&<div className="error board-error" role="alert">{error}<button className="text-btn" onClick={()=>void load()}>Retry</button></div>}
 <div className="calendar-controls"><div className="calendar-navigation"><button className="icon-btn" aria-label="Previous period" onClick={()=>setDate(shiftDate(date,-days))}><ChevronLeft size={21}/></button><button className="secondary" onClick={()=>setDate(today)}>Today</button><button className="icon-btn" aria-label="Next period" onClick={()=>setDate(shiftDate(date,days))}><ChevronRight size={21}/></button><strong className="calendar-range">{rangeLabel}</strong></div><div className="calendar-view"><div className="segmented"><button aria-pressed={mode==="day"} onClick={()=>setMode("day")}>Day</button><button aria-pressed={mode==="week"} onClick={()=>setMode("week")}>Week</button></div><Link className="calendar-zone" href="/settings" title="Change time zone">{timezone.replaceAll("_"," ")}</Link></div></div>
 <section className="panel calendar-panel">
 {loading?<div className="task-empty"><p className="muted">Loading calendar…</p></div>:<div className="calendar-scroll" ref={scrollRef}>
 <div className={"calendar-grid "+(mode==="day"?"one-day":"")} style={{gridTemplateColumns:`58px repeat(${days},minmax(${mode==="day"?220:115}px,1fr))`}}>
 <div className="calendar-corner"><Clock size={17}/></div>
 {dates.map(d=>{const dayTasks=tasks.filter(t=>!t.archived_at&&!t.parent_task_id&&t.status!=="completed"&&(t.due_date===d||t.planned_date===d));return <div key={d} className={"calendar-day-header "+(d===today?"current-day":"")}>
  <button className="day-label" onClick={()=>{setDate(d);setMode("day");}}><span>{new Intl.DateTimeFormat("en",{weekday:"short",timeZone:"UTC"}).format(new Date(d+"T12:00:00Z"))}</span><strong>{+d.slice(-2)}</strong></button>
  <div className="calendar-all-day">{dayTasks.map(t=><button key={t.id} className="all-day-task" title={`Schedule ${t.title}`} onClick={()=>scheduleTask(t,d)} style={{borderLeftColor:projectById.get(t.project_id??"")?.color??"var(--accent)"}}><span>{t.title}</span>{t.due_date===d&&<small>Due</small>}{t.recurrence_id&&<Repeat2 size={11}/>}</button>)}</div>
 </div>;})}
 <div className="calendar-hours">{Array.from({length:24},(_,hour)=><div key={hour} className="hour-label">{String(hour).padStart(2,"0")}:00</div>)}</div>
 {dates.map(d=><div className="calendar-day" key={d}>
  {Array.from({length:24},(_,hour)=><button key={hour} className="calendar-slot" aria-label={`Add block on ${d} at ${String(hour).padStart(2,"0")}:00`} title="Add time block" onClick={()=>setDraft({date:d,time:String(hour).padStart(2,"0")+":00"})}/>)}
  {layoutDay(blocks,d,timezone).map(({block,start:s,end:e,lane,lanes})=>{const task=taskById.get(block.task_id??""),color=projectById.get(task?.project_id??"")?.color??"#315bd7";return <button key={block.id} className="calendar-block" onClick={()=>openBlock(block)} title={`${block.title} · ${shortTime(block.start_at,timezone)}–${shortTime(block.end_at,timezone)}`} style={{top:s/60*48,left:`calc(${lane/lanes*100}% + 3px)`,width:`calc(${100/lanes}% - 6px)`,height:Math.max(24,(e-s)/60*48-2),borderLeftColor:color,backgroundColor:color+"20"}}>
   <span className="block-title">{block.title}</span>{e-s>=35&&<small>{shortTime(block.start_at,timezone)}–{shortTime(block.end_at,timezone)}</small>}{task&&e-s>=60&&<small className="block-task"><Link2 size={11}/>{task.title}</small>}
  </button>;})}
  {d===today&&<div className="now-line" style={{top:nowMin/60*48}}><i/></div>}
 </div>)}
 </div></div>}
 </section><div className="calendar-foot"><span><Link2 size={15}/>Click a planned task to schedule it.</span><span><CalendarDays size={15}/>Click an empty hour to add a block.</span></div>
 </>;
}

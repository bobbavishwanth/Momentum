"use client";
import {useEffect,useState,type FormEvent} from "react";
import {Timer,Play,Pause,Square,Coffee,Clock,Settings2,Link2} from "lucide-react";
import {api} from "@/lib/api";
import {type Task,type Project,localDate,prettyDate} from "@/lib/tasks";
import {type FocusKind,type FocusPreferences,durationText,timerText,errorMessage} from "@/lib/execution";
import {useFocus} from "./use-focus";
import EditorPage,{useEditorRoute,MissingEditor} from "./editor-page";

type Duration = {Hours:string; Minutes:string; Seconds:string};
function splitDuration(n:number):Duration {
 return {Hours:String(Math.floor(n/3600)),Minutes:String(Math.floor(n/60)%60),Seconds:String(n%60)};
}
function total({Hours,Minutes,Seconds}:Duration){
 return Number(Hours)*3600+Number(Minutes)*60+Number(Seconds);
}
function DurationFields({value,change}:{value:Duration;change:(next:Duration)=>void}){
 return <div className="duration-fields" role="group" aria-label="Focus duration">
   {(["Hours","Minutes","Seconds"] as const).map(unit=>
     <label key={unit}>{unit}
       <input inputMode="numeric" type="text" placeholder="00" value={value[unit]}
        maxLength={unit==="Hours"?4:2} onFocus={e=>e.target.select()}
        onChange={e=>{
          const raw=e.target.value;
          if(/^\d*$/.test(raw))change({...value,[unit]:raw});
        }}/>
     </label>)}
 </div>;
}
function durationError(value:Duration){
 if(Number(value.Minutes)>59||Number(value.Seconds)>59)return "Use 0–59 for minutes and seconds.";
 return total(value)===0?"Enter at least one second.":"";
}

function Preferences({value,onClose,onSaved}:{value:FocusPreferences;onClose:()=>void;onSaved:()=>void}){
 const [focus,setFocus]=useState(splitDuration(value.focus_seconds)),[rest,setRest]=useState(String(value.break_minutes)),[busy,setBusy]=useState(false),[error,setError]=useState("");
 async function save(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{await api("/focus/preferences","PUT",{focus_seconds:total(focus),break_minutes:Number(rest)});onSaved();onClose();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 return <EditorPage title="Timer preferences" onClose={onClose} busy={busy}><form className="editor-form" onSubmit={save}><DurationFields value={focus} change={setFocus}/>{durationError(focus)&&<p role="alert" className="muted">{durationError(focus)}</p>}<label>Break minutes<input type="number" min={1} max={60} required value={rest} onChange={e=>setRest(e.target.value)}/></label><p className="muted">Changes apply to future sessions.</p>{error&&<p role="alert" className="error">{error}</p>}<div className="editor-actions"><button type="button" disabled={busy} className="secondary" onClick={onClose}>Cancel</button><button className="primary" disabled={busy||!!durationError(focus)}>Save preferences</button></div></form></EditorPage>;
}

export default function FocusWorkspace({timezone}:{timezone:string}){
 const {state,remaining,error,busy,sync,mutate}=useFocus(timezone);
 const [kind,setKind]=useState<FocusKind>("focus"),[taskId,setTaskId]=useState(""),[projectId,setProjectId]=useState(""),[minutes,setMinutes]=useState<string|null>(null);
 const [custom,setCustom]=useState<Duration|null>(null);
 const [tasks,setTasks]=useState<Task[]>([]),[projects,setProjects]=useState<Project[]>([]),[loadError,setLoadError]=useState("");
 useEffect(()=>{let cancelled=false;Promise.all([api<Task[]>("/tasks"),api<Project[]>("/projects")]).then(([t,p])=>{if(!cancelled){setTasks(t.filter(x=>!x.archived_at&&x.status!=="completed"));setProjects(p.filter(x=>!x.archived_at));}}).catch(e=>{if(!cancelled)setLoadError(errorMessage(e));});return()=>{cancelled=true;};},[]);
 const active=state?.active,displayKind=active?.kind??kind,prefs=state?.preferences??{focus_seconds:1500,break_minutes:5};
 const duration=custom??splitDuration(prefs.focus_seconds);
 const chosen=kind==="focus"?total(duration):Number(minutes??prefs.break_minutes)*60;
 const invalid=kind==="focus"?durationError(duration):"";
 const shown=active?remaining:invalid?0:chosen;
 const progress=active?100*(active.target_seconds-remaining)/active.target_seconds:0;
 const history=state?.history??[],finished=state?.today_focus_sessions??0,todaySeconds=state?.today_focus_seconds??0;
 const selectedTask=tasks.find(t=>t.id===taskId);
 function start(e:FormEvent){e.preventDefault();if(invalid||chosen<1)return;void mutate("/focus/start","POST",{kind,seconds:chosen,task_id:kind==="focus"?taskId||null:null,project_id:kind==="focus"?selectedTask?.project_id??(taskId?null:projectId||null):null});}
 const changeKind=(next:FocusKind)=>{setKind(next);setMinutes(null);};

 const {page,open,close}=useEditorRoute();
 if(page==="timer-settings"&&!state)return <MissingEditor loading={!error} error={error} onClose={close}/>;
 if(page==="timer-settings")return <Preferences value={prefs} onClose={close} onSaved={()=>{setCustom(null);setMinutes(null);void sync();}}/>;
 return <>
 <div className="page-heading task-page-heading"><div><h1>Focus<span className="brand-dot">.</span></h1><p className="muted">Protect uninterrupted time for the work that matters.</p></div><div className="heading-actions"><button className="secondary" disabled={!state} onClick={()=>open("timer-settings")}><Settings2 size={17}/>Timer settings</button></div></div>
 {error&&<div className="error board-error" role="alert">{error}<button className="text-btn" onClick={()=>void sync()}>Retry</button></div>}
 <div className="execution-grid">
  <section className="panel timer-panel">
   {!active?<div className="segmented timer-segment"><button aria-pressed={kind==="focus"} onClick={()=>changeKind("focus")}><Timer size={16}/> Focus</button><button aria-pressed={kind==="break"} onClick={()=>changeKind("break")}><Coffee size={16}/> Break</button></div>:<span className="timer-kind">{displayKind==="focus"?<Timer size={18}/>:<Coffee size={18}/>} {displayKind==="focus"?"Focus session":"Break session"} · {active.status==="paused"?"Paused":"Running"}</span>}
   <div className="timer-ring" style={{background:"conic-gradient(var(--green) "+progress+"%, var(--line) 0)"}}><div className="timer-face"><span className="muted">{active?active.status==="paused"?"Paused":remaining===0?"Finishing…":"Time remaining":"Ready when you are"}</span><strong className={shown>=3600?"long-timer":""} aria-label="Time remaining">{timerText(shown)}</strong><span className="muted">{active?.task_title||active?.project_name|| (displayKind==="break"?"Take a break":"Focused work")}</span></div></div>
   {active?<div className="timer-actions"><button className="primary" disabled={busy||remaining===0} onClick={()=>void mutate("/focus/"+active.id+"/"+(active.status==="paused"?"resume":"pause"))}>{active.status==="paused"?<Play size={18}/>:<Pause size={18}/>} {active.status==="paused"?"Resume":"Pause"}</button><button className="secondary" disabled={busy} onClick={()=>void mutate("/focus/"+active.id+"/stop")}><Square size={15}/>Stop</button></div>:<form className="editor-form focus-start-form" onSubmit={start}>
    <div className="duration-controls">
      {kind==="focus"?<DurationFields value={duration} change={setCustom}/>:<label>Break minutes<input type="number" min={1} max={60} value={minutes??String(prefs.break_minutes)} required onChange={e=>setMinutes(e.target.value)}/></label>}
      {invalid&&<p role="alert" className="muted">{invalid}</p>}
      <button className="primary" disabled={busy||!state||!!invalid||chosen<1||kind==="break"&&chosen>3600}><Play size={18}/>Start {kind==="focus"?"focus":"break"}</button></div>
    {kind==="focus"&&<><label>Linked task (optional)<select value={taskId} onChange={e=>{setTaskId(e.target.value);setProjectId("");}}><option value="">No task</option>{tasks.map(t=><option key={t.id} value={t.id}>{t.title}</option>)}</select></label><label>Project (optional)<select value={taskId?selectedTask?.project_id??"":projectId} disabled={!!taskId} onChange={e=>setProjectId(e.target.value)}><option value="">No project</option>{projects.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label></>}
    {loadError&&<p className="muted">Could not load tasks or projects. You can still use an unlinked timer.</p>}
    
   </form>}
   <p className="muted timer-note">The timer keeps running after navigation or refresh. Stop it early to record only elapsed time.</p>
  </section>
  <div className="execution-side">
   <section className="panel focus-today"><div className="panel-heading"><h2>Focus sessions ended today</h2><Clock size={18}/></div><div className="focus-stat"><strong>{durationText(todaySeconds)}</strong><span className="muted">{finished} recorded {finished===1?"session":"sessions"}</span></div></section>
   <section className="panel"><div className="panel-heading"><h2>Recent sessions</h2><Timer size={18}/></div>
    {!state?<div className="task-empty"><p>Loading sessions…</p></div>:history.length?<div className="session-list">{history.map(s=><div key={s.id} className="session-row"><div className="session-icon">{s.kind==="focus"?<Timer size={18}/>:<Coffee size={18}/>}</div><div className="session-main"><strong>{s.task_title||s.project_name||(s.kind==="focus"?"Focus":"Break")}</strong><div className="task-meta"><span>{prettyDate(localDate(new Date(s.ended_at??s.started_at),timezone))}</span><span>{s.status==="completed"?"Completed":"Stopped"}</span>{s.task_title&&s.project_name&&<span><Link2 size={12}/>{s.project_name}</span>}</div></div><strong className="session-duration">{durationText(s.elapsed_seconds)}</strong></div>)}</div>:<div className="task-empty"><div className="empty-icon"><Clock size={24}/></div><h3>No sessions yet</h3><p>Finish a timer to build your history.</p></div>}
   </section>
  </div>
 </div>
 </>;
}

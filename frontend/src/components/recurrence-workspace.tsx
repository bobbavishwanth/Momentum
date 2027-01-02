"use client";
import {useEffect,useState,type FormEvent} from "react";
import {Archive,CalendarDays,Clock,Flag,Folder,Pause,Pencil,Play,Plus,Repeat2,Trash2} from "lucide-react";
import {api} from "@/lib/api";
import {type Project,type Priority,priorities,priorityLabels,localDate,prettyDate} from "@/lib/tasks";
import {type RecurrenceInput,type RecurrenceRule,type Frequency,dayNames} from "@/lib/planning";
import EditorPage,{useEditorRoute,MissingEditor} from "./editor-page";

function errorMessage(e:unknown){return e instanceof Error?e.message:"Something went wrong.";}
function ruleLabel(rule:RecurrenceInput){
 if(rule.frequency==="daily")return "Every day";
 if(rule.frequency==="weekly")return "Every "+new Intl.DateTimeFormat("en",{weekday:"long",timeZone:"UTC"}).format(new Date(rule.start_date+"T12:00:00Z"));
 return rule.weekdays.map(i=>dayNames[i]).join(", ");
}
function Editor({rule,timezone,projects,onSave,onClose}:{rule:RecurrenceRule|null;timezone:string;projects:Project[];onSave:(data:RecurrenceInput,id?:string)=>Promise<void>;onClose:()=>void}){
 const [form,setForm]=useState<RecurrenceInput>(()=>rule?{title:rule.title,description:rule.description,priority:rule.priority,project_id:rule.project_id,estimated_minutes:rule.estimated_minutes,frequency:rule.frequency,weekdays:rule.weekdays,start_date:rule.start_date,end_date:rule.end_date,due_on_occurrence:rule.due_on_occurrence,active:rule.active}:{title:"",description:"",priority:"none",project_id:null,estimated_minutes:null,frequency:"daily",weekdays:[0,1,2,3,4],start_date:localDate(new Date(),timezone),end_date:null,due_on_occurrence:false,active:true});
 const [busy,setBusy]=useState(false),[error,setError]=useState("");
 function change<K extends keyof RecurrenceInput>(k:K,v:RecurrenceInput[K]){setForm(old=>({...old,[k]:v}));}
 async function submit(e:FormEvent){e.preventDefault();setBusy(true);setError("");try{await onSave(form,rule?.id);onClose();}catch(e){setError(errorMessage(e));}finally{setBusy(false);}}
 return <EditorPage title={rule?"Edit recurring task":"New recurring task"} onClose={onClose} busy={busy}><form className="editor-form task-compose" onSubmit={submit}>
 <div className="task-writing"><label>Task title<input autoFocus required maxLength={200} value={form.title} onChange={e=>change("title",e.target.value)} placeholder="e.g. Solve a practice problem"/></label>
 <label>Description<textarea rows={6} maxLength={5000} value={form.description} onChange={e=>change("description",e.target.value)} placeholder="Optional"/></label>
 </div>
 <div className="task-plan"><label>Repeat<select value={form.frequency} onChange={e=>change("frequency",e.target.value as Frequency)}><option value="daily">Every day</option><option value="weekly">Every week (start date's weekday)</option><option value="weekdays">Selected weekdays</option></select></label>
 {form.frequency==="weekdays"&&<fieldset className="color-field"><legend>Repeat on</legend><div className="weekday-options">{dayNames.map((day,i)=><button key={day} type="button" aria-pressed={form.weekdays.includes(i)} onClick={()=>change("weekdays",form.weekdays.includes(i)?form.weekdays.filter(d=>d!==i):[...form.weekdays,i].sort())}>{day}</button>)}</div></fieldset>}
 <div className="form-grid"><label>Start date<input type="date" required value={form.start_date} onChange={e=>change("start_date",e.target.value)}/></label><label>End date (optional)<input type="date" min={form.start_date} value={form.end_date??""} onChange={e=>change("end_date",e.target.value||null)}/></label></div>
 <div className="form-grid"><label>Priority<select value={form.priority} onChange={e=>change("priority",e.target.value as Priority)}>{priorities.map(p=><option key={p} value={p}>{priorityLabels[p]}</option>)}</select></label><label>Estimated minutes<input type="number" min={1} max={1440} value={form.estimated_minutes??""} onChange={e=>change("estimated_minutes",e.target.value?Number(e.target.value):null)} placeholder="Optional"/></label></div>
 <label>Project<select value={form.project_id??""} onChange={e=>change("project_id",e.target.value||null)}><option value="">No project</option>{projects.filter(p=>!p.archived_at||p.id===form.project_id).map(p=><option key={p.id} value={p.id}>{p.name}{p.archived_at?" (archived)":""}</option>)}</select></label>
 <label className="inline-checkbox"><input type="checkbox" checked={form.due_on_occurrence} onChange={e=>change("due_on_occurrence",e.target.checked)}/>Also set the occurrence date as its deadline</label>
 {rule&&<p className="muted">Changes affect newly generated occurrences only. Existing tasks are preserved.</p>}
 </div>
 {error&&<p className="error" role="alert">{error}</p>}
 <div className="editor-actions"><button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button><button type="submit" className="primary" disabled={busy||!form.title.trim()||form.frequency==="weekdays"&&!form.weekdays.length}>{busy?"Saving…":rule?"Save changes":"Create rule"}</button></div></form></EditorPage>;
}
export default function RecurrenceWorkspace({timezone}:{timezone:string}){
 const [rules,setRules]=useState<RecurrenceRule[]>([]),[projects,setProjects]=useState<Project[]>([]),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState("");

 async function refresh(){
   // Generation writes tasks, never the rules or projects displayed here.
   const [r,p]=await Promise.all([
     api<RecurrenceRule[]>("/recurrence-rules"),
     api<Project[]>("/projects?include_archived=true"),
     api("/recurrence-rules/generate","POST",{timezone}),
   ]);
   setRules(r);
   setProjects(p);
 }
 function load(){setLoading(true);setError("");void refresh().catch(e=>setError(errorMessage(e))).finally(()=>setLoading(false));}
 useEffect(load,[timezone]);
 async function mutate(fn:()=>Promise<unknown>){setBusy(true);setError("");try{await fn();try{await refresh();}catch{setError("Saved, but refreshing failed. Click Retry.");}}finally{setBusy(false);}}
 async function save(data:RecurrenceInput,id?:string){await mutate(()=>api(id?"/recurrence-rules/"+id:"/recurrence-rules",id?"PUT":"POST",data));}
 function toggle(rule:RecurrenceRule){void mutate(()=>api("/recurrence-rules/"+rule.id+"/active","PATCH",{active:!rule.active})).catch(e=>setError(errorMessage(e)));}

 const {page,id,open,close}=useEditorRoute();
 const selected=rules.find(row=>row.id===id);
 const edit=page==="new-rule"?null:page==="edit-rule"?selected:undefined;
 const deleting=page==="delete-rule"?selected:null;
 if(page&&(loading||(edit===undefined&&!deleting)))return <MissingEditor loading={loading} error={error} onClose={close}/>;
 if(edit!==undefined)return <Editor rule={edit} timezone={timezone} projects={projects} onSave={save} onClose={close}/>;
 if(deleting)return <EditorPage title="Delete recurring rule?" onClose={close} busy={busy}><div className="editor-form"><p className="muted">“{deleting.title}” will no longer generate tasks. All existing occurrences are kept.</p>{error&&<p className="error">{error}</p>}<div className="editor-actions"><button className="secondary" disabled={busy} onClick={close}>Cancel</button><button className="danger-button" disabled={busy} onClick={()=>{void mutate(()=>api("/recurrence-rules/"+deleting.id,"DELETE")).then(()=>close()).catch(e=>setError(errorMessage(e)));}}>Delete rule</button></div></div></EditorPage>;
 return <>
  <div className="page-heading task-page-heading"><div><h1>Recurring<span className="brand-dot">.</span></h1><p className="muted">Create repeatable work without adding the same task each time.</p></div><div className="heading-actions"><button className="primary" onClick={()=>open("new-rule")}><Plus size={17}/>New rule</button></div></div>
  {error&&<div className="error board-error" role="alert">{error}<button className="text-btn" onClick={load}>Retry</button></div>}
  <div className="recurrence-info"><Repeat2 size={18}/><div><strong>Next 7 days, automatically</strong><p className="muted">New occurrences are generated when you open your workspace. Existing tasks are not changed when a rule is edited or paused.</p></div></div>
  <section className="panel"><div className="panel-heading"><h2>Recurring tasks <span className="group-count">{rules.filter(r=>r.active).length} active</span></h2><Repeat2 size={19}/></div>
   {loading?<div className="task-empty"><p className="muted">Loading rules…</p></div>:rules.length?rules.map(rule=>{const p=projects.find(x=>x.id===rule.project_id);return <div className="rule-row" key={rule.id}><div className="rule-icon"><Repeat2 size={20}/></div><div className="rule-main"><h3>{rule.title}</h3><div className="task-meta"><span><CalendarDays size={13}/>{ruleLabel(rule)}</span><span>From {prettyDate(rule.start_date)}</span>{rule.end_date&&<span>Until {prettyDate(rule.end_date)}</span>}{p&&<span className="project-label"><i style={{background:p.color}}/>{p.name}</span>}{rule.priority!=="none"&&<span className={"priority-label "+rule.priority}><Flag size={12}/>{priorityLabels[rule.priority]}</span>}{rule.estimated_minutes&&<span><Clock size={12}/>{rule.estimated_minutes} min</span>}</div><div className="rule-state">{!rule.active?<span className="task-status">Paused</span>:p?.archived_at?<span className="task-status">Project archived</span>:rule.end_date&&rule.end_date<localDate(new Date(),timezone)?<span className="task-status">Ended</span>:<span className="active-rule"><i/>Active</span>}</div></div><div className="rule-actions"><button className="icon-btn" title={rule.active?"Pause rule":"Resume rule"} aria-label={`${rule.active?"Pause":"Resume"} ${rule.title}`} disabled={busy} onClick={()=>toggle(rule)}>{rule.active?<Pause size={18}/>:<Play size={18}/>}</button><button className="icon-btn" title="Edit rule" aria-label={`Edit ${rule.title}`} onClick={()=>open("edit-rule",{id:rule.id})}><Pencil size={17}/></button><button className="icon-btn danger-text" aria-label={`Delete ${rule.title}`} title="Delete rule" onClick={()=>open("delete-rule",{id:rule.id})}><Trash2 size={17}/></button></div></div>; }):<div className="task-empty"><div className="empty-icon"><Repeat2 size={27}/></div><h3>Make recurring tasks automatic</h3><p>Create a daily, weekly, or custom weekday rule.</p><button className="primary" onClick={()=>open("new-rule")}><Plus size={16}/>New recurring task</button></div>}
  </section>
 </>;
}

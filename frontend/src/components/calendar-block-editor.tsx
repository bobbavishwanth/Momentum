"use client";

import {useEffect,useMemo,useRef,useState,type CSSProperties,type FormEvent} from "react";
import {AlertCircle,Clock,Trash2} from "lucide-react";
import CalendarDateTime,{type DateTimeFields} from "./calendar-date-time";
import EditorPage from "./editor-page";
import {api} from "@/lib/api";
import {blockColor,blockTiming,conflictQuery,intersectingBlocks,isCalendarDate,parseClockTime} from "@/lib/calendar";
import {defaultStart,localToUTC,shortTime,wallDateTime,type BlockInput,type TimeBlock} from "@/lib/planning";
import {localDate,type Project,type Task} from "@/lib/tasks";

export type BlockDraft={block?:TimeBlock;task?:Task;date:string;time?:string;end?:string};

const palette=[
  {name:"Red",color:"#C66D62"},
  {name:"Blue",color:"#6697C0"},
  {name:"Green",color:"#639C78"},
  {name:"Amber",color:"#C59A5D"},
  {name:"Violet",color:"#9C81B6"},
];

function fields(value:string):DateTimeFields {
  const [date,time]=value.split("T");
  return {date,time:time??""};
}

function localValue({date,time}:DateTimeFields,label:string):string {
  if(!isCalendarDate(date))throw Error("Enter a valid "+label+" date in YYYY-MM-DD format.");
  const clock=parseClockTime(time);
  if(!clock)throw Error("Enter a valid "+label+" time between 00:00 and 23:59.");
  return date+"T"+clock;
}

function endAfter(start:string,duration:number,timezone:string,original?:string){
  const instant=new Date(Date.parse(localToUTC(start,timezone,original))+duration);
  return {value:fields(wallDateTime(instant,timezone)),instant:instant.toISOString()};
}

function initialEnd(draft:BlockDraft,start:string,timezone:string){
  if(draft.block)return {value:fields(wallDateTime(draft.block.end_at,timezone)),instant:draft.block.end_at};
  if(draft.end)return {value:fields(draft.end)};
  try{return endAfter(start,(draft.task?.estimated_minutes??60)*60000,timezone);}
  catch{return {value:{date:draft.date,time:""}};}
}

function durationLabel(milliseconds:number){
  const totalSeconds=Math.round(milliseconds/1000);
  const hours=Math.floor(totalSeconds/3600),minutes=Math.floor(totalSeconds/60)%60,seconds=totalSeconds%60;
  return [hours&&hours+"h",minutes&&minutes+"m",seconds&&seconds+"s"].filter(Boolean).join(" ");
}

export default function CalendarBlockEditor({draft,tasks,projects,blocks,timezone,onSave,onDelete,onClose}:{
  draft:BlockDraft;tasks:Task[];projects:Project[];blocks:TimeBlock[];timezone:string;
  onSave:(data:BlockInput,id?:string)=>Promise<void>;onDelete:(block:TimeBlock)=>Promise<void>;onClose:()=>void;
}){
  const block=draft.block,task=draft.task;
  const [initialStart]=useState(()=>block?wallDateTime(block.start_at,timezone):
    draft.time?draft.date+"T"+draft.time:defaultStart(draft.date,timezone));
  const [start,setStart]=useState(()=>fields(initialStart));
  const [end,setEnd]=useState<{value:DateTimeFields;instant?:string}>(()=>initialEnd(draft,initialStart,timezone));
  const [title,setTitle]=useState(block?.title??task?.title??"");
  const [notes,setNotes]=useState(block?.notes??"");
  const [taskId,setTaskId]=useState(block?.task_id??task?.id??"");
  const [color,setColor]=useState(blockColor(block?.color));
  const [busy,setBusy]=useState(false),[deleting,setDeleting]=useState(false),[error,setError]=useState("");
  const [remoteConflicts,setRemoteConflicts]=useState<{path:string;blocks:TimeBlock[]}|null>(null);
  const lastDuration=useRef((task?.estimated_minutes??60)*60000);
  const today=localDate(new Date(),timezone);

  const {timing,validationError}=useMemo(()=>{
    try{
      return {timing:blockTiming(localValue(start,"start"),localValue(end.value,"end"),timezone,
        {start_at:block?.start_at,end_at:end.instant}),validationError:""};
    }catch(error){
      return {timing:null,validationError:error instanceof Error?error.message:"Choose a valid start and end time."};
    }
  },[start,end,timezone,block?.start_at]);
  const duration=timing?Date.parse(timing.end_at)-Date.parse(timing.start_at):0;
  const path=timing?conflictQuery(timing.start_at,timing.end_at,block?.id):"";
  const conflicts=remoteConflicts?.path===path?remoteConflicts.blocks:
    timing?intersectingBlocks(blocks,timing.start_at,timing.end_at,block?.id):[];

  useEffect(()=>{
    if(!path)return;
    let active=true;
    const check=window.setTimeout(()=>{
      void api<TimeBlock[]>(path).then(matches=>{
        if(active&&Array.isArray(matches))setRemoteConflicts({path,blocks:matches});
      }).catch(()=>{/* The visible range provides overlap feedback while the endpoint is unavailable. */});
    },250);
    return ()=>{active=false;window.clearTimeout(check);};
  },[path]);

  function changeStart(value:DateTimeFields){
    const original=parseClockTime(start.time);
    const next=parseClockTime(value.time);
    if(duration)lastDuration.current=duration;
    setStart(value);
    if(next===original&&value.date===start.date)return;
    try{setEnd(endAfter(localValue(value,"start"),lastDuration.current,timezone,block?.start_at));}
    catch{/* Retain the end while a start date or time is incomplete. */}
  }

  function chooseTask(id:string){
    setTaskId(id);
    const linked=tasks.find(item=>item.id===id);
    if(!linked||title.trim())return;
    setTitle(linked.title);
    if(linked.estimated_minutes){
      try{setEnd(endAfter(localValue(start,"start"),linked.estimated_minutes*60000,timezone,block?.start_at));}
      catch{/* The dates can still be entered independently of the task. */}
    }
  }

  async function submit(event:FormEvent){
    event.preventDefault();
    if(!timing||!title.trim()||busy)return;
    setBusy(true);
    setError("");
    try{await onSave({title,notes,task_id:taskId||null,color,...timing},block?.id);onClose();}
    catch(error){setError(error instanceof Error?error.message:"Unable to save the time block.");}
    finally{setBusy(false);}
  }

  async function remove(){
    if(!block||busy)return;
    setBusy(true);
    setError("");
    try{await onDelete(block);onClose();}
    catch(error){setError(error instanceof Error?error.message:"Unable to delete the time block.");}
    finally{setBusy(false);}
  }

  const linkedTask=tasks.find(item=>item.id===taskId);
  const projectColor=blockColor(projects.find(project=>project.id===linkedTask?.project_id)?.color);
  const savedColor=blockColor(block?.color);
  const colorOptions=[{name:"Automatic",color:null},...palette];
  if(savedColor&&!palette.some(option=>option.color===savedColor))colorOptions.push({name:"Saved color",color:savedColor});

  return <EditorPage title={block?"Edit time block":"New time block"} onClose={onClose} busy={busy}>
    <form className="editor-form block-editor" onSubmit={submit}>
      <div className="block-editor-details">
        <label>Title<input autoFocus required maxLength={200} value={title} onChange={event=>setTitle(event.target.value)}
          placeholder="e.g. Deep work" disabled={busy}/></label>
        <label>Linked task<select value={taskId} onChange={event=>chooseTask(event.target.value)} disabled={busy}>
          <option value="">No task</option>
          {tasks.filter(item=>!item.parent_task_id&&(!item.archived_at||item.id===taskId)).map(item=>
            <option key={item.id} value={item.id}>{item.title}{item.archived_at?" (archived)":item.status==="completed"?" (completed)":""}</option>)}
        </select></label>
      </div>
      <section className="block-schedule" aria-labelledby="block-schedule-label">
        <h2 id="block-schedule-label">Schedule</h2>
        <div className="block-editor-dates">
          <CalendarDateTime label="Start" value={start} today={today} onChange={changeStart} disabled={busy}/>
          <CalendarDateTime label="End" value={end.value} today={today} disabled={busy}
            onChange={value=>setEnd(previous=>({...previous,value}))}/>
        </div>
        <div className="block-schedule-summary">
          {duration>0&&<span><Clock size={15} aria-hidden="true"/>{durationLabel(duration)}</span>}
          <span>{timezone.replaceAll("_"," ")}</span>
        </div>
        {validationError&&<p className="block-validation" aria-live="polite">{validationError}</p>}
        {conflicts.length>0&&<div className="overlap-warning" role="status">
          <AlertCircle size={18} aria-hidden="true"/>
          <div>
            <strong>{conflicts.length===1?"Overlaps another time block":`Overlaps ${conflicts.length} time blocks`}</strong>
            <ul>{conflicts.slice(0,3).map(item=><li key={item.id}>{item.title} <span>{shortTime(item.start_at,timezone)}–{shortTime(item.end_at,timezone)}</span></li>)}</ul>
            <p>You can still save this block.</p>
          </div>
        </div>}
      </section>
      <fieldset className="block-colors" disabled={busy}>
        <legend>Color</legend>
        <div>
          {colorOptions.map(option=><label key={option.name} style={{"--swatch":option.color??projectColor??"var(--block-neutral)"} as CSSProperties}>
            <input type="radio" name="block-color" checked={color===option.color} onChange={()=>setColor(option.color)}/>
            <span><i aria-hidden="true"/>{option.name}</span>
          </label>)}
        </div>
      </fieldset>
      <label>Notes<textarea rows={3} maxLength={5000} value={notes} onChange={event=>setNotes(event.target.value)}
        placeholder="Optional" disabled={busy}/></label>
      {error&&<p className="error" role="alert">{error}</p>}
      {deleting?<div className="delete-confirm">
        <p>Delete this time block? The linked task is kept.</p>
        <button type="button" className="secondary" onClick={()=>setDeleting(false)} disabled={busy}>Keep block</button>
        <button type="button" className="danger-button" onClick={remove} disabled={busy}>Delete block</button>
      </div>:<div className="editor-actions">
        {block&&<button type="button" className="secondary danger-text editor-delete" onClick={()=>setDeleting(true)} disabled={busy}><Trash2 size={15}/>Delete</button>}
        <button type="button" className="secondary" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" className="primary" disabled={busy||!title.trim()||!timing}>{busy?"Saving…":block?"Save changes":"Create block"}</button>
      </div>}
    </form>
  </EditorPage>;
}

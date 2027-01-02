"use client";

import {useEffect,useLayoutEffect,useMemo,useRef,useState,type CSSProperties,type KeyboardEvent,type PointerEvent as ReactPointerEvent} from "react";
import {CalendarDays,ChevronLeft,ChevronRight,Clock,Link2,Plus,Repeat2} from "lucide-react";
import Link from "./workspace-link";
import CalendarBlockEditor,{type BlockDraft} from "./calendar-block-editor";
import {MissingEditor,useEditorRoute} from "./editor-page";
import type {WorkspaceCache} from "@/lib/workspace";
import {api} from "@/lib/api";
import {googleAuthorizationURL,googleImportResult} from "@/lib/google-calendar";
import {
  blockColor,calendarTime,calendarViewKey,clockTime,conflictQuery,initialCalendarView,intersectingBlocks,
  isCalendarDate,minuteAtPointer,minutesPerDay,resizeAtMinute,resizeTiming,selectionMinutes,
  type BlockEdge,type BlockTiming,type CalendarView,
} from "@/lib/calendar";
import {layoutDay,rangeDates,rangeQuery,shortTime,wallDateTime,weekStart,type BlockInput,type LayoutBlock,type TimeBlock} from "@/lib/planning";
import {localDate,prettyDate,shiftDate,type Project,type Task} from "@/lib/tasks";

const hourHeight=56;
const weekDay=new Intl.DateTimeFormat("en",{weekday:"short",timeZone:"UTC"});
const fullDate=new Intl.DateTimeFormat("en",{weekday:"long",month:"long",day:"numeric",year:"numeric",timeZone:"UTC"});

type GestureBase={pointer:number;date:string;y:number};
type Gesture=(GestureBase&{kind:"create";anchor:number})|
  (GestureBase&{kind:"resize";edge:BlockEdge;item:LayoutBlock;offset:number});
type Preview={date:string;start:number;end:number;blockId?:string};
type Feedback={message:string;tone:"error"|"warning"|"status"};

function problem(error:unknown){return error instanceof Error?error.message:"Unable to complete your request.";}

function readView(route:string|null){
  try{return initialCalendarView(localStorage.getItem(calendarViewKey),route);}
  catch{return initialCalendarView(null,route);}
}

function pointerMinute(event:{clientY:number},day:HTMLElement){
  const {top,height}=day.getBoundingClientRect();
  return minuteAtPointer(event.clientY-top,height);
}

function stretch(gesture:Gesture,minute:number):Preview {
  if(gesture.kind==="create")return {date:gesture.date,...selectionMinutes(gesture.anchor,minute)};
  const {item,edge,offset,date}=gesture;
  const selected=Math.round(minute-offset);
  return {date,blockId:item.block.id,
    start:edge==="start"?Math.max(0,Math.min(item.end-1,selected)):item.start,
    end:edge==="end"?Math.max(item.start+1,Math.min(minutesPerDay,selected)):item.end};
}

function position(start:number,end:number):CSSProperties {
  const height=Math.max(16,(end-start)/60*hourHeight-2);
  const top=Math.min(minutesPerDay/60*hourHeight-height,start/60*hourHeight+1);
  return {top,height};
}

export default function CalendarWorkspace({timezone,cache}:{timezone:string;cache:WorkspaceCache}){
  const {page,id,query,open,close}=useEditorRoute();
  const routeDate=query.get("date")??"";
  const routeView=useRef(query.get("mode"));
  const [date,setDate]=useState(()=>isCalendarDate(routeDate)?routeDate:localDate(new Date(),timezone));
  const [mode,setMode]=useState<CalendarView>(()=>initialCalendarView(null,routeView.current));
  const [viewReady,setViewReady]=useState(false);
  const [tasks,setTasks]=useState<Task[]>([]),[projects,setProjects]=useState<Project[]>([]),[blocks,setBlocks]=useState<TimeBlock[]>([]);
  const [error,setError]=useState(""),[loaded,setLoaded]=useState(""),[retryCount,setRetryCount]=useState(0);
  const [feedback,setFeedback]=useState<Feedback|null>(null),[resizing,setResizing]=useState<string|null>(null);
  const [googleConfigured,setGoogleConfigured]=useState<boolean|null>(null);
  const [googleStatusError,setGoogleStatusError]=useState(false),[importing,setImporting]=useState(false);
  const [preview,setPreview]=useState<Preview|null>(null);
  const [now,setNow]=useState(()=>new Date());
  const scrollRef=useRef<HTMLDivElement>(null),scrollPosition=useRef<{key:string;top:number}|null>(null);
  const gesture=useRef<Gesture|null>(null),ignoreSlotClick=useRef(false),pendingResize=useRef(false);
  const feedbackVersion=useRef(0);

  const today=localDate(now,timezone),start=mode==="week"?weekStart(date):date,days=mode==="week"?7:1;
  const dates=useMemo(()=>Array.from({length:days},(_,index)=>shiftDate(start,index)),[start,days]);
  const requestKey=useMemo(()=>rangeQuery(start,days,timezone),[start,days,timezone]);
  const loadKey=timezone+":"+requestKey+":"+retryCount;
  const loading=!viewReady||loaded!==loadKey;
  const displayDays=useMemo(()=>dates.map(date=>({
    date,
    bounds:rangeDates(date,1,timezone),
    items:layoutDay(blocks,date,timezone),
  })),[dates,blocks,timezone]);
  const taskById=useMemo(()=>new Map(tasks.map(task=>[task.id,task])),[tasks]);
  const projectById=useMemo(()=>new Map(projects.map(project=>[project.id,project])),[projects]);

  useEffect(()=>{
    let active=true;
    void api<{configured:boolean}>("/google-calendar/status").then(status=>{
      if(active)setGoogleConfigured(status.configured===true);
    }).catch(()=>{if(active)setGoogleStatusError(true);});
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    const result=googleImportResult(new URLSearchParams(window.location.search));
    if(!result)return;
    setFeedback({message:result.message,tone:result.success?"status":"error"});
    setRetryCount(count=>count+1);
    try{
      const saved=sessionStorage.getItem("momentum.google-import-date");
      if(saved&&isCalendarDate(saved))setDate(saved);
      sessionStorage.removeItem("momentum.google-import-date");
    }catch{/* Optional return navigation. */}
    const search=result.query.toString();
    window.history.replaceState(window.history.state,"",window.location.pathname+(search?"?"+search:"")+window.location.hash);
  },[]);
  useEffect(()=>{
    setMode(readView(routeView.current));
    setViewReady(true);
  },[]);
  useEffect(()=>{
    if(!viewReady)return;
    let active=true;
    setError("");
    async function load(){
      try{
        const [data,rangeBlocks]=await Promise.all([
          cache.calendarData(timezone),
          days===1 && start===today ? null : api<TimeBlock[]>("/time-blocks?"+requestKey),
        ]);
        if(active){
          setBlocks(rangeBlocks??data.blocks);
          setTasks(data.tasks);
          setProjects(data.projects);
        }
      }catch(error){
        if(active){setError(problem(error));setBlocks([]);}
      }finally{if(active)setLoaded(loadKey);}
    }
    void load();
    return ()=>{active=false;};
  },[viewReady,requestKey,loadKey,timezone,cache,days,start,today]);
  useEffect(()=>{
    const timer=setInterval(()=>setNow(new Date()),60000);
    return ()=>clearInterval(timer);
  },[]);
  useLayoutEffect(()=>{
    if(loading||page||!scrollRef.current)return;
    const previous=scrollPosition.current;
    scrollRef.current.scrollTop=previous?.key===requestKey?previous.top:8*hourHeight;
  },[loading,requestKey,page]);

  async function importGoogle(){
    if(!googleConfigured||importing||!viewReady)return;
    setImporting(true);
    try{
      const response=await api<{authorization_url:string}>("/google-calendar/start","POST",rangeDates(start,days,timezone));
      const authorizationURL=googleAuthorizationURL(response.authorization_url);
      try{sessionStorage.setItem("momentum.google-import-date",date);}catch{/* Optional return navigation. */}
      window.location.assign(authorizationURL);
    }catch(error){setFeedback({message:problem(error),tone:"error"});setImporting(false);}
  }

  function selectMode(next:CalendarView){
    setMode(next);
    feedbackVersion.current++;
    setFeedback(null);
    try{localStorage.setItem(calendarViewKey,next);}catch{/* Calendar controls still work when browser storage is disabled. */}
  }

  function selectDate(next:string){
    setDate(next);
    feedbackVersion.current++;
    setFeedback(null);
  }

  function openDraft(draft:BlockDraft){
    open(draft.block?"edit-block":"new-block",{
      id:draft.block?.id,date:draft.date,time:draft.time,end:draft.end,task:draft.task?.id,mode,
    });
  }

  async function save(data:BlockInput,id?:string){
    const result=await api<TimeBlock>(id?"/time-blocks/"+id:"/time-blocks",id?"PUT":"POST",data);
    setBlocks(current=>[...current.filter(block=>block.id!==result.id),result]);
    return result;
  }

  async function saveFromEditor(data:BlockInput,id?:string){
    const result=await save(data,id);
    const next=localDate(new Date(result.start_at),timezone);
    const range=rangeDates(start,days,timezone);
    if(!intersectingBlocks([result],range.start_at,range.end_at).length)selectDate(next);
  }

  async function remove(block:TimeBlock){
    await api("/time-blocks/"+block.id,"DELETE");
    setBlocks(current=>current.filter(item=>item.id!==block.id));
  }

  async function resize(block:TimeBlock,timing:BlockTiming){
    if(pendingResize.current||
      (Date.parse(block.start_at)===Date.parse(timing.start_at)&&Date.parse(block.end_at)===Date.parse(timing.end_at)))return;
    pendingResize.current=true;
    const version=++feedbackVersion.current;
    setResizing(block.id);
    setFeedback(null);
    try{
      const result=await save({title:block.title,notes:block.notes,task_id:block.task_id,color:block.color??null,...timing},block.id);
      function report(conflicts:TimeBlock[]){
        if(version!==feedbackVersion.current)return;
        setFeedback(conflicts.length?{message:"Block resized. It overlaps "+(conflicts.length===1?"another time block.":`${conflicts.length} time blocks.`),tone:"warning"}:
          {message:"Block resized.",tone:"status"});
      }
      report(intersectingBlocks(blocks,result.start_at,result.end_at,result.id));
      void api<TimeBlock[]>(conflictQuery(result.start_at,result.end_at,result.id)).then(matches=>{
        if(Array.isArray(matches))report(matches);
      }).catch(()=>{/* Keep the overlap check from the loaded range. */});
    }catch(error){if(version===feedbackVersion.current)setFeedback({message:problem(error),tone:"error"});}
    finally{pendingResize.current=false;setResizing(null);}
  }

  function keyResize(event:KeyboardEvent<HTMLButtonElement>,block:TimeBlock,edge:BlockEdge){
    if(event.key!=="ArrowUp"&&event.key!=="ArrowDown")return;
    event.preventDefault();
    const delta=(event.key==="ArrowUp"?-1:1)*(event.shiftKey?15:1)*60000;
    const endpoint=edge==="start"?block.start_at:block.end_at;
    try{void resize(block,resizeTiming(block,edge,new Date(Date.parse(endpoint)+delta).toISOString()));}
    catch(error){setFeedback({message:problem(error),tone:"error"});}
  }

  function beginCreate(event:ReactPointerEvent<HTMLButtonElement>,date:string){
    ignoreSlotClick.current=false;
    if(event.button!==0||!event.isPrimary||event.pointerType==="touch")return;
    const day=event.currentTarget.parentElement;
    if(!day)return;
    const anchor=Math.min(minutesPerDay-1,pointerMinute(event,day));
    gesture.current={kind:"create",pointer:event.pointerId,date,anchor,y:event.clientY};
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function beginResize(event:ReactPointerEvent<HTMLButtonElement>,date:string,item:LayoutBlock,edge:BlockEdge){
    if(event.button!==0||!event.isPrimary||pendingResize.current)return;
    const day=event.currentTarget.closest<HTMLElement>(".calendar-day");
    if(!day)return;
    const minute=edge==="start"?item.start:item.end;
    gesture.current={kind:"resize",pointer:event.pointerId,date,item,edge,y:event.clientY,offset:pointerMinute(event,day)-minute};
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function movePointer(event:ReactPointerEvent<HTMLDivElement>){
    const active=gesture.current;
    if(!active||active.pointer!==event.pointerId)return;
    if(!preview&&Math.abs(event.clientY-active.y)<3)return;
    const next=stretch(active,pointerMinute(event,event.currentTarget));
    setPreview(next);
  }

  function cancelPointer(event:ReactPointerEvent<HTMLDivElement>){
    if(gesture.current?.pointer!==event.pointerId)return;
    gesture.current=null;
    setPreview(null);
  }

  function finishPointer(event:ReactPointerEvent<HTMLDivElement>){
    const active=gesture.current;
    if(!active||active.pointer!==event.pointerId)return;
    cancelPointer(event);
    if(!preview&&Math.abs(event.clientY-active.y)<3)return;
    const next=stretch(active,pointerMinute(event,event.currentTarget));
    if(active.kind==="create"){
      ignoreSlotClick.current=true;
      openDraft({date:active.date,time:clockTime(next.start),end:calendarTime(active.date,next.end)});
    }else{
      try{
        const timing=resizeAtMinute(active.item.block,active.edge,active.date,active.edge==="start"?next.start:next.end,timezone);
        void resize(active.item.block,timing);
      }catch(error){setFeedback({message:problem(error),tone:"error"});}
    }
  }

  const block=blocks.find(item=>item.id===id),task=taskById.get(query.get("task")??"");
  const time=query.get("time")||undefined,end=query.get("end")||undefined;
  const validTime=(value:string)=>/^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  const draft:BlockDraft|null=page==="edit-block"&&block?{block,date:routeDate}:
    page==="new-block"&&isCalendarDate(routeDate)&&(!time||validTime(time))&&
      (!end||(end.length===16&&end[10]==="T"&&isCalendarDate(end.slice(0,10))&&validTime(end.slice(11))))?
      {date:routeDate,time,end,task}:null;

  if(page&&(loading||!draft))return <MissingEditor loading={loading} error={error} onClose={close}/>;
  if(draft)return <CalendarBlockEditor key={query.toString()} draft={draft} tasks={tasks} projects={projects}
    blocks={blocks} timezone={timezone} onSave={saveFromEditor} onDelete={remove} onClose={close}/>;

  const rangeLabel=mode==="day"?fullDate.format(new Date(date+"T12:00:00Z")):`${prettyDate(dates[0])} – ${prettyDate(dates[6])}`;
  const nowWall=wallDateTime(now,timezone);
  const nowMinute=+nowWall.slice(11,13)*60 + +nowWall.slice(14,16);

  return <>
    <div className="page-heading task-page-heading">
      <div><h1>Calendar<span className="brand-dot">.</span></h1></div>
      <div className="heading-actions"><button className="primary" onClick={()=>openDraft({date})}><Plus size={17}/>Add block</button></div>
    </div>
    {error&&<div className="error board-error" role="alert">{error}<button className="text-btn" onClick={()=>setRetryCount(count=>count+1)}>Retry</button></div>}
    <div className="calendar-controls">
      <div className="calendar-navigation">
        <button className="icon-btn" aria-label="Previous period" onClick={()=>selectDate(shiftDate(date,-days))}><ChevronLeft size={21}/></button>
        <button className="secondary" onClick={()=>selectDate(today)}>Today</button>
        <button className="icon-btn" aria-label="Next period" onClick={()=>selectDate(shiftDate(date,days))}><ChevronRight size={21}/></button>
        <strong className="calendar-range">{rangeLabel}</strong>
      </div>
      <div className="calendar-view">
        <div className="segmented" aria-label="Calendar view" role="group">
          <button aria-pressed={mode==="day"} onClick={()=>selectMode("day")}>Day</button>
          <button aria-pressed={mode==="week"} onClick={()=>selectMode("week")}>Week</button>
        </div>
        <Link className="calendar-zone" href="/settings" title="Change time zone">{timezone.replaceAll("_"," ")}</Link>
      </div>
    </div>
    <div className="calendar-import">
      <div><strong>Google Calendar</strong><p id="google-import-hint">{googleStatusError?"Calendar connection status is unavailable. Reload to retry.":googleConfigured===null?"Checking calendar connection…":googleConfigured?
        `Copy timed events from your primary calendar for ${rangeLabel}. Read-only Google access; one-time import.`:
        "Import is unavailable. Ask your administrator to configure GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the server."}</p></div>
      <button className="secondary" disabled={!googleConfigured||importing||!viewReady} aria-describedby="google-import-hint" onClick={()=>void importGoogle()}>
        <CalendarDays size={16}/>{importing?"Connecting…":"Import displayed range"}
      </button>
    </div>
    {feedback&&<div className="calendar-feedback" data-tone={feedback.tone} role={feedback.tone==="error"?"alert":"status"}>{feedback.message}</div>}
    <section className="panel calendar-panel" aria-label={mode==="week"?"Week schedule":"Day schedule"}>
      {loading?<div className="task-empty"><p className="muted">Loading calendar…</p></div>:
        <div className="calendar-scroll" ref={scrollRef} onScroll={event=>{scrollPosition.current={key:requestKey,top:event.currentTarget.scrollTop};}}>
          <div className={"calendar-grid "+(mode==="day"?"one-day":"")} style={{
            gridTemplateColumns:`58px repeat(${days},minmax(${mode==="day"?220:115}px,1fr))`,
            "--calendar-hour-height":hourHeight+"px","--calendar-day-height":hourHeight*24+"px",
          } as CSSProperties}>
            <div className="calendar-corner"><Clock size={17}/></div>
            {dates.map(date=>{
              const dayTasks=tasks.filter(task=>!task.archived_at&&!task.parent_task_id&&task.status!=="completed"&&
                (task.due_date===date||task.planned_date===date));
              return <div key={date} className={"calendar-day-header "+(date===today?"current-day":"")}>
                <button className="day-label" onClick={()=>{selectDate(date);selectMode("day");}}
                  aria-label={"Show "+fullDate.format(new Date(date+"T12:00:00Z"))}>
                  <span>{weekDay.format(new Date(date+"T12:00:00Z"))}</span><strong>{+date.slice(-2)}</strong>
                </button>
                <div className="calendar-all-day">
                  {dayTasks.map(task=><button key={task.id} className="all-day-task" title={`Schedule ${task.title}`}
                    onClick={()=>openDraft({task,date})} style={{borderLeftColor:projectById.get(task.project_id??"")?.color??"var(--accent)"}}>
                    <span>{task.title}</span>{task.due_date===date&&<small>Due</small>}{task.recurrence_id&&<Repeat2 size={11}/>}
                  </button>)}
                </div>
              </div>;
            })}
            <div className="calendar-hours" aria-hidden="true">
              {Array.from({length:24},(_,hour)=><div key={hour} className="hour-label">{clockTime(hour*60)}</div>)}
            </div>
            {displayDays.map(({date,bounds,items})=><div className="calendar-day" key={date}
              data-dragging={preview?.date===date} onPointerMove={movePointer} onPointerUp={finishPointer}
              onPointerCancel={cancelPointer} onLostPointerCapture={cancelPointer}>
              {Array.from({length:24},(_,hour)=><button key={hour} className="calendar-slot"
                aria-label={`Add block on ${date} at ${clockTime(hour*60)}`}
                onPointerDown={event=>beginCreate(event,date)} onClick={event=>{
                  if(event.detail>0&&ignoreSlotClick.current){ignoreSlotClick.current=false;return;}
                  const day=event.currentTarget.parentElement;
                  const minute=event.detail===0||!day?hour*60:Math.min(minutesPerDay-1,pointerMinute(event,day));
                  openDraft({date,time:clockTime(minute)});
                }}/>)}
              {items.map(item=>{
                const {block,start,end,lane,lanes}=item,task=taskById.get(block.task_id??"");
                const color=blockColor(block.color)??blockColor(projectById.get(task?.project_id??"")?.color)??"var(--block-neutral)";
                const span=preview?.date===date&&preview.blockId===block.id?preview:item;
                const label=shortTime(block.start_at,timezone)+"–"+shortTime(block.end_at,timezone);
                const compact=span.end-span.start<32;
                return <div key={block.id} className="calendar-block-shell" data-compact={compact} data-resizing={resizing===block.id}
                  style={{...position(span.start,span.end),left:`calc(${lane/lanes*100}% + 3px)`,width:`calc(${100/lanes}% - 6px)`,
                    "--calendar-block-color":color} as CSSProperties}>
                  <button className="calendar-block" onClick={()=>openDraft({block,date})} title={`${block.title} · ${label}`}
                    aria-label={`${block.title}, ${label}`}>
                    <span className="block-title">{block.title}</span>
                    {!compact&&<small>{label}</small>}
                    {task&&span.end-span.start>=62&&<small className="block-task"><Link2 size={11}/>{task.title}</small>}
                  </button>
                  {(["start","end"] as const).map(edge=>{
                    const visible=edge==="start"?Date.parse(block.start_at)>=Date.parse(bounds.start_at):Date.parse(block.end_at)<=Date.parse(bounds.end_at);
                    return visible&&<button type="button" key={edge} className="calendar-resize" data-edge={edge}
                      aria-label={`Resize ${block.title} ${edge}`} aria-disabled={resizing!==null}
                      title={edge==="start"?"Drag to change the start":"Drag to change the end"}
                      onPointerDown={event=>beginResize(event,date,item,edge)} onKeyDown={event=>keyResize(event,block,edge)}/>;
                  })}
                </div>;
              })}
              {preview?.date===date&&!preview.blockId&&<div aria-hidden="true" className="calendar-selection" style={position(preview.start,preview.end)}>
                {preview.end-preview.start>=18&&<span>{clockTime(preview.start)}–{clockTime(preview.end)}</span>}
              </div>}
              {date===today&&<div className="now-line" style={{top:nowMinute/60*hourHeight}}><i/></div>}
            </div>)}
          </div>
        </div>}
    </section>
    <div className="calendar-foot">
      <span><CalendarDays size={15}/>Drag on the calendar to choose a range. Drag a block’s edge to resize.</span>
      <span><Link2 size={15}/>Select a planned task to schedule it.</span>
    </div>
  </>;
}

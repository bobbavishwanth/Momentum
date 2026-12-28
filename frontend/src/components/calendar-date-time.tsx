"use client";

import {useEffect,useId,useLayoutEffect,useRef,useState,type KeyboardEvent} from "react";
import {CalendarDays,ChevronLeft,ChevronRight,Clock} from "lucide-react";
import {clockTime,isCalendarDate,parseClockTime} from "@/lib/calendar";
import {weekStart} from "@/lib/planning";
import {shiftDate} from "@/lib/tasks";

export type DateTimeFields={date:string;time:string};

const dateFormat=new Intl.DateTimeFormat("en",{weekday:"long",month:"long",day:"numeric",year:"numeric",timeZone:"UTC"});
const monthFormat=new Intl.DateTimeFormat("en",{month:"long",year:"numeric",timeZone:"UTC"});
const weekLabels=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const timeChoices=Array.from({length:48},(_,index)=>clockTime(index*30));

function changeMonth(date:string,amount:number){
  const first=new Date(date.slice(0,7)+"-01T12:00:00Z");
  first.setUTCMonth(first.getUTCMonth()+amount);
  const month=first.toISOString().slice(0,10);
  if(!isCalendarDate(month))return date;
  const last=new Date(first);
  last.setUTCMonth(last.getUTCMonth()+1,0);
  return month.slice(0,8)+String(Math.min(+date.slice(-2),last.getUTCDate())).padStart(2,"0");
}

export default function CalendarDateTime({label,value,today,onChange,disabled=false}:{
  label:string;value:DateTimeFields;today:string;onChange:(value:DateTimeFields)=>void;disabled?:boolean;
}){
  const id=useId();
  const [picker,setPicker]=useState<"date"|"time"|null>(null);
  const [activeDate,setActiveDate]=useState(today);
  const [activeTime,setActiveTime]=useState("09:00");
  const focusChoice=useRef(false);
  const root=useRef<HTMLFieldSetElement>(null);
  const dateToggle=useRef<HTMLButtonElement>(null),timeToggle=useRef<HTMLButtonElement>(null);
  const selectedTime=parseClockTime(value.time);
  const times=selectedTime&&!timeChoices.includes(selectedTime)?[...timeChoices,selectedTime].sort():timeChoices;
  const month=activeDate.slice(0,7);
  const first=weekStart(month+"-01");
  const dates=Array.from({length:42},(_,index)=>shiftDate(first,index));

  useLayoutEffect(()=>{
    if(!picker||!focusChoice.current)return;
    focusChoice.current=false;
    root.current?.querySelector<HTMLButtonElement>('[data-picker-active="true"]')?.focus();
  },[picker,activeDate,activeTime]);

  useEffect(()=>{
    if(!picker)return;
    function outside(event:PointerEvent){
      if(!root.current?.contains(event.target as Node))setPicker(null);
    }
    document.addEventListener("pointerdown",outside);
    return ()=>document.removeEventListener("pointerdown",outside);
  },[picker]);

  function toggle(next:"date"|"time"){
    if(picker===next){setPicker(null);return;}
    focusChoice.current=true;
    if(next==="date")setActiveDate(isCalendarDate(value.date)?value.date:today);
    else setActiveTime(selectedTime||"09:00");
    setPicker(next);
  }

  function dismiss(){
    const trigger=picker==="date"?dateToggle:timeToggle;
    setPicker(null);
    trigger.current?.focus();
  }

  function selectDate(date:string){
    onChange({...value,date});
    dismiss();
  }

  function selectTime(time:string){
    onChange({...value,time});
    dismiss();
  }

  function onDateKey(event:KeyboardEvent<HTMLButtonElement>,date:string){
    const offsets:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
    const weekday=new Date(date+"T12:00:00Z").getUTCDay();
    const offset=offsets[event.key]??(event.key==="Home"?-((weekday+6)%7):event.key==="End"?6-(weekday+6)%7:undefined);
    const next=offset!==undefined?shiftDate(date,offset):
      event.key==="PageUp"?changeMonth(date,event.shiftKey?-12:-1):
      event.key==="PageDown"?changeMonth(date,event.shiftKey?12:1):null;
    if(!next)return;
    event.preventDefault();
    if(isCalendarDate(next)&&next!==activeDate){
      focusChoice.current=true;
      setActiveDate(next);
    }
  }

  function onTimeKey(event:KeyboardEvent<HTMLButtonElement>,index:number){
    let next:number;
    switch(event.key){
      case "ArrowUp":next=Math.max(0,index-1);break;
      case "ArrowDown":next=Math.min(times.length-1,index+1);break;
      case "Home":next=0;break;
      case "End":next=times.length-1;break;
      default:return;
    }
    event.preventDefault();
    if(next!==index){focusChoice.current=true;setActiveTime(times[next]);}
  }

  return <fieldset className="block-date-time" ref={root} disabled={disabled}
    onBlur={event=>{if(!event.currentTarget.contains(event.relatedTarget))setPicker(null);}}
    onKeyDown={event=>{if(event.key==="Escape"&&picker){event.preventDefault();dismiss();}}}>
    <legend>{label}</legend>
    <div className="block-date-time-fields">
      <div className="block-picker-field">
        <div className="block-picker-input">
          <input aria-label={label+" date"} aria-describedby={id+"-date-format"} autoComplete="off" spellCheck={false}
            placeholder="YYYY-MM-DD" maxLength={10} required value={value.date}
            onChange={event=>onChange({...value,date:event.target.value})}/>
          <button type="button" ref={dateToggle} aria-label={"Choose "+label.toLowerCase()+" date"}
            aria-expanded={picker==="date"} aria-controls={picker==="date"?id+"-date":undefined}
            onMouseDown={event=>event.preventDefault()} onClick={()=>toggle("date")}><CalendarDays size={17}/></button>
        </div>
        <span id={id+"-date-format"} className="block-format">YYYY-MM-DD</span>
        {picker==="date"&&<div className="block-picker-popover block-month-picker" id={id+"-date"} role="group" aria-label={label+" date picker"}>
          <div className="block-month-nav">
            <button type="button" aria-label="Previous month" onClick={()=>setActiveDate(changeMonth(activeDate,-1))}><ChevronLeft size={17}/></button>
            <strong aria-live="polite">{monthFormat.format(new Date(month+"-01T12:00:00Z"))}</strong>
            <button type="button" aria-label="Next month" onClick={()=>setActiveDate(changeMonth(activeDate,1))}><ChevronRight size={17}/></button>
          </div>
          <div className="block-month-grid">
            {weekLabels.map(day=><span key={day} aria-hidden="true">{day}</span>)}
            {dates.map(date=>{
              const valid=isCalendarDate(date);
              return <button key={date} type="button" disabled={!valid} data-picker-active={date===activeDate}
                data-outside={!date.startsWith(month)} aria-label={valid?dateFormat.format(new Date(date+"T12:00:00Z")):undefined}
                aria-pressed={date===value.date} aria-current={date===today?"date":undefined}
                tabIndex={date===activeDate?0:-1} onKeyDown={event=>onDateKey(event,date)}
                onClick={()=>selectDate(date)}>{date.slice(-2).replace(/^0/,"")}</button>;
            })}
          </div>
        </div>}
      </div>
      <div className="block-picker-field block-time-field">
        <div className="block-picker-input">
          <input aria-label={label+" time"} aria-describedby={id+"-time-format"} autoComplete="off" inputMode="numeric"
            placeholder="HH:MM" maxLength={5} required value={value.time}
            onBlur={()=>{if(selectedTime&&selectedTime!==value.time)onChange({...value,time:selectedTime});}}
            onChange={event=>onChange({...value,time:event.target.value})}/>
          <button type="button" ref={timeToggle} aria-label={"Choose "+label.toLowerCase()+" time"}
            aria-expanded={picker==="time"} aria-controls={picker==="time"?id+"-time":undefined}
            onMouseDown={event=>event.preventDefault()} onClick={()=>toggle("time")}><Clock size={17}/></button>
        </div>
        <span id={id+"-time-format"} className="block-format">HH:MM · 24-hour</span>
        {picker==="time"&&<div className="block-picker-popover block-time-picker" id={id+"-time"} role="group" aria-label={label+" time shortcuts"}>
          {times.map((time,index)=><button type="button" key={time} data-picker-active={time===activeTime}
            aria-pressed={time===selectedTime} tabIndex={time===activeTime?0:-1}
            onKeyDown={event=>onTimeKey(event,index)} onClick={()=>selectTime(time)}>{time}</button>)}
        </div>}
      </div>
    </div>
  </fieldset>;
}

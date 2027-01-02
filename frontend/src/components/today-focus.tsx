"use client";
import Link from "./workspace-link";
import {Timer,Play,Pause} from "lucide-react";
import {useFocus} from "./use-focus";
import {durationText,timerText} from "@/lib/execution";
export default function TodayFocus({timezone}:{timezone:string}){
 const {state,remaining,error,sync,mutate,busy}=useFocus(timezone,true);
 const seconds=state?.today_focus_seconds??0;
 return <section className="panel"><div className="panel-heading"><h2>Focus</h2><Timer size={18}/></div><div className="upcoming-preview">{error?<p role="alert" className="error">{error} <button className="text-btn" onClick={()=>void sync()}>Retry</button></p>:state?<><div className="quick-timer">
    <strong>{timerText(state.active?remaining:state.preferences.focus_seconds)}</strong>
    <button disabled={busy} aria-label={state.active?.status==="running"?"Pause timer":state.active?"Resume timer":"Start focus"} onClick={()=>state.active?void mutate("/focus/"+state.active.id+"/"+(state.active.status==="paused"?"resume":"pause")):void mutate("/focus/start","POST",{kind:"focus",task_id:null,project_id:null})}>
      {state.active?.status==="running"?<Pause size={16} fill="currentColor"/>:<Play size={16} fill="currentColor"/>}
    </button>
  </div>{seconds>0&&<span className="muted">{durationText(seconds)} focused today</span>}{state.active&&<Link href="/focus" className="preview-row"><span>{state.active.task_title||state.active.project_name||(state.active.kind==="focus"?"Focus session":"Break")} · {state.active.status}</span></Link>}</>:<p className="muted">Loading focus…</p>}<Link href="/focus" className="text-btn">{state?.active?"Open timer →":"Focus settings →"}</Link></div></section>;
}

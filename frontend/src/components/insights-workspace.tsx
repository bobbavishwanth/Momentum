"use client";
import {useEffect,useState} from "react";
import Link from "./workspace-link";
import {CalendarDays,CheckCircle2,ChevronLeft,ChevronRight,Clock,RefreshCw,Repeat2,Target,Timer,TrendingUp} from "lucide-react";
import {api} from "@/lib/api";
import {localDate,prettyDate} from "@/lib/tasks";
import {goalProgress,errorMessage} from "@/lib/execution";
import {type InsightsReport,type Period,type ReportDay,type Metrics,chartScale,preciseDuration,percent,reportBounds,reportDayLabel,reportLabel,reportQuery,shiftReport} from "@/lib/insights";

type MetricKey=keyof Metrics;
type Series={key:MetricKey;label:string;color:string};
const timeSeries:Series[]=[{key:"planned_seconds",label:"Scheduled blocks",color:"var(--insight-planned)"},{key:"focus_seconds",label:"Recorded focus",color:"var(--insight-focus)"}];
const taskSeries:Series[]=[{key:"tasks_created",label:"Created",color:"var(--insight-planned)"},{key:"tasks_completed",label:"Completed",color:"var(--insight-done)"}];

function DailyChart({days,period,series,unit,today,title}:{days:ReportDay[];period:Period;series:Series[];unit:"duration"|"count";today:string;title:string}){
 const scale=chartScale(days.flatMap(d=>series.map(s=>d[s.key])),unit),format=(n:number)=>unit==="duration"?preciseDuration(n):String(n),hasData=days.some(d=>series.some(s=>d[s.key]>0));
 return <div className="report-chart">
  <div className="report-legend">{series.map(s=><span key={s.key}><i style={{background:s.color}}/>{s.label}</span>)}</div>
  <div className="report-chart-layout" role="img" aria-label={title+". Exact daily values are in the daily records table below."}>
   <div className="report-axis" aria-hidden="true">{[4,3,2,1,0].map(t=><span key={t}>{format(scale*t/4)}</span>)}</div>
   <div className="report-plot-scroll"><div className={"report-plot "+(period==="month"?"month":"week")} style={{gridTemplateColumns:`repeat(${days.length},minmax(${period==="month"?26:31}px,1fr))`}}>
    <div className="report-grid-lines" aria-hidden="true"><i/><i/><i/><i/><i/></div>
    {!hasData&&<span className="report-no-data">No records in this period</span>}
    {days.map(d=><div key={d.date} className={"report-day "+(d.date===today?"today":"")+(d.date>today?" future":"")} title={prettyDate(d.date)+" · "+series.map(s=>s.label+": "+format(d[s.key])).join(" · ")}>
     <div className="report-bars">{series.map(s=><div key={s.key} style={{height:d[s.key]/scale*100+"%",background:s.color}}/>)}</div>
     <span className="report-day-label">{reportDayLabel(d.date,period)}</span>
    </div>)}
   </div></div>
  </div>
 </div>;
}
function ProgressBar({value,color,label}:{value:number;color:string;label:string}){
 return <div className="insight-progress" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(value)}><div style={{width:Math.max(0,Math.min(100,value))+"%",background:color}}/></div>;
}
function DailyRecords({report}:{report:InsightsReport}){
 return <details className="panel report-records"><summary><span>Daily records</span><small className="muted">Exact totals by date</small></summary>
  <div className="report-table-scroll"><table className="report-table"><thead><tr><th>Date</th><th>Scheduled time</th><th>Focus time</th><th>Created</th><th>Completed</th><th>Planned tasks</th><th>Habit check-ins</th></tr></thead><tbody>
   {report.days.map(d=><tr key={d.date} className={d.date===report.today?"current-report-date":""}><th scope="row">{prettyDate(d.date)}{d.date===report.today&&<small> Today</small>}</th><td>{preciseDuration(d.planned_seconds)}</td><td>{preciseDuration(d.focus_seconds)}</td><td>{d.tasks_created}</td><td>{d.tasks_completed}</td><td>{d.tasks_planned}</td><td>{d.habits_scheduled?d.habits_checked+" / "+d.habits_scheduled:"—"}</td></tr>)}
  </tbody><tfoot><tr><th>Total</th><td>{preciseDuration(report.summary.planned_seconds)}</td><td>{preciseDuration(report.summary.focus_seconds)}</td><td>{report.summary.tasks_created}</td><td>{report.summary.tasks_completed}</td><td>{report.summary.tasks_planned}</td><td>{report.summary.habits_scheduled?report.summary.habits_checked+" / "+report.summary.habits_scheduled:"—"}</td></tr></tfoot></table></div>
 </details>;
}
export default function InsightsWorkspace({timezone}:{timezone:string}){
 const [period,setPeriod]=useState<Period>("week"),[anchor,setAnchor]=useState(()=>localDate(new Date(),timezone)),[report,setReport]=useState<InsightsReport|null>(null),[error,setError]=useState(""),[loading,setLoading]=useState(true),[refresh,setRefresh]=useState(0);
 const bounds=reportBounds(anchor,period),today=report?.today??localDate(new Date(),timezone),currentBounds=reportBounds(today,period);
 useEffect(()=>{
  let cancelled=false;setLoading(true);setError("");setReport(null);
  api<InsightsReport>(reportQuery(period,anchor,timezone)).then(r=>{if(!cancelled)setReport(r);}).catch(e=>{if(!cancelled)setError(errorMessage(e));}).finally(()=>{if(!cancelled)setLoading(false);});
  return()=>{cancelled=true;};
 },[period,anchor,timezone,refresh]);
 const total=report?.summary,adherence=total?percent(total.habits_checked,total.habits_scheduled):null;
 const goalCount=report?.goals.length??0,goalsReached=report?.goals.filter(g=>g.current_value>=g.target).length??0;
 return <>
  <div className="page-heading task-page-heading"><div><h1>Insights<span className="brand-dot">.</span></h1><p className="muted">Understand how you plan, focus and follow through.</p></div><div className="heading-actions"><button className="secondary" onClick={()=>setRefresh(x=>x+1)} disabled={loading}><RefreshCw size={16}/>Refresh</button></div></div>
  <div className="report-controls">
   <div className="report-period"><div className="segmented"><button aria-pressed={period==="week"} onClick={()=>setPeriod("week")}>Week</button><button aria-pressed={period==="month"} onClick={()=>setPeriod("month")}>Month</button></div><button className="icon-btn" aria-label={"Previous "+period} disabled={bounds.start<="1900-01-01"} onClick={()=>setAnchor(shiftReport(anchor,period,-1))}><ChevronLeft size={21}/></button><strong className="report-range">{reportLabel(bounds.start,bounds.end,period)}</strong><button className="icon-btn" aria-label={"Next "+period} disabled={bounds.start>=currentBounds.start} onClick={()=>setAnchor(shiftReport(anchor,period,1))}><ChevronRight size={21}/></button></div>
   <div className="report-jump"><button className="secondary" onClick={()=>setAnchor(localDate(new Date(),timezone))}>This {period}</button><Link className="calendar-zone" href="/settings" title="Change time zone">{(report?.timezone??timezone).replaceAll("_"," ")}</Link></div>
  </div>
  {error&&<div className="error board-error" role="alert">{error}<button className="text-btn" onClick={()=>setRefresh(x=>x+1)}>Retry</button></div>}
  {loading?<div className="panel task-empty"><div className="empty-icon"><TrendingUp size={25}/></div><p>Loading your report…</p></div>:report&&total?<>
   <div className="report-summary">
    <div className="stat"><div><Timer size={19}/>Recorded focus</div><strong>{preciseDuration(total.focus_seconds)}</strong><small>{total.sessions_ended} focus sessions ended</small></div>
    <div className="stat"><div><CalendarDays size={19}/>Scheduled blocks</div><strong>{preciseDuration(total.planned_seconds)}</strong><small>Includes future blocks in this period</small></div>
    <div className="stat"><div><CheckCircle2 size={19}/>Tasks completed</div><strong>{total.tasks_completed}</strong><small>{total.tasks_created} tasks created</small></div>
    <div className="stat"><div><Repeat2 size={19}/>Habit adherence</div><strong>{adherence===null?"—":adherence+"%"}</strong><small>{total.habits_checked} of {total.habits_scheduled} scheduled check-ins</small></div>
   </div>
   <div className="report-panels">
    <section className="panel report-time-panel"><div className="panel-heading"><h2>Planned vs recorded time</h2><Clock size={18}/></div><DailyChart days={report.days} period={period} series={timeSeries} unit="duration" today={report.today} title="Scheduled block duration and recorded focus time by day"/><p className="report-caption muted">Scheduled blocks are summed, including overlaps. Focus counts elapsed time in finished focus sessions, excluding breaks and pauses. These totals are not matched task by task.</p>{total.legacy_focus_seconds>0&&<p className="report-notice">{preciseDuration(total.legacy_focus_seconds)} of older focus time is attributed to the session's end date because its earlier running intervals were not recorded.</p>}</section>
    <section className="panel"><div className="panel-heading"><h2>Task activity</h2><CheckCircle2 size={18}/></div><DailyChart days={report.days} period={period} series={taskSeries} unit="count" today={report.today} title="Tasks created and completed by day"/><p className="report-caption muted">Top-level tasks only. Counts reflect retained records and their current completion state; archived tasks are included.</p></section>
   </div>
   <div className="report-breakdown">
    <section className="panel"><div className="panel-heading"><h2>Focus by project</h2><Timer size={18}/></div>{report.projects.length?<div className="report-list">{report.projects.map(p=><div className="report-list-row" key={p.key}><div><span className="report-list-name"><i style={{background:p.color}}/>{p.name}</span><strong>{preciseDuration(p.focus_seconds)}</strong></div><ProgressBar value={total.focus_seconds?p.focus_seconds/total.focus_seconds*100:0} label={p.name+" share of focus time"} color={p.color}/><small className="muted">{percent(p.focus_seconds,total.focus_seconds)}% of recorded focus</small></div>)}</div>:<div className="task-empty"><p>No recorded focus in this period.</p><Link className="text-btn" href="/focus">Start a focus session →</Link></div>}</section>
    <section className="panel"><div className="panel-heading"><h2>Habit consistency</h2><Repeat2 size={18}/></div>{report.habits.length?<div className="report-list">{report.habits.map(h=><div className="report-list-row" key={h.id}><div><span className="report-list-name">{h.title}</span><strong>{percent(h.checked,h.scheduled)===null?"—":percent(h.checked,h.scheduled)+"%"}</strong></div><ProgressBar value={h.scheduled?h.checked/h.scheduled*100:0} label={h.title+" adherence"} color="var(--insight-done)"/><small className="muted">{h.checked} of {h.scheduled} scheduled check-ins</small></div>)}</div>:<div className="task-empty"><p>No active habits to report.</p><Link className="text-btn" href="/habits">Manage habits →</Link></div>}<p className="report-caption muted">Calculated from current active habit schedules, from creation/start through today. Future dates are excluded.</p></section>
   </div>
   <section className="panel report-goals"><div className="panel-heading"><h2>Current goal progress <small className="muted">· not date filtered</small></h2><Target size={18}/></div>{goalCount?<div className="report-goals-body"><p className="muted">{goalsReached} of {goalCount} current goals reached</p><div className="report-goal-grid">{report.goals.map(g=><div key={g.id} className="report-goal"><div><strong>{g.title}</strong><span>{Math.round(goalProgress(g))}%</span></div><ProgressBar value={goalProgress(g)} color="var(--insight-focus)" label={g.title+" progress"}/><small className="muted">{g.current_value.toLocaleString()} / {g.target.toLocaleString()} {g.unit}{g.milestones_total>0&&` · ${g.milestones_completed}/${g.milestones_total} milestones`}</small></div>)}</div><Link className="text-btn" href="/goals">View goals →</Link></div>:<div className="task-empty"><p>No current goals.</p><Link className="text-btn" href="/goals">Create a goal →</Link></div>}</section>
   <DailyRecords report={report}/>
  </>:null}
 </>;
}

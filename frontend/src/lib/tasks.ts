export type TaskStatus = "todo" | "in_progress" | "completed";
export type Priority = "none" | "low" | "medium" | "high";
export type Project = {id:string;name:string;description:string;color:string;created_at:string;updated_at:string;archived_at:string|null};
export type Resource = {kind:"link"|"note";label:string;value:string};
export type Task = {resources:Resource[];id:string;project_id:string|null;parent_task_id:string|null;title:string;description:string;status:TaskStatus;priority:Priority;planned_date:string|null;due_date:string|null;estimated_minutes:number|null;created_at:string;updated_at:string;completed_at:string|null;archived_at:string|null;recurrence_id:string|null;occurrence_date:string|null};
export type TaskInput = Pick<Task,"resources"|"title"|"description"|"status"|"priority"|"project_id"|"planned_date"|"due_date"|"estimated_minutes"> & {parent_task_id?:string|null};
export type ProjectInput = Pick<Project,"name"|"description"|"color">;
export const priorities: Priority[] = ["none","low","medium","high"];
export const statuses: Record<TaskStatus,string> = {todo:"To do",in_progress:"In progress",completed:"Completed"};
export const priorityLabels: Record<Priority,string> = {none:"No priority",low:"Low",medium:"Medium",high:"High"};
export const colors = ["#315bd7","#8b5cf6","#16a34a","#d97706","#e05252","#0d9488","#64748b"];
export function browserTimezone():string { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; }
// Reuse ICU formatters across task rows and calendar range calculations.
// Keep only the last zone, so changing preferences cannot grow the cache.
let lastZone: {name:string; formatter:Intl.DateTimeFormat} | undefined;
export function zonedParts(value:Date,timezone=browserTimezone()):Record<string,string>{
  if(lastZone?.name!==timezone){
    lastZone={name:timezone,formatter:new Intl.DateTimeFormat("en-GB",{
      timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit",
      hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"
    })};
  }
  return Object.fromEntries(lastZone.formatter.formatToParts(value).filter(p=>p.type!=="literal").map(p=>[p.type,p.value]));
}
export function localDate(value = new Date(),timezone=browserTimezone()):string {
  const p=zonedParts(value,timezone);return [p.year,p.month,p.day].join("-");
}
export function shiftDate(date:string,days:number):string {
  const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);
}
export function relativeDate(days:number,timezone=browserTimezone()):string {return shiftDate(localDate(new Date(),timezone),days);}
const monthDay = new Intl.DateTimeFormat("en",{timeZone:"UTC",month:"short",day:"numeric"});
const monthDayYear = new Intl.DateTimeFormat("en",{timeZone:"UTC",month:"short",day:"numeric",year:"numeric"});
export function prettyDate(date:string|null):string {
  if(!date)return "";
  const d=new Date(date+"T12:00:00Z");
  return (d.getUTCFullYear()===new Date().getFullYear()?monthDay:monthDayYear).format(d);
}
export function completedOn(task:Task,today:string,timezone=browserTimezone()):boolean {return Boolean(task.completed_at && localDate(new Date(task.completed_at),timezone)===today);}
export function isOverdue(task:Task,today:string):boolean {return task.status!=="completed" && !!task.due_date && task.due_date<today;}
export function todayTask(task:Task,today:string,timezone=browserTimezone()):boolean {return !task.archived_at && (task.status==="completed"?completedOn(task,today,timezone):Boolean(task.planned_date&&task.planned_date<=today || task.due_date&&task.due_date<=today));}
export function nextDate(task:Task,today:string):string|null {return [task.planned_date,task.due_date].filter((x):x is string=>!!x&&x>today).sort()[0]??null;}
const pRank={high:0,medium:1,low:2,none:3};
export function sortTasks(tasks:Task[]):Task[]{return [...tasks].sort((a,b)=>Number(a.status==="completed")-Number(b.status==="completed")||pRank[a.priority]-pRank[b.priority]||(a.due_date??"9999").localeCompare(b.due_date??"9999")||b.created_at.localeCompare(a.created_at));}

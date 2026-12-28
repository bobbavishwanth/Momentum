export type FocusKind = "focus" | "break";
export type FocusSession = {
 id:string; task_id:string|null; project_id:string|null; task_title:string|null; project_name:string|null;
 kind:FocusKind; status:"running"|"paused"|"completed"|"stopped"; target_seconds:number;
 elapsed_seconds:number; started_at:string; active_started_at:string|null; ended_at:string|null;
};
export type FocusPreferences={focus_seconds:number;break_minutes:number};
export type FocusState={server_now:string;active:FocusSession|null;history:FocusSession[];preferences:FocusPreferences;today_focus_seconds:number;today_focus_sessions:number};
export type Milestone={title:string;completed:boolean};
export type GoalInput={title:string;description:string;unit:string;baseline:number;current_value:number;target:number;target_date:string|null;milestones:Milestone[];task_ids:string[]};
export type Goal=GoalInput&{id:string;archived_at:string|null;created_at:string;updated_at:string};
export type HabitInput={title:string;description:string;frequency:"daily"|"weekdays";weekdays:number[];start_date:string};
export type HabitDay={date:string;scheduled:boolean;completed:boolean};
export type Habit=HabitInput&{id:string;archived_at:string|null;streak:number;scheduled_today:boolean;checked_today:boolean;total_checkins:number;history:HabitDay[];created_at:string;updated_at:string};
export type HabitState={today:string;habits:Habit[]};
export function focusRemaining(session:FocusSession|null,elapsedSinceSync:number):number {
 if(!session)return 0;
 return Math.max(0,session.target_seconds-session.elapsed_seconds-(session.status==="running"?Math.max(0,Math.floor(elapsedSinceSync/1000)):0));
}
export function timerText(seconds:number):string {
 const n=Math.max(0,Math.floor(seconds));
 const parts=[Math.floor(n/60)%60,n%60];
 if(n>=3600)parts.unshift(Math.floor(n/3600));
 return parts.map(x=>String(x).padStart(2,"0")).join(":");
}
export function durationText(seconds:number):string {
 const h=Math.floor(seconds/3600),m=Math.floor(seconds/60)%60,s=seconds%60;
 return [h&&h+"h",m&&m+"m",s&&s+"s"].filter(Boolean).join(" ")||"0s";
}
export function goalProgress(goal:Pick<Goal,"target"|"baseline"|"current_value">):number {
 return Math.max(0,Math.min(100,(goal.current_value-goal.baseline)/(goal.target-goal.baseline)*100));
}
export function errorMessage(e:unknown):string{return e instanceof Error?e.message:"Something went wrong. Try again.";}
export function habitPath(timezone:string){return "/habits?"+new URLSearchParams({timezone});}

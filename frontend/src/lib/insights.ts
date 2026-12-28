export type Period="week"|"month";
export type Metrics={
 planned_seconds:number;focus_seconds:number;legacy_focus_seconds:number;sessions_ended:number;
 tasks_created:number;tasks_completed:number;tasks_planned:number;habits_scheduled:number;habits_checked:number;
};
export type ReportDay=Metrics&{date:string};
export type ProjectFocus={key:string;name:string;color:string;focus_seconds:number};
export type HabitReport={id:string;title:string;scheduled:number;checked:number};
export type GoalSnapshot={id:string;title:string;unit:string;baseline:number;current_value:number;target:number;target_date:string|null;milestones_total:number;milestones_completed:number};
export type InsightsReport={
 period:Period;start_date:string;end_date:string;today:string;timezone:string;generated_at:string;
 days:ReportDay[];summary:Metrics;projects:ProjectFocus[];habits:HabitReport[];goals:GoalSnapshot[];
};
export function reportQuery(period:Period,anchor:string,timezone:string):string {
 return "/insights?"+new URLSearchParams({period,anchor,timezone});
}
function utcDate(value:string){return new Date(value+"T12:00:00Z");}
function iso(d:Date){return d.toISOString().slice(0,10);}
export function reportBounds(anchor:string,period:Period):{start:string;end:string}{
 const d=utcDate(anchor);
 if(period==="week"){
  d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);
  const start=iso(d);d.setUTCDate(d.getUTCDate()+6);return {start,end:iso(d)};
 }
 d.setUTCDate(1);const start=iso(d);d.setUTCMonth(d.getUTCMonth()+1);d.setUTCDate(0);return {start,end:iso(d)};
}
export function shiftReport(anchor:string,period:Period,delta:number):string {
 const d=utcDate(reportBounds(anchor,period).start);
 if(period==="week")d.setUTCDate(d.getUTCDate()+delta*7);
 else d.setUTCMonth(d.getUTCMonth()+delta);
 const result=iso(d);
 return result<"1900-01-01"?"1900-01-01":result>"2100-12-31"?"2100-12-31":result;
}
export function reportLabel(start:string,end:string,period:Period):string{
 const date=utcDate(start);
 if(period==="month")return new Intl.DateTimeFormat("en",{month:"long",year:"numeric",timeZone:"UTC"}).format(date);
 const last=utcDate(end),sameYear=date.getUTCFullYear()===last.getUTCFullYear();
 const formatter=new Intl.DateTimeFormat("en",{month:"short",day:"numeric",timeZone:"UTC",...(sameYear?{}:{year:"numeric"})});
 return formatter.format(date)+" – "+formatter.format(last)+(sameYear?", "+last.getUTCFullYear():"");
}
export function reportDayLabel(date:string,period:Period):string{
 return new Intl.DateTimeFormat("en",period==="week"?{weekday:"short",day:"numeric",timeZone:"UTC"}:{day:"numeric",timeZone:"UTC"}).format(utcDate(date));
}
export function percent(numerator:number,denominator:number):number|null{
 return denominator>0?Math.round(100*numerator/denominator):null;
}
export function preciseDuration(seconds:number):string{
 const total=Math.max(0,Math.round(seconds)),h=Math.floor(total/3600),m=Math.floor(total%3600/60),s=total%60;
 return [h?h+"h":"",m?m+"m":"",s?s+"s":""].filter(Boolean).join(" ")||"0m";
}
export function chartScale(values:number[],unit:"duration"|"count"):number{
 const max=Math.max(0,...values),quarter=max/4;
 const options=unit==="duration"?[60,120,300,600,900,1800,3600,7200,14400,21600,43200,86400]:[1,2,5,10,20,25,50,100,200,500,1000];
 const step=options.find(x=>x>=quarter)??Math.ceil(quarter/options[options.length-1])*options[options.length-1];
 return Math.max(unit==="duration"?3600:4,step*4);
}

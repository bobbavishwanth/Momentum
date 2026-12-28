import { localDate, shiftDate, zonedParts, type Priority } from "./tasks";
export type TimeBlock={id:string;title:string;notes:string;task_id:string|null;start_at:string;end_at:string;color?:string|null;created_at:string;updated_at:string};
export type BlockInput=Pick<TimeBlock,"title"|"notes"|"task_id"|"start_at"|"end_at"|"color">;
export type Frequency="daily"|"weekly"|"weekdays";
export type RecurrenceInput={title:string;description:string;priority:Priority;project_id:string|null;estimated_minutes:number|null;frequency:Frequency;weekdays:number[];start_date:string;end_date:string|null;due_on_occurrence:boolean;active:boolean};
export type RecurrenceRule=RecurrenceInput&{id:string;created_at:string;updated_at:string};
export const dayNames=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
export function wallDateTime(value:string|Date,zone:string):string{
 const p=zonedParts(typeof value==="string"?new Date(value):value,zone);
 return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
/** Convert a local date and time in the selected IANA zone to a UTC instant.
 * When a wall time repeats, choose the earlier occurrence; reject skipped times. */
export function localToUTC(value:string,zone:string,original?:string):string{
 // Keep a persisted instant when its displayed wall time has not changed.
 // This preserves the later occurrence of a repeated hour and stored seconds.
 if(original&&wallDateTime(original,zone)===value)return new Date(original).toISOString();
 const match=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value);
 if(!match)throw new Error("Enter a valid start and end date/time.");
 const naive=Date.parse(value+":00Z");
 if(!Number.isFinite(naive))throw new Error("Enter a valid date and time.");
 const offsets=new Set<number>();
 for(const delta of [-86400000,-21600000,0,21600000,86400000]){
   const sample=new Date(naive+delta),parts=zonedParts(sample,zone);
   const represented=Date.parse(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}Z`);
   offsets.add(represented-sample.getTime());
 }
 const candidates=[...offsets].map(o=>new Date(naive-o)).filter(d=>wallDateTime(d,zone)===value).sort((a,b)=>a.getTime()-b.getTime());
 if(!candidates.length)throw new Error("This local time does not exist in the selected time zone. Choose another time.");
 return candidates[0].toISOString();
}
/** Midnight itself may be skipped by a DST transition (or a whole date
 * may be skipped by a change of international date line). Resolve the first
 * actual instant on or after the local date, not an invented wall time. */
export function startOfLocalDate(date:string,zone:string):string {
 try{return localToUTC(date+"T00:00",zone);}catch{
   const center=Date.parse(date+"T00:00:00Z");
   let low=center-48*3600000,high=center+48*3600000;
   while(high-low>1000){
     const mid=Math.floor((low+high)/2000)*1000;
     if(localDate(new Date(mid),zone)<date)low=mid;else high=mid;
   }
   return new Date(high).toISOString();
 }
}
export function rangeDates(start:string,days:number,zone:string){return {start_at:startOfLocalDate(start,zone),end_at:startOfLocalDate(shiftDate(start,days),zone)};}
export function rangeQuery(start:string,days:number,zone:string){const range=rangeDates(start,days,zone);if(range.start_at===range.end_at)range.end_at=new Date(Date.parse(range.start_at)+1000).toISOString();return new URLSearchParams(range).toString();}
export function weekStart(value:string):string{const d=new Date(value+"T12:00:00Z");return shiftDate(value,-((d.getUTCDay()+6)%7));}
export function shortTime(value:string,zone:string):string{return new Intl.DateTimeFormat("en",{timeZone:zone,hour:"numeric",minute:"2-digit",hourCycle:"h23"}).format(new Date(value));}
export function wallMinutes(value:string,zone:string):number {const p=zonedParts(new Date(value),zone);return +p.hour*60 + +p.minute;}
export type LayoutBlock={block:TimeBlock;start:number;end:number;lane:number;lanes:number};
export function layoutDay(blocks:TimeBlock[],date:string,zone:string):LayoutBlock[]{
 const {start_at,end_at}=rangeDates(date,1,zone),startMs=Date.parse(start_at),endMs=Date.parse(end_at);
 if(endMs<=startMs)return [];
 const items=blocks.filter(b=>Date.parse(b.start_at)<endMs&&Date.parse(b.end_at)>startMs).map(block=>{
   const start=Date.parse(block.start_at)<=startMs?0:wallMinutes(block.start_at,zone),rawEnd=Date.parse(block.end_at)>=endMs?1440:wallMinutes(block.end_at,zone);
   return {block,start,end:Math.min(1440,Math.max(start+1,rawEnd)),lane:0,lanes:1};
 }).sort((a,b)=>a.start-b.start||a.end-b.end);
 let cluster:LayoutBlock[]=[],ends:number[]=[],clusterEnd=-1;
 function finish(){cluster.forEach(b=>b.lanes=ends.length);cluster=[];ends=[];}
 for(const item of items){if(item.start>=clusterEnd){finish();clusterEnd=-1;}let lane=ends.findIndex(e=>e<=item.start);if(lane<0)lane=ends.length;ends[lane]=item.end;item.lane=lane;cluster.push(item);clusterEnd=Math.max(clusterEnd,item.end);}
 finish();return items;
}
export function addLocalMinutes(value:string,minutes:number,zone:string,original?:string):string {return wallDateTime(new Date(Date.parse(localToUTC(value,zone,original))+minutes*60000),zone);}
export function initialBlockEnd(start:string,minutes:number,zone:string):string {
 // Clicking a skipped calendar hour must not throw during component render.
 try{return addLocalMinutes(start,minutes,zone);}catch{return "";}
}
export function defaultStart(date:string,zone:string):string {
  if(date!==localDate(new Date(),zone)) return date+"T09:00";
  const instant=new Date(),now=wallDateTime(instant,zone),minute=Number(now.slice(14,16));
  const wall=wallDateTime(new Date(instant.getTime()+((30-minute%30)%30)*60000),zone);return wall.slice(0,10)===date?wall:date+"T09:00";
}

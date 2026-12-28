import {localToUTC,wallDateTime,type BlockInput,type TimeBlock} from "./planning";
import {shiftDate} from "./tasks";

export type CalendarView="day"|"week";
export const calendarViewKey="momentum-calendar-view";
export const minutesPerDay=1440;

export function initialCalendarView(preference:string|null,route:string|null):CalendarView {
  if(preference==="day"||preference==="week")return preference;
  return route==="day"?"day":"week";
}

export function isCalendarDate(value:string):boolean {
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)&&!value.startsWith("0000")
    &&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().startsWith(value+"T");
}

export function clockTime(minute:number):string {
  return String(Math.floor(minute/60)).padStart(2,"0")+":"+String(minute%60).padStart(2,"0");
}

export function parseClockTime(value:string):string|null {
  const match=/^(\d{1,2}):?(\d{2})$/.exec(value.trim());
  if(!match||+match[1]>23||+match[2]>59)return null;
  return match[1].padStart(2,"0")+":"+match[2];
}

export function calendarTime(date:string,minute:number):string {
  return shiftDate(date,Math.floor(minute/minutesPerDay))+"T"+clockTime(minute%minutesPerDay);
}

export function minuteAtPointer(offset:number,height:number):number {
  return Math.max(0,Math.min(minutesPerDay,Math.round(offset/height*minutesPerDay)));
}

export function selectionMinutes(anchor:number,minute:number){
  const start=Math.min(anchor,minute,minutesPerDay-1);
  return {start,end:Math.max(anchor,minute,start+1)};
}

export function blockColor(value:string|null|undefined):string|null {
  return value&&/^#[\da-f]{6}$/i.test(value)?value.toUpperCase():null;
}

export function intersectingBlocks(blocks:TimeBlock[],start_at:string,end_at:string,excludeId?:string):TimeBlock[] {
  const start=Date.parse(start_at),end=Date.parse(end_at);
  if(!(end>start))return [];
  return blocks.filter(block=>block.id!==excludeId&&Date.parse(block.start_at)<end&&Date.parse(block.end_at)>start);
}

export function conflictQuery(start_at:string,end_at:string,excludeId?:string):string {
  const query=new URLSearchParams({start_at,end_at});
  if(excludeId)query.set("exclude_id",excludeId);
  return "/time-blocks/conflicts?"+query;
}

export type BlockTiming=Pick<BlockInput,"start_at"|"end_at">;
export type BlockEdge="start"|"end";

export function validateBlockTiming(start_at:string,end_at:string):BlockTiming {
  const duration=Date.parse(end_at)-Date.parse(start_at);
  if(!Number.isFinite(duration))throw Error("Enter a valid start and end date/time.");
  if(duration<=0)throw Error("End time must be after start time.");
  if(duration>minutesPerDay*60000)throw Error("A time block cannot exceed 24 hours.");
  return {start_at,end_at};
}

export function blockTiming(start:string,end:string,zone:string,original?:Partial<BlockTiming>):BlockTiming {
  return validateBlockTiming(localToUTC(start,zone,original?.start_at),localToUTC(end,zone,original?.end_at));
}

export function resizeTiming(block:BlockTiming,edge:BlockEdge,instant:string):BlockTiming {
  return validateBlockTiming(edge==="start"?instant:block.start_at,edge==="end"?instant:block.end_at);
}

/** Resolve a dragged edge, retaining the original offset when the wall time repeats. */
export function resizeAtMinute(block:BlockTiming,edge:BlockEdge,date:string,minute:number,zone:string):BlockTiming {
  const original=edge==="start"?block.start_at:block.end_at;
  const wall=calendarTime(date,minute);
  const originalWall=wallDateTime(original,zone);
  let instant=localToUTC(wall,zone,original);
  if(originalWall!==wall){
    const wallOffset=Date.parse(wall+":00Z")-Date.parse(originalWall+":00Z");
    const candidate=new Date(Math.floor(Date.parse(original)/60000)*60000+wallOffset);
    if(wallDateTime(candidate,zone)===wall)instant=candidate.toISOString();
  }
  return resizeTiming(block,edge,instant);
}

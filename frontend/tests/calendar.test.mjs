import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

function moduleURL(name,imports={}){
  let source=readFileSync(new URL('../src/lib/'+name+'.ts',import.meta.url),'utf8');
  for(const [file,url] of Object.entries(imports))source=source.replace('"./'+file+'"',JSON.stringify(url));
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
  return 'data:text/javascript;base64,'+Buffer.from(compiled).toString('base64');
}
const tasks=moduleURL('tasks');
const planning=moduleURL('planning',{tasks});
const {
  initialCalendarView,isCalendarDate,parseClockTime,blockColor,calendarTime,minuteAtPointer,
  selectionMinutes,blockTiming,resizeAtMinute,intersectingBlocks,conflictQuery,
}=await import(moduleURL('calendar',{planning,tasks}));

test('a saved calendar view takes priority over an editor link, with room for older links',()=>{
  assert.equal(initialCalendarView('day','week'),'day');
  assert.equal(initialCalendarView('week','day'),'week');
  assert.equal(initialCalendarView(null,'day'),'day');
  assert.equal(initialCalendarView('invalid',null),'week');
});

test('date and time entry accept every minute and reject invalid calendar fields',()=>{
  assert.equal(parseClockTime('09:37'),'09:37');
  assert.equal(parseClockTime('937'),'09:37');
  assert.equal(parseClockTime('0001'),'00:01');
  assert.equal(parseClockTime('24:00'),null);
  assert.equal(parseClockTime('09:60'),null);
  assert.equal(isCalendarDate('2028-02-29'),true);
  assert.equal(isCalendarDate('2026-02-29'),false);
  assert.equal(isCalendarDate('2026-2-09'),false);
  assert.equal(blockColor('#aB123F'),'#AB123F');
  assert.equal(blockColor(undefined),null);
  assert.equal(blockColor('#abc'),null);
});

test('drag selection is minute-precise, runs in either direction, and reaches the next midnight',()=>{
  const minute=minuteAtPointer((9*60+37)*56/60,24*56);
  assert.equal(minute,577);
  assert.equal(minuteAtPointer(-12,24*56),0);
  assert.equal(minuteAtPointer(2000,24*56),1440);
  assert.deepEqual(selectionMinutes(609,minute),{start:577,end:609});
  assert.deepEqual(selectionMinutes(577,609),{start:577,end:609});
  assert.deepEqual(selectionMinutes(1439,1440),{start:1439,end:1440});
  assert.equal(calendarTime('2026-12-31',1440),'2027-01-01T00:00');
  assert.equal(calendarTime('2026-12-25',minute),'2026-12-25T09:37');
});

test('block validation measures elapsed time across DST and enforces the 24-hour limit',()=>{
  const spring=blockTiming('2026-03-08T01:47','2026-03-08T03:14','America/New_York');
  assert.equal((Date.parse(spring.end_at)-Date.parse(spring.start_at))/60000,27);
  assert.throws(()=>blockTiming('2026-03-08T02:30','2026-03-08T03:00','America/New_York'),/does not exist/);
  assert.throws(()=>blockTiming('2026-11-01T00:00','2026-11-02T00:00','America/New_York'),/24 hours/);
  assert.throws(()=>blockTiming('2026-10-01T10:03','2026-10-01T10:03','UTC'),/after start/);
});

test('resizing retains the untouched edge and the second occurrence of a repeated wall time',()=>{
  const block={start_at:'2026-11-01T06:30:23Z',end_at:'2026-11-01T07:20:14Z'};
  assert.deepEqual(resizeAtMinute(block,'start','2026-11-01',95,'America/New_York'),{
    start_at:'2026-11-01T06:35:00.000Z',end_at:block.end_at,
  });
  assert.deepEqual(resizeAtMinute(block,'end','2026-11-01',133,'America/New_York'),{
    start_at:block.start_at,end_at:'2026-11-01T07:13:00.000Z',
  });
  assert.throws(()=>resizeAtMinute(block,'end','2026-11-01',80,'America/New_York'),/after start/);
});

test('conflict lookup excludes the edited block and allows touching edges',()=>{
  const block=(id,start_at,end_at)=>({id,start_at,end_at});
  const blocks=[
    block('editing','2026-12-25T10:00Z','2026-12-25T11:00Z'),
    block('before','2026-12-25T09:00Z','2026-12-25T10:00Z'),
    block('after','2026-12-25T11:00Z','2026-12-25T12:00Z'),
    block('overlap','2026-12-25T16:15+05:30','2026-12-25T16:45+05:30'),
  ];
  const start='2026-12-25T10:00Z',end='2026-12-25T11:00Z';
  assert.deepEqual(intersectingBlocks(blocks,start,end,'editing').map(item=>item.id),['overlap']);
  const [path,query]=conflictQuery(start,end,'editing').split('?');
  assert.equal(path,'/time-blocks/conflicts');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(query)),{start_at:start,end_at:end,exclude_id:'editing'});
});

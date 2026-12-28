import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const transpile=source=>ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const url=source=>'data:text/javascript;base64,'+Buffer.from(transpile(source)).toString('base64');
const taskURL=url(readFileSync(new URL('../src/lib/tasks.ts',import.meta.url),'utf8'));
const source=readFileSync(new URL('../src/lib/planning.ts',import.meta.url),'utf8').replace('"./tasks"',JSON.stringify(taskURL));
const {localToUTC,wallDateTime,rangeDates,weekStart,layoutDay,addLocalMinutes,initialBlockEnd,rangeQuery}=await import(url(source));
const {localDate,shiftDate}=await import(taskURL);
test('India time zone round trip, local day, calendar week start',()=>{
 assert.equal(localToUTC('2026-12-25T10:00','Asia/Kolkata'),'2026-12-25T04:30:00.000Z');
 assert.equal(wallDateTime('2026-12-25T04:30:00Z','Asia/Kolkata'),'2026-12-25T10:00');
 assert.equal(localDate(new Date('2026-12-24T19:00:00Z'),'Asia/Kolkata'),'2026-12-25');
 assert.equal(weekStart('2026-12-25'),'2026-12-21');
 assert.equal(shiftDate('2026-12-31',1),'2027-01-01');
});
test('DST skipped time rejected; repeated time uses earlier instant',()=>{
 assert.throws(()=>localToUTC('2026-03-08T02:30','America/New_York'),/does not exist/);
 assert.equal(localToUTC('2026-11-01T01:30','America/New_York'),'2026-11-01T05:30:00.000Z');
 const range=rangeDates('2026-03-08',1,'America/New_York');
 assert.equal((Date.parse(range.end_at)-Date.parse(range.start_at))/3600000,23);
 assert.equal(addLocalMinutes('2026-03-08T01:30',60,'America/New_York'),'2026-03-08T03:30');
});
test('calendar layout clips overnight blocks and separates overlaps',()=>{
 const block=(id,start_at,end_at)=>({id,title:id,start_at,end_at});
 const all=[block('overnight','2026-12-24T17:30:00Z','2026-12-24T19:30:00Z'),block('a','2026-12-25T04:30:00Z','2026-12-25T06:00:00Z'),block('b','2026-12-25T05:00:00Z','2026-12-25T05:30:00Z'),block('c','2026-12-25T06:00:00Z','2026-12-25T07:00:00Z')];
 const layout=layoutDay(all,'2026-12-25','Asia/Kolkata');
 assert.equal(layout.length,4);
 assert.deepEqual([layout[0].start,layout[0].end],[0,60]);
 const a=layout.find(x=>x.block.id==='a'),b=layout.find(x=>x.block.id==='b'),c=layout.find(x=>x.block.id==='c');
 assert.equal(a.lanes,2);assert.equal(b.lanes,2);assert.notEqual(a.lane,b.lane);assert.equal(c.lanes,1);
});

test('skipped hour can open the editor without crashing; saved repeated time is preserved',()=>{
 assert.equal(initialBlockEnd('2026-03-08T02:00',60,'America/New_York'),'');
 assert.equal(localToUTC('2026-11-01T01:30','America/New_York','2026-11-01T06:30:23Z'),'2026-11-01T06:30:23.000Z');
 assert.equal(localToUTC('2026-11-01T01:35','America/New_York','2026-11-01T06:30:23Z'),'2026-11-01T05:35:00.000Z');
});
test('calendar date boundaries tolerate skipped midnight and skipped historical date',()=>{
 const range=rangeDates('2026-09-06',1,'America/Santiago');
 assert.equal(wallDateTime(range.start_at,'America/Santiago'),'2026-09-06T01:00');
 assert.equal((Date.parse(range.end_at)-Date.parse(range.start_at))/3600000,23);
 const skipped=rangeDates('2011-12-30',1,'Pacific/Apia');
 assert.equal(skipped.start_at,skipped.end_at);
 assert.deepEqual(layoutDay([],'2011-12-30','Pacific/Apia'),[]);
 const params=new URLSearchParams(rangeQuery('2011-12-30',1,'Pacific/Apia'));
 assert.ok(Date.parse(params.get('end_at'))>Date.parse(params.get('start_at')));
});

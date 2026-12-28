import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/lib/tasks.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const {todayTask,isOverdue,nextDate,sortTasks,completedOn,localDate}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
const today='2026-12-25';
const task=(overrides={})=>({id:'1',status:'todo',priority:'none',planned_date:null,due_date:null,archived_at:null,completed_at:null,created_at:'2026-12-22T10:00:00Z',...overrides});
test('today includes planned, due, overdue and carryover, not future or unscheduled tasks',()=>{
  assert.equal(todayTask(task({planned_date:today}),today),true);
  assert.equal(todayTask(task({due_date:today}),today),true);
  assert.equal(todayTask(task({planned_date:'2026-12-24'}),today),true);
  assert.equal(todayTask(task({due_date:'2026-12-24'}),today),true);
  assert.equal(todayTask(task({planned_date:'2026-12-26'}),today),false);
  assert.equal(todayTask(task(),today),false);
  assert.equal(todayTask(task({planned_date:today,archived_at:'2026-12-25T08:00:00Z'}),today),false);
});
test('completion compares local date, excludes completed tasks from overdue',()=>{
  const timestamp=new Date(2026,11,25,15,0).toISOString();
  const done=task({status:'completed',completed_at:timestamp,due_date:'2026-12-24'});
  assert.equal(localDate(new Date(timestamp)),today);
  assert.equal(completedOn(done,today),true);
  assert.equal(todayTask(done,today),true);
  assert.equal(isOverdue(done,today),false);
});
test('upcoming chooses the closest future plan or deadline',()=>{
  assert.equal(nextDate(task({planned_date:'2026-12-28',due_date:'2026-12-27'}),today),'2026-12-27');
  assert.equal(nextDate(task({planned_date:'2026-12-24',due_date:'2026-12-28'}),today),'2026-12-28');
  assert.equal(nextDate(task({due_date:today}),today),null);
});
test('sort by completion, priority and deadline',()=>{
  assert.deepEqual(sortTasks([task({id:'low',priority:'low'}),task({id:'done',status:'completed',priority:'high'}),task({id:'high',priority:'high'}),task({id:'medium',priority:'medium'})]).map(t=>t.id),['high','medium','low','done']);
});

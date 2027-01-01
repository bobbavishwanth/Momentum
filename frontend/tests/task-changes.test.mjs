import test from 'node:test';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/lib/task-changes.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const {toggleCompletion,indexSubtasks,upsert}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));

function fixture(tasks) {
  const pending=new Set();
  return {
    data:{tasks},
    update(apply){this.data=apply(this.data);},
    pending(id){return pending.has(id);},
    async write(id,fn){
      assert.ok(!pending.has(id));
      pending.add(id);
      try {await fn();}
      finally {pending.delete(id);}
    }
  };
}

const a={id:'a',status:'in_progress',completed_at:null};
const b={id:'b',status:'completed',completed_at:'2026-12-30T00:15:00Z'};

test('completion and reopening are immediate, independent and reconcile out of order',async()=>{
  const cache=fixture([a,b]);
  let rejectA,resolveB;
  const requestA=toggleCompletion(cache,a,status=>{
    assert.equal(status,'completed');
    return new Promise((_,reject)=>{rejectA=reject;});
  });
  const requestB=toggleCompletion(cache,b,status=>{
    assert.equal(status,'todo');
    return new Promise(resolve=>{resolveB=resolve;});
  });
  const [optimisticA,optimisticB]=cache.data.tasks;
  assert.equal(optimisticA.status,'completed');
  assert.ok(Number.isFinite(Date.parse(optimisticA.completed_at)));
  assert.equal(optimisticB.status,'todo');
  assert.equal(optimisticB.completed_at,null);
  await toggleCompletion(cache,optimisticA,()=>assert.fail('duplicate request'));
  const savedB={...optimisticB,updated_at:'2026-12-31T02:30:00Z'};
  resolveB(savedB);
  await requestB;
  rejectA(new Error('Offline'));
  await assert.rejects(requestA,/Offline/);
  assert.deepEqual(cache.data.tasks,[a,savedB]);
  assert.equal(cache.pending(a.id),false);
});

test('uses canonical server completion timestamp and preserves a newer snapshot on failure',async()=>{
  const cache=fixture([a]);
  const saved={...a,status:'completed',completed_at:'2026-12-30T23:59:59Z'};
  await toggleCompletion(cache,a,async()=>saved);
  assert.equal(cache.data.tasks[0],saved);
  await assert.rejects(toggleCompletion(cache,saved,async()=>{
    cache.data={tasks:[]};
    throw new Error('Task removed');
  }),/Task removed/);
  assert.deepEqual(cache.data.tasks,[]);
});

test('single-record responses preserve order and parent grouping without mutating prior rows',()=>{
  const child={...b,parent_task_id:'a'};
  const rows=[child,a];
  const updated=upsert(rows,{...a,title:'new'});
  assert.equal(rows[1].title,undefined);
  assert.equal(updated[1].title,'new');
  assert.equal(updated[0],child);
  const another={...child,id:'c'};
  assert.deepEqual(indexSubtasks(upsert(updated,another)).get('a'),[another,child]);
});

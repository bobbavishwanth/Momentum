import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import ts from "typescript";

const require=createRequire(import.meta.url);
function load(name) {
  const source=readFileSync(new URL(`../src/lib/${name}.ts`,import.meta.url),"utf8");
  const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText;
  const exports={};
  new Function("exports","require",js)(exports,id=>id.startsWith("./")?load(id.slice(2)):require(id));
  return exports;
}
const {WorkspaceCache, bootstrap}=load("workspace");
const day=()=>new Date().toISOString().slice(0,10);
const response=(id="a",title="task")=>Response.json({
  user:{id},timezone:"UTC",projects:[],tasks:[{title}],blocks:[],
});
const initial=(view="today")=>({user:{id:"a"},timezone:"UTC",section:"today",view,tasks:[],projects:[],blocks:[]});
const read=(cache,section="today")=>cache.snapshot(section,"UTC",day());

test("two trips through all task sections use one authenticated Today bootstrap",async t=>{
  const request=t.mock.method(globalThis,"fetch",async()=>response());
  const cache=new WorkspaceCache(await bootstrap("today",null,"UTC"),assert.fail,assert.fail);
  for(let i=0;i<2;i++)for(const section of ["inbox","upcoming","all","projects","today"]) {
    if(!read(cache,section))await cache.refresh(section,"UTC");
    cache.revalidate(section,"UTC",day());
    assert.equal(read(cache,section).tasks[0].title,"task");
  }
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(request.mock.callCount(),1);
  assert.equal(request.mock.calls[0].arguments[1].cache,"no-store");
});

test("shell, new-task, other days and zones can't supply full lists",()=>{
  const cache=new WorkspaceCache(initial(),assert.fail,assert.fail);
  assert.equal(cache.snapshot("today","Asia/Kolkata",day()),null);
  assert.equal(cache.snapshot("today","UTC","1999-01-01"),null);
  assert.equal(read(new WorkspaceCache(initial("shell"))),null);
  const editor=new WorkspaceCache(initial("new-task"));
  assert.equal(read(editor).view,"new-task");
  assert.equal(read(editor,"all"),null);
});

test("concurrent list loads share a request but Today needs its own blocks",async t=>{
  const request=t.mock.method(globalThis,"fetch",async()=>response());
  const cache=new WorkspaceCache(initial("shell"),assert.fail,assert.fail);
  await Promise.all(["inbox","all","projects"].map(section=>cache.refresh(section,"UTC")));
  assert.equal(request.mock.callCount(),1);
  assert.equal(read(cache),null);
  await cache.refresh("today","UTC");
  assert.equal(read(cache).view,"today");
  assert.equal(request.mock.callCount(),2);
});

test("an overlapping write prevents a stale response replacing the saved task",async t=>{
  const old=Promise.withResolvers();
  const request=t.mock.method(globalThis,"fetch",async()=>response("a","saved"));
  request.mock.mockImplementationOnce(()=>old.promise);
  const cache=new WorkspaceCache(initial(),assert.fail,assert.fail);
  const seen=[];
  cache.subscribe(()=>seen.push(read(cache)?.tasks[0]?.title));
  const refresh=cache.refresh("today","UTC");
  await Promise.resolve();
  const write=cache.write("task",async()=>cache.update(data=>({...data,tasks:[{title:"saved"}]})));
  assert.equal(cache.pending("task"),true);
  await assert.rejects(cache.write("task",assert.fail),/already/);
  await write;
  old.resolve(response("a","obsolete"));
  await refresh;
  assert.equal(cache.pending("task"),false);
  assert.equal(read(cache).tasks[0].title,"saved");
  assert.equal(seen.includes("obsolete"),false);
  assert.equal(request.mock.callCount(),2);
});

test("a changed user or expired session cannot populate this cache",async t=>{
  const request=t.mock.method(globalThis,"fetch",async()=>response("b","other"));
  const changed=t.mock.fn();
  const cache=new WorkspaceCache(initial("shell"),changed,assert.fail);
  await cache.refresh("today","UTC");
  assert.equal(read(cache),null);
  request.mock.mockImplementationOnce(async()=>new Response(null,{status:401}));
  await assert.rejects(cache.refresh("today","UTC"),{status:401});
  assert.equal(changed.mock.callCount(),2);
  assert.equal(read(cache),null);
});

test("failed refresh after invalidation stays empty and can retry",async t=>{
  const request=t.mock.method(globalThis,"fetch",async()=>response());
  request.mock.mockImplementationOnce(async()=>new Response(null,{status:500}));
  const cache=new WorkspaceCache(initial(),assert.fail,assert.fail);
  cache.invalidate();
  await assert.rejects(cache.refresh("today","UTC"),{status:500});
  assert.equal(read(cache),null);
  await cache.refresh("today","UTC");
  assert.equal(read(cache).tasks.length,1);
});

test("returning to Today waits for an in-progress mutation before loading blocks",async t=>{
  const request=t.mock.method(globalThis,"fetch",async()=>response("a","saved"));
  const pending=Promise.withResolvers();
  const cache=new WorkspaceCache(initial("tasks"),assert.fail,assert.fail);
  const write=cache.write("task",()=>pending.promise);
  const load=cache.refresh("today","UTC");
  await Promise.resolve();
  assert.equal(request.mock.callCount(),0);
  pending.resolve();
  await Promise.all([write,load]);
  assert.equal(request.mock.callCount(),1);
  assert.equal(read(cache).tasks[0].title,"saved");
});

test("an old-zone response cannot repopulate the cache after changing settings",async t=>{
  const old=Promise.withResolvers();
  t.mock.method(globalThis,"fetch",()=>old.promise);
  const cache=new WorkspaceCache(initial(),assert.fail,assert.fail);
  const load=cache.refresh("today","UTC");
  await Promise.resolve();
  cache.resetTimezone();
  old.resolve(response());
  await load;
  assert.equal(read(cache),null);
});

test("successful planning writes invalidate task data, reads and failures do not",async t=>{
  const request=t.mock.method(globalThis,"fetch",async()=>response());
  const {api}=load("api");
  const change=t.mock.fn();
  globalThis.window=new EventTarget();
  t.after(()=>{delete globalThis.window;});
  window.addEventListener("momentum:planning-change",change);
  await api("/time-blocks?date=2026-12-25");
  await api("/time-blocks/id","PUT",{});
  request.mock.mockImplementationOnce(async()=>Response.json({generated:0}));
  await api("/recurrence-rules/generate","POST",{});
  assert.equal(change.mock.callCount(),1);
  request.mock.mockImplementationOnce(async()=>Response.json({generated:2}));
  await api("/recurrence-rules/generate","POST",{});
  request.mock.mockImplementationOnce(async()=>new Response(null,{status:500}));
  await assert.rejects(api("/time-blocks/id","DELETE"),{status:500});
  assert.equal(change.mock.callCount(),2);
});

test("default lists skip archives and direct task links request complete families", async t=>{
  const request=t.mock.method(globalThis,"fetch",async()=>response());
  for(const page of [null,"new-task","edit-project","edit-task","new-subtask","delete-task"]){
    const result=await bootstrap("today",page,"UTC");
    const body=JSON.parse(request.mock.calls.at(-1).arguments[1].body);
    assert.equal(body.include_archived,["edit-task","new-subtask","delete-task"].includes(page));
    assert.equal(result.includeArchived,body.include_archived);
  }
});

test("archive upgrade retains Today and a later active refresh drops stale archives", async t=>{
  const request=t.mock.method(globalThis,"fetch",async(_url,options)=>{
    const body=JSON.parse(options.body);
    assert.equal(body.view,"today");
    return response("a",body.include_archived?"full":"active");
  });
  const cache=new WorkspaceCache(await bootstrap("today",null,"UTC"),assert.fail,assert.fail);
  await Promise.all([cache.refresh("all","UTC",true),cache.refresh("projects","UTC",true)]);
  assert.equal(request.mock.callCount(),2);
  assert.equal(read(cache).tasks[0].title,"full");
  cache.revalidate("all","UTC",day(),true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(read(cache,"all").includeArchived,true);
  await cache.refresh("inbox","UTC");
  assert.equal(read(cache,"all").includeArchived,false);
  assert.equal(read(cache).tasks[0].title,"active");
});

test("archive requests supersede partial loads and preserve local matches offline",async t=>{
  const old=Promise.withResolvers();
  const request=t.mock.method(globalThis,"fetch",async()=>response("a","full"));
  const cache=new WorkspaceCache(initial(),assert.fail,assert.fail);
  request.mock.mockImplementationOnce(()=>old.promise);
  const partial=cache.refresh("today","UTC");
  await Promise.resolve();
  await cache.refresh("all","UTC",true);
  old.resolve(response("a","partial"));
  await partial;
  assert.equal(read(cache).tasks[0].title,"full");
  assert.equal(read(cache).includeArchived,true);
  request.mock.mockImplementationOnce(async()=>new Response(null,{status:500}));
  await assert.rejects(cache.refresh("all","UTC",true),{status:500});
  assert.equal(read(cache).tasks[0].title,"full");
});

test("calendar generates tasks and loads archived links once, preserving Today on return",async t=>{
  const request=t.mock.method(globalThis,"fetch",async(url,options)=>{
    assert.equal(url,"/api/v1/workspace/bootstrap");
    assert.deepEqual(JSON.parse(options.body),{view:"today",include_archived:true,timezone:"UTC"});
    return response();
  });
  const cache=new WorkspaceCache(initial(),assert.fail,assert.fail);
  const [first,second]=await Promise.all([cache.calendarData("UTC"),cache.calendarData("UTC")]);
  assert.equal(first,second);
  assert.equal(await cache.calendarData("UTC"),read(cache));
  assert.equal(request.mock.callCount(),1);
  cache.invalidate();
  await cache.calendarData("UTC");
  assert.equal(request.mock.callCount(),2);
});

test("calendar cannot use a different account's bootstrap",async t=>{
  t.mock.method(globalThis,"fetch",async()=>response("other"));
  const changed=t.mock.fn();
  const cache=new WorkspaceCache(initial("shell"),changed,assert.fail);
  await assert.rejects(cache.calendarData("UTC"),/retry/);
  assert.equal(changed.mock.callCount(),1);
  assert.equal(read(cache),null);
});

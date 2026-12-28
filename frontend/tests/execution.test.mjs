import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../src/lib/execution.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const {focusRemaining,timerText,durationText,goalProgress,habitPath}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
test("focus timer uses server snapshot and advances only while running",()=>{
 const session={target_seconds:1500,elapsed_seconds:70,status:"running"};
 assert.equal(focusRemaining(session,10500),1420);
 assert.equal(focusRemaining({...session,status:"paused"},60000),1430);
 assert.equal(focusRemaining(session,2000000),0);
 assert.equal(focusRemaining(session,-500),1430);
 assert.equal(timerText(1500),"25:00");
 assert.equal(timerText(8),"00:08");
 assert.equal(durationText(3660),"1h 1m");
});
test("numeric goal progress respects the baseline and clamps to range",()=>{
 assert.equal(goalProgress({baseline:1500,current_value:1700,target:1900}),50);
 assert.equal(goalProgress({baseline:10,current_value:5,target:20}),0);
 assert.equal(goalProgress({baseline:10,current_value:25,target:20}),100);
});
test("habit query preserves IANA zone encoding",()=>{
 assert.equal(new URLSearchParams(habitPath("Asia/Kolkata").split("?")[1]).get("timezone"),"Asia/Kolkata");
});
test("multi-hour and second precision",()=>{
 assert.equal(timerText(18007),"05:00:07");
 assert.equal(timerText(360001),"100:00:01");
 assert.equal(durationText(18007),"5h 7s");
 assert.equal(durationText(61),"1m 1s");
});

import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../src/lib/insights.ts",import.meta.url),"utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const {reportBounds,shiftReport,reportLabel,reportQuery,percent,preciseDuration,chartScale}=await import("data:text/javascript;base64,"+Buffer.from(compiled).toString("base64"));
test("week/month navigation uses Monday and real calendar months",()=>{
 assert.deepEqual(reportBounds("2026-12-26","week"),{start:"2026-12-21",end:"2026-12-27"});
 assert.deepEqual(reportBounds("2024-02-29","month"),{start:"2024-02-01",end:"2024-02-29"});
 assert.equal(shiftReport("2026-12-31","month",1),"2027-01-01");
 assert.equal(shiftReport("2026-01-15","month",-1),"2025-12-01");
 assert.equal(shiftReport("2026-12-26","week",-1),"2026-12-14");
 assert.equal(reportLabel("2026-12-28","2027-01-03","week"),"Dec 28, 2026 – Jan 3, 2027");
 assert.equal(reportLabel("2026-12-01","2026-12-31","month"),"December 2026");
});
test("reports keep exact seconds, distinguish missing adherence, and encode zone",()=>{
 assert.equal(preciseDuration(3661),"1h 1m 1s");
 assert.equal(preciseDuration(0),"0m");
 assert.equal(preciseDuration(15),"15s");
 assert.equal(percent(0,0),null);
 assert.equal(percent(0,2),0);
 assert.equal(percent(2,3),67);
 const query=new URLSearchParams(reportQuery("month","2026-12-26","Asia/Calcutta").split("?")[1]);
 assert.equal(query.get("timezone"),"Asia/Calcutta");
 assert.equal(query.get("anchor"),"2026-12-26");
});
test("chart bounds contain data and remain meaningful for empty periods",()=>{
 assert.equal(chartScale([],"duration"),3600);
 assert.equal(chartScale([0,0],"count"),4);
 assert.ok(chartScale([45000,18000],"duration")>=45000);
 assert.ok(chartScale([3,17],"count")>=17);
 assert.equal(chartScale([17],"count")%4,0);
 assert.ok(chartScale([1500000],"count")>=1500000);
});

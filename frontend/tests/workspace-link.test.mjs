import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import ts from "typescript";

const source=readFileSync(new URL("../src/components/workspace-link.tsx",import.meta.url),"utf8");
const js=ts.transpileModule(source,{compilerOptions:{
  jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.CommonJS
}}).outputText;

function click(t,href,options={},props={}) {
  const location=new URL("https://momentum.test/all?page=edit-task&id=1");
  const pushState=t.mock.fn(),scrollTo=t.mock.fn(),preventDefault=t.mock.fn();
  const exports={};
  new Function("exports","require","window",js)(exports,createRequire(import.meta.url),{
    location, history:{pushState}, scrollTo
  });
  const link=exports.default({href,...props});
  assert.equal(link.type,"a");
  assert.equal(link.props.href,href);
  const url=new URL(href,location);
  link.props.onClick({button:0,preventDefault,currentTarget:{
    href:url.href,origin:url.origin,target:props.target,hasAttribute:key=>key in props
  },...options});
  return {pushState,scrollTo,preventDefault};
}

test("switching sections locally leaves the editor query behind and adds one history entry",t=>{
  const {pushState,scrollTo,preventDefault}=click(t,"/inbox");
  assert.equal(preventDefault.mock.callCount(),1);
  assert.equal(pushState.mock.callCount(),1);
  assert.deepEqual(pushState.mock.calls[0].arguments,[null,"","https://momentum.test/inbox"]);
  assert.deepEqual(scrollTo.mock.calls[0].arguments,[0,0]);
});

test("modified clicks, new tabs, downloads and external links retain browser behavior",t=>{
  for(const args of [
    ["/", {ctrlKey:true}], ["/", {metaKey:true}], ["/", {shiftKey:true}],
    ["/", {altKey:true}], ["/", {button:1}], ["/", {defaultPrevented:true}],
    ["/", {}, {target:"_blank"}], ["/", {}, {download:true}], ["https://example.org/"]
  ]){
    const {pushState,scrollTo,preventDefault}=click(t,...args);
    for(const call of [pushState,scrollTo,preventDefault])assert.equal(call.mock.callCount(),0);
  }
});

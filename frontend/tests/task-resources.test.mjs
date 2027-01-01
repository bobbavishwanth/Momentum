import test from "node:test";
import assert from "node:assert/strict";
import ts from "typescript";
import {readFileSync} from "node:fs";

const source = readFileSync(new URL("../src/lib/task-resources.ts", import.meta.url), "utf8");
const {outputText} = ts.transpileModule(source, {compilerOptions:{
  target:ts.ScriptTarget.ES2020, module:ts.ModuleKind.ESNext
}});
const {webLink, collectResources, emptyLink} = await import("data:text/javascript;base64," + Buffer.from(outputText).toString("base64"));

test("accept pasted domains, preserve paths, query strings, anchors and explicit HTTP", () => {
  assert.equal(webLink(" codeforces.com/problemset/problem/1/A?x=2#notes "), "https://codeforces.com/problemset/problem/1/A?x=2#notes");
  assert.equal(webLink("http://localhost:8000/docs"), "http://localhost:8000/docs");
  assert.equal(webLink("https://example.com/a@b"), "https://example.com/a@b");
});

test("reject invalid addresses before sending the task", () => {
  for (const value of ["", "hello", "https://", "https:///x", "example.com/a b", "javascript:alert(1)",
    "ftp://example.com", "https://name:pass@example.com", "https://@example.com", "https://example.com:0",
    "https://example.com:99999", "https://example.com\\test", "example.com/" + "a".repeat(4084)]) {
    assert.equal(webLink(value), null, value);
  }
});

test("include pending values on save, ignore empty drafts, preserve order and strip edit state", () => {
  const first = {kind:"note", label:"", value:"Read section 1"};
  const resources = collectResources([first], {...emptyLink, value:"example.com", label:" Docs "});
  assert.deepEqual(resources, [first, {kind:"link", label:"Docs", value:"https://example.com"}]);
  assert.deepEqual(collectResources(resources, emptyLink), resources);
  assert.deepEqual(collectResources(resources, {...first, index:0, value:" Updated "}),
    [{...first, value:"Updated"}, resources[1]]);
  assert.throws(() => collectResources(resources, {...emptyLink, label:"Missing address"}));
  assert.throws(() => collectResources(resources, {...emptyLink, index:1}));
});

test("allow edits at the resource limit without adding a 51st item", () => {
  const item = {...emptyLink, value:"https://example.com"};
  const full = Array(50).fill(item);
  assert.throws(() => collectResources(full, item));
  assert.equal(collectResources(full, {...item, index:49, label:"New"})[49].label, "New");
});

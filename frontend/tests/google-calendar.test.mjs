import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=readFileSync(new URL('../src/lib/google-calendar.ts',import.meta.url),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
const {googleAuthorizationURL,googleImportResult}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
test('authorization navigation accepts only the Google HTTPS OAuth endpoint',()=>{
 assert.equal(googleAuthorizationURL('https://accounts.google.com/o/oauth2/v2/auth?state=abc'),'https://accounts.google.com/o/oauth2/v2/auth?state=abc');
 for(const url of ['https://accounts.google.com.evil.test/o/oauth2/v2/auth','http://accounts.google.com/o/oauth2/v2/auth','javascript:alert(1)','https://accounts.google.com/other','https://user@accounts.google.com/o/oauth2/v2/auth'])assert.throws(()=>googleAuthorizationURL(url));
});
test('callback reports counts and removes only import parameters, preserving editor navigation',()=>{
 const result=googleImportResult(new URLSearchParams('google_import=success&imported=3&skipped=2&page=edit-block&id=abc&mode=day&date=2026-12-25'));
 assert.equal(result.success,true);assert.match(result.message,/3 imported, 2 skipped/);
 assert.equal(result.query.toString(),'page=edit-block&id=abc&mode=day&date=2026-12-25');
 for(const query of ['google_import=error','google_import=success&imported=-1&skipped=2','google_import=success&imported=3'])assert.equal(googleImportResult(new URLSearchParams(query)).success,false);
 assert.equal(googleImportResult(new URLSearchParams('mode=day')),null);
});
test('API import requests retain browser credentials and post offset timestamps unchanged',async()=>{
 const source=readFileSync(new URL('../src/lib/api.ts',import.meta.url),'utf8');
 const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext}}).outputText;
 const {api}=await import('data:text/javascript;base64,'+Buffer.from(compiled).toString('base64'));
 const original=globalThis.fetch;
 const payload={start_at:'2026-12-25T00:00:00+05:30',end_at:'2026-12-26T00:00:00+05:30'};
 try{
  globalThis.fetch=async(url,options)=>{
   assert.equal(url,'/api/v1/google-calendar/start');
   assert.equal(options.credentials,'same-origin');assert.equal(options.method,'POST');
   assert.equal(options.headers['X-Momentum-Client'],'web');assert.deepEqual(JSON.parse(options.body),payload);
   return {ok:true,status:200,json:async()=>({authorization_url:'https://accounts.google.com/o/oauth2/v2/auth?state=synthetic'})};
  };
  assert.match((await api('/google-calendar/start','POST',payload)).authorization_url,/accounts.google.com/);
 }finally{globalThis.fetch=original;}
});

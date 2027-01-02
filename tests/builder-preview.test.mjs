import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {EditorState} from '@codemirror/state';
import {markdown} from '@codemirror/lang-markdown';
import {documentBuilderContext,documentPresentation} from '../src/text/presentation.ts';
import {glyphField} from '../src/text/source.ts';
import {emptyWorld} from '../src/core/model.ts';
import {finishBuilderPreview} from '../src/text/builderPreview.ts';
import {BUILDER_BRIDGE_REVISION} from '../src/text/webBuilder.ts';
import * as protocol from '../integrations/chatgpt-web/bridge-protocol.mjs';

const origin='http://127.0.0.1:5174',sha='a'.repeat(40);
const worker=readFileSync(new URL('../integrations/chatgpt-web/background.mjs',import.meta.url),'utf8').replace(/^import[^\n]*\n/,'');
function channel(){
 const listeners=[];
 return {addListener:fn=>listeners.push(fn),fire:(...args)=>Promise.all(listeners.map(fn=>fn(...args)))};
}
function bridge(version=BUILDER_BRIDGE_REVISION){
 const sessions={},connected=channel(),runtime={onConnectExternal:connected,onInstalled:channel(),onStartup:channel(),onMessage:channel()};
 const context={...protocol,chrome:{runtime,action:{onClicked:channel()},tabs:{onRemoved:channel(),onUpdated:channel(),query:async()=>[]},
  storage:{session:{get:async k=>({[k]:sessions[k]}),set:async data=>Object.assign(sessions,data),remove:async k=>delete sessions[k]}}}};
 runInNewContext(worker.replace(BUILDER_BRIDGE_REVISION,version)+'\nthis.jobs=documentJobs;',context);
 const connect=(tab=1,frameId=0,url=origin)=>{
  const onMessage=channel(),onDisconnect=channel(),reply=channel(),close=channel();
  const disconnect=()=>{void onDisconnect.fire();void close.fire();};
  void connected.fire({name:'omnium-preview-v1',sender:{url,frameId,tab:{id:tab}},onMessage,onDisconnect,postMessage:value=>queueMicrotask(()=>reply.fire(value)),disconnect});
  return {onMessage:reply,onDisconnect:close,postMessage:m=>onMessage.fire(m),disconnect};
 };
 return {runtime,connect,jobs:context.jobs,context};
}
test('Builder hashes remain text on local and hosted origins',t=>{
 globalThis.location={origin};t.after(()=>delete globalThis.location);
 const doc=['**You**',sha,'**Builder**','`'+sha+'`',sha,'prefix '+sha,sha.slice(0,7),'~~~',sha,'~~~','**You**',sha].join('\n');
 const state=EditorState.create({doc,extensions:[markdown(),glyphField,documentBuilderContext.of({documentId:'doc'})]});
 const render=()=>{
  const plugin=documentPresentation(()=>emptyWorld())[2].create({state,dom:new EventTarget(),visibleRanges:[{from:0,to:doc.length}],lineBlockAt:()=>({height:15}),defaultLineHeight:15});
  const found=[];plugin.decorations.between(0,doc.length,(from,to,val)=>{if(val.spec.tagName==='a'||val.spec.attributes?.role==='button')found.push([state.doc.lineAt(from).number,doc.slice(from,to)]);});
  return found;
 };
 assert.deepEqual(render(),[]);
 globalThis.location.origin='https://example.com';assert.deepEqual(render(),[]);
});
test('preview ticket is bound to the exact tab, revision and idle state',async()=>{
 const b=bridge();let reloads=0;b.runtime.reload=()=>reloads++;
 const send=async(message,id=1,frame=0,url=origin)=>{
  const port=b.connect(id,frame,url);let result;
  port.onMessage.addListener(value=>{result=value;});await port.postMessage(message);port.disconnect();return result;
 };
 const prepare={type:'prepare',sha},apply={type:'apply',sha,revision:BUILDER_BRIDGE_REVISION};
 assert.equal(await send(prepare,1,1),undefined);
 assert.equal(await send(prepare,1,0,'https://chatgpt.com'),undefined);
 assert.equal((await send({...prepare,sha:'bad'})).type,'error');
 b.jobs.set('doc',{});assert.equal((await send(prepare)).type,'error');b.jobs.clear();
 assert.equal((await send(prepare)).type,'prepared');
 assert.equal((await send(apply,2)).type,'idle');
 assert.equal((await send({...apply,sha:'b'.repeat(40)})).type,'error');
 assert.equal((await send(apply)).type,'current');
 assert.equal((await send(apply)).type,'idle');
 assert.equal(reloads,0);
});
test('a pending preview reloads once after the launcher matches and the new worker replies',async t=>{
 const oldFetch=globalThis.fetch;
 t.after(()=>{globalThis.fetch=oldFetch;delete globalThis.location;delete globalThis.chrome;});
 const calls=[];
 let b=bridge('previous-release'),revision='b'.repeat(40);
 b.runtime.reload=()=>{calls.push('extension');b=bridge();};
 globalThis.chrome={runtime:{connect:()=>b.connect()}};
 globalThis.location={origin,reload:()=>calls.push('app')};
 globalThis.fetch=async url=>{assert.equal(url,'/__omnium_workspace__/ready');return {ok:true,json:async()=>({revision})};};
 const port=b.connect();
 await port.postMessage({type:'prepare',sha});port.disconnect();
 await finishBuilderPreview();
 assert.deepEqual(calls,[]);
 revision=sha;
 await finishBuilderPreview();
 await finishBuilderPreview();
 assert.deepEqual(calls,['extension','app']);
});
test('manual preview verifies the launcher SHA and skips extra work when already matched',async t=>{
 const oldFetch=globalThis.fetch;
 t.after(()=>{globalThis.fetch=oldFetch;delete globalThis.location;delete globalThis.chrome;});
 const calls=[];
 let b=bridge('previous-release');
 b.runtime.reload=()=>{calls.push('extension');b=bridge();};
 globalThis.chrome={runtime:{connect:()=>b.connect()}};
 globalThis.location={origin,search:'?rev='+'b'.repeat(40),reload:()=>calls.push('app')};
 globalThis.fetch=async()=>{calls.push('verify');return {ok:true,json:async()=>({revision:sha})};};
 await finishBuilderPreview();
 assert.deepEqual(calls,['verify']);
 globalThis.location.search='?rev='+sha;
 await finishBuilderPreview();
 assert.deepEqual(calls,['verify','verify','extension','app']);
 await finishBuilderPreview();
 assert.equal(calls.length,4);
});
test('manual reload defers an extension update through busy prepare and apply, then reloads once',async t=>{
 const previous={location:globalThis.location,chrome:globalThis.chrome,fetch:globalThis.fetch,window:globalThis.window};
 t.after(()=>Object.assign(globalThis,previous));
 const calls=[],messages=[];
 globalThis.window=new EventTarget();
 window.addEventListener('omnium:system-message',event=>messages.push(event.detail));
 let b=bridge('previous-release');
 b.jobs.set('doc',{});
 b.runtime.reload=()=>{calls.push('extension');b=bridge();};
 globalThis.location={origin,search:'?pr=143',reload:()=>calls.push('app')};
 globalThis.fetch=async()=>({ok:true,json:async()=>({revision:sha})});
 let attempts=0;
 globalThis.chrome={runtime:{connect:()=>{
  const port=b.connect(),send=port.postMessage;
  port.postMessage=m=>{
   if(m.type==='prepare')attempts++;
   if(m.type==='apply'&&attempts===2)b.jobs.set('doc',{});
   return send(m);
  };
  return port;
 }}};
 const timeout=globalThis.setTimeout;
 t.mock.method(globalThis,'setTimeout',(fn,ms,...args)=>{
  if(ms>=2000&&messages.at(-1)?.includes('queued')&&b.jobs.size){
   // Bridge timeouts are cancelled on reply. Only the retry timer fires.
   return timeout(()=>{b.jobs.clear();fn(...args);},0);
  }
  return timeout(fn,ms,...args);
 });
 await finishBuilderPreview();
 assert.equal(attempts,3);
 assert.deepEqual(calls,['extension','app']);
 assert.equal(messages.filter(m=>m.includes('queued')).length,1);
 // A different checkout must never be applied by a delayed retry.
 b=bridge('previous-release');
 b.jobs.set('doc',{});
 let reads=0;
 globalThis.fetch=async()=>({ok:true,json:async()=>({revision:++reads===1?sha:'b'.repeat(40)})});
 await finishBuilderPreview();
 assert.match(messages.at(-1),/Launcher revision changed/);
 assert.equal(attempts,4);
 assert.deepEqual(calls,['extension','app']);
});
test('sandbox relay requires a linked top frame and permission, then targets one exact document',async()=>{
 const {context}=bridge(),calls=[];
 runInNewContext("bindings.set(8,{path:'/c/test'})",context);
 const sender={tab:{id:8},frameId:0,url:'https://chatgpt.com/c/test'};
 const request={origin:'https://codex-inline-visualization-123.web-sandbox.oaiusercontent.com',indices:[1,0],operation:'read',path:'/c/test'};
 let granted=false;
 context.chrome.permissions={contains:async()=>granted};
 context.chrome.scripting={executeScript:async data=>{calls.push(data.target);return [{documentId:'right',frameId:3,result:true},{documentId:'wrong',frameId:2,result:false}];}};
 context.chrome.tabs.sendMessage=async(id,message,target)=>{calls.push(target);return {text:'test'};};
 const relay=context.visualizationRequest;
 assert.equal((await relay(request,sender)).error,'permission');
 granted=true;
 assert.equal((await relay(request,{...sender,frameId:2})).error,'unlinked');
 assert.equal((await relay({...request,origin:request.origin+'.example.com'},sender)).error,'unlinked');
 assert.equal(calls.length,0);
 assert.equal((await relay(request,sender)).text,'test');
 assert.equal(calls[1].documentIds.join(),'right');assert.equal(calls[2].documentId,'right');
 granted=false;
 assert.equal((await relay({...request,operation:'action',documentId:'right'},sender)).error,'permission');
 assert.equal(calls.length,3);
});
test('launcher status distinguishes missing replies, failed updates, verified reload and current extension',async t=>{
 const previous={window:globalThis.window,location:globalThis.location,chrome:globalThis.chrome,fetch:globalThis.fetch};
 const storage=new Map(),messages=[];
 Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:{getItem:key=>storage.get(key),setItem:(k,v)=>storage.set(k,v),removeItem:key=>storage.delete(key)}});
 t.after(()=>{delete globalThis.sessionStorage;Object.assign(globalThis,previous);});
 globalThis.window=new EventTarget();
 window.addEventListener('omnium:system-message',event=>messages.push(event.detail));
 let reloads=0;
 globalThis.location={origin,search:'?pr=143&sha=aaaaaaa',reload:()=>reloads++};
 delete globalThis.chrome;
 await finishBuilderPreview();
 assert.match(messages.at(-1),/unverified/);
 let b=bridge('previous-release');
 globalThis.chrome={runtime:{connect:()=>b.connect()}};
 globalThis.fetch=async()=>({ok:true,json:async()=>({revision:'b'.repeat(40)})});
 await finishBuilderPreview();
 assert.match(messages.at(-1),/update failed.*SHA mismatch/);
 assert.equal(reloads,0);
 globalThis.fetch=async()=>({ok:true,json:async()=>({revision:sha})});
 b.runtime.reload=()=>{b=bridge();b.runtime.getManifest=()=>({version:'1.2.3'});};
 await finishBuilderPreview();
 assert.equal(reloads,1);
 await finishBuilderPreview();
 assert.match(messages.at(-1),/extension updated.*1\.2\.3/);
 await finishBuilderPreview();
 assert.match(messages.at(-1),/extension current.*1\.2\.3/);
});

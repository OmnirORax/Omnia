import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {EditorState} from '@codemirror/state';
import {markdown} from '@codemirror/lang-markdown';
import {documentBuilderContext,documentPresentation} from '../src/text/presentation.ts';
import {glyphField} from '../src/text/source.ts';
import {emptyWorld} from '../src/core/model.ts';
import {switchBuilderPreview,finishBuilderPreview} from '../src/text/builderPreview.ts';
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
 return {runtime,connect,jobs:context.jobs};
}
test('only full standalone hashes in local Builder responses get update actions',t=>{
 globalThis.location={origin};t.after(()=>delete globalThis.location);
 const doc=['**You**',sha,'**Builder**','`'+sha+'`',sha,'prefix '+sha,sha.slice(0,7),'~~~',sha,'~~~','**You**',sha].join('\n');
 const state=EditorState.create({doc,extensions:[markdown(),glyphField,documentBuilderContext.of({documentId:'doc'})]});
 const render=()=>{
  const plugin=documentPresentation(()=>emptyWorld())[2].create({state,dom:new EventTarget(),visibleRanges:[{from:0,to:doc.length}],lineBlockAt:()=>({height:15}),defaultLineHeight:15});
  const found=[];plugin.decorations.between(0,doc.length,(from,to,val)=>{if(val.spec.attributes?.['data-preview-sha'])found.push([state.doc.lineAt(from).number,doc.slice(from,to)]);});
  return found;
 };
 assert.deepEqual(render(),[[4,sha],[5,sha]]);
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
test('one switch uses the current tab and reloads once after the new worker replies',async t=>{
 const oldFetch=globalThis.fetch;
 t.after(()=>{globalThis.fetch=oldFetch;delete globalThis.location;delete globalThis.chrome;});
 const calls=[];
 let b=bridge('previous-release'),revision='b'.repeat(40);
 b.runtime.reload=()=>{calls.push('extension');b=bridge();};
 globalThis.chrome={runtime:{connect:()=>b.connect()}};
 globalThis.location={origin,assign:url=>calls.push(url),reload:()=>calls.push('app')};
 globalThis.fetch=async url=>{assert.equal(url,'/__omnium_workspace__/ready');return {ok:true,json:async()=>({revision})};};
 await switchBuilderPreview(sha);
 await finishBuilderPreview();
 assert.deepEqual(calls,['/?rev='+sha]);
 revision=sha;
 await finishBuilderPreview();
 await finishBuilderPreview();
 assert.deepEqual(calls,['/?rev='+sha,'extension','app']);
});

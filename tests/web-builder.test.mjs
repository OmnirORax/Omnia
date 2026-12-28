import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {isOmnium,isChatGPT,isPairedSource,isPairedResult,validPrompt} from '../integrations/chatgpt-web/bridge-protocol.mjs';
import {sendBuilder,BUILDER_EXTENSION_ID} from '../src/text/webBuilder.ts';
const manifest=JSON.parse(readFileSync(new URL('../integrations/chatgpt-web/manifest.json',import.meta.url),'utf8'));
test('extension ID matches manifest; only paired exact loopback source and ChatGPT result accepted',()=>{
 const id=[...createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32)].map(c=>String.fromCharCode(97+parseInt(c,16))).join('');
 assert.equal(id,BUILDER_EXTENSION_ID);
 assert.equal(isOmnium('http://127.0.0.1:5174/?rev=abc'),true);
 for(const url of ['http://127.0.0.1:5173','https://127.0.0.1:5174','http://localhost:5174','https://omnium.nexus','https://chatgpt.com.evil.example'])assert.equal(isOmnium(url),false);
 assert.equal(isChatGPT('https://chatgpt.com/c/abc'),true);
 assert.equal(isChatGPT('https://chatgpt.com.evil.example'),false);
 assert.equal(isPairedSource({url:'http://127.0.0.1:5174',tab:{id:4}},{source:5}),false);
 assert.equal(isPairedSource({url:'http://127.0.0.1:5174',tab:{id:5}},{source:5}),true);
 const job={id:'one',target:6};
 assert.equal(isPairedResult({url:'https://chatgpt.com',tab:{id:7}},job,{id:'one',type:'complete'}),false);
 assert.equal(isPairedResult({url:'https://chatgpt.com',tab:{id:6}},job,{id:'old',type:'complete'}),false);
 assert.equal(isPairedResult({url:'https://chatgpt.com',tab:{id:6}},job,{id:'one',type:'complete'}),true);
 assert.equal(validPrompt(' '),false);assert.equal(validPrompt('a'.repeat(200001)),false);
});
function fakeRuntime(){
 let receive,disconnect;const sent=[];let closed=0;
 globalThis.chrome={runtime:{connect(id,options){assert.equal(id,BUILDER_EXTENSION_ID);assert.equal(options.name,'omnium-builder-v1');return {onMessage:{addListener(cb){receive=cb;}},onDisconnect:{addListener(cb){disconnect=cb;}},postMessage(msg){sent.push(msg);},disconnect(){closed++;disconnect?.();}};}}};
 return {sent,receive:msg=>receive(msg),disconnect:()=>disconnect(),closed:()=>closed};
}
test('Builder forwards a single explicit prompt, waits for completion and returns text',async()=>{
 const fake=fakeRuntime(),status=[];
 try{const response=sendBuilder('inspect repository',new AbortController().signal,s=>status.push(s));assert.deepEqual(fake.sent,[{type:'send',prompt:'inspect repository'}]);fake.receive({type:'progress',message:'Working'});fake.receive({type:'complete',text:'Finished SHA 123'});assert.equal(await response,'Finished SHA 123');assert.deepEqual(status,['Working']);assert.equal(fake.closed(),1);}finally{delete globalThis.chrome;}
});
test('cancel and disconnect never resend a task',async()=>{
 const fake=fakeRuntime(),controller=new AbortController();try{const result=sendBuilder('make change',controller.signal,()=>{});controller.abort();await assert.rejects(result,/may still be running/);assert.equal(fake.sent.length,1);const next=fakeRuntime();const result2=sendBuilder('second',new AbortController().signal,()=>{});next.disconnect();await assert.rejects(result2,/disconnected/);assert.equal(next.sent.length,1);}finally{delete globalThis.chrome;}
});

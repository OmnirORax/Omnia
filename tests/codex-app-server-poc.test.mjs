import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {createInterface} from 'node:readline';
import {childEnvironment,sandboxConfig,runWorkspaceWriteTurn,engineeringFixture,engineeringEvidence,proveThreadResume,proveControls} from '../scripts/codex-app-server-poc.mjs';

const options={model:'test-model',cwd:'/fixture',prompt:'read the file',timeoutMs:1000};
function fakeServer(handle){
 const child=new EventEmitter();child.stdin=new PassThrough();child.stdout=new PassThrough();
 child.kill=()=>{child.killed=true;child.stdout.end();};
 const input=createInterface({input:child.stdin});
 const send=value=>child.stdout.write(JSON.stringify(value)+'\n');
 input.on('line',line=>handle(JSON.parse(line),send));
 return child;
}
function start(msg,send,overrides={}){
 if(msg.id===0){assert.equal(msg.method,'initialize');send({id:0,result:{}});}
 if(msg.id===1){assert.equal(msg.params.sandbox,'workspace-write');assert.equal(msg.params.approvalPolicy,'on-request');assert.equal(msg.params.modelProvider,'openai_chatgpt_plan');send({id:1,result:{thread:{id:'t'},model:options.model,modelProvider:'openai_chatgpt_plan',approvalPolicy:'on-request',sandbox:{type:'workspaceWrite',networkAccess:false},...overrides}});}
}
test('credentials and existing configuration are not inherited',()=>{
 assert.deepEqual(childEnvironment({Path:'bin',OPENAI_API_KEY:'paid',CODEX_HOME:'old',ACCESS_TOKEN:'old',GH_TOKEN:'git'},'isolated','new'),{Path:'bin',CODEX_HOME:'isolated',ACCESS_TOKEN:'new'});
});
test('JSONL handshake, streaming and scoped server approval decisions',async()=>{
 let refused=false;const deltas=[];
 const child=fakeServer((msg,send)=>{
  start(msg,send);
  if(msg.id===2){
   assert.equal(msg.params.threadId,'t');send({id:2,result:{turn:{id:'a'}}});
   send({id:'approval',method:'item/commandExecution/requestApproval',params:{}});
  }
  if(msg.id==='approval'){
   refused=msg.result?.decision==='decline';send({method:'item/agentMessage/delta',params:{threadId:'t',turnId:'other',itemId:'wrong',delta:'ignored'}});
   send({method:'item/agentMessage/delta',params:{threadId:'t',turnId:'a',itemId:'i',delta:'hello'}});
   send({method:'item/completed',params:{threadId:'t',turnId:'a',item:{type:'agentMessage',id:'i',text:'hello'}}});
   send({method:'turn/completed',params:{threadId:'t',turn:{id:'a',status:'completed'}}});
  }
 });
 assert.equal(await runWorkspaceWriteTurn(child,{...options,onDelta:delta=>deltas.push(delta)}),'hello');assert.deepEqual(deltas,['hello']);assert.equal(refused,true);assert.equal(child.killed,true);
});
test('wrong provider or permission policy prevents inference',async()=>{
 for(const overrides of [{modelProvider:'openai'},{sandbox:{type:'dangerFullAccess'}},{approvalPolicy:'never'},{sandbox:{type:'workspaceWrite',networkAccess:true}}]){
  const child=fakeServer((msg,send)=>{assert.notEqual(msg.id,2);start(msg,send,overrides);});
  await assert.rejects(runWorkspaceWriteTurn(child,options),/No turn started/);
 }
});
test('timeout settles and kills the server',async()=>{
 const child=fakeServer(()=>{});await assert.rejects(runWorkspaceWriteTurn(child,{...options,timeoutMs:15}),/timed out/);assert.equal(child.killed,true);
});
test('failed turn does not report success and provider error is redacted',async()=>{
 const child=fakeServer((msg,send)=>{start(msg,send);if(msg.id===2){send({id:2,result:{turn:{id:'a'}}});send({method:'turn/completed',params:{threadId:'t',turn:{id:'a',status:'failed',error:{message:'failure secret'}}}});}});
 await assert.rejects(runWorkspaceWriteTurn(child,{...options,redact:s=>s.replaceAll('secret','[redacted]')}),/failure \[redacted\]/);
});

test('approval callback accepts only the exact disposable workspace',async()=>{
 const decisions=[];
 const child=fakeServer((msg,send)=>{
  start(msg,send);
  if(msg.id===2){send({id:2,result:{turn:{id:'a'}}});send({id:'in',method:'item/commandExecution/requestApproval',params:{threadId:'t',turnId:'a',cwd:'/fixture'}});send({id:'out',method:'item/fileChange/requestApproval',params:{threadId:'t',turnId:'a',grantRoot:'/outside'}});}
  if(msg.id==='in'||msg.id==='out'){decisions.push(msg.result?.decision);if(decisions.length===2){send({method:'item/agentMessage/delta',params:{threadId:'t',turnId:'a',itemId:'i',delta:'done'}});send({method:'turn/completed',params:{threadId:'t',turn:{id:'a',status:'completed'}}});}}
 });
 await runWorkspaceWriteTurn(child,{...options,onApproval:(method,params)=>({decision:params.cwd===options.cwd||params.grantRoot===options.cwd?'accept':'decline'})});
 assert.deepEqual(decisions,['accept','decline']);
});
test('AbortSignal interrupts the active Codex turn and waits for completion',async()=>{
 const controller=new AbortController();let interrupted=false;
 const child=fakeServer((msg,send)=>{
  start(msg,send);
  if(msg.id===2){send({id:2,result:{turn:{id:'a'}}});setTimeout(()=>controller.abort(),0);}
  if(msg.id===3){assert.equal(msg.method,'turn/interrupt');assert.deepEqual(msg.params,{threadId:'t',turnId:'a'});send({id:3,result:{}});interrupted=true;send({method:'turn/completed',params:{threadId:'t',turn:{id:'a',status:'interrupted'}}});}
 });
 await assert.rejects(runWorkspaceWriteTurn(child,{...options,signal:controller.signal}),/cancelled; the active turn was interrupted cleanly/);
 assert.equal(interrupted,true);assert.equal(child.killed,true);
});

test('read-only selected-repository mode is explicitly negotiated',async()=>{
 const child=fakeServer((msg,send)=>{
  if(msg.id===0){assert.equal(msg.method,'initialize');send({id:0,result:{}});}
  if(msg.id===1){assert.equal(msg.params.sandbox,'read-only');assert.equal(msg.params.approvalPolicy,'on-request');send({id:1,result:{thread:{id:'t'},model:options.model,modelProvider:'openai_chatgpt_plan',approvalPolicy:'on-request',sandbox:{type:'readOnly',networkAccess:false}}});}
  if(msg.id===2){send({id:2,result:{turn:{id:'a'}}});send({method:'item/agentMessage/delta',params:{threadId:'t',turnId:'a',itemId:'i',delta:'omnia'}});send({method:'turn/completed',params:{threadId:'t',turn:{id:'a',status:'completed'}}});}
 });
 assert.equal(await runWorkspaceWriteTurn(child,{...options,sandbox:'read-only'}),'omnia');
});

test('read-only mode rejects a server that negotiates workspace-write',async()=>{
 const child=fakeServer((msg,send)=>{
  if(msg.id===0)send({id:0,result:{}});
  if(msg.id===1){assert.equal(msg.params.sandbox,'read-only');send({id:1,result:{thread:{id:'t'},model:options.model,modelProvider:'openai_chatgpt_plan',approvalPolicy:'on-request',sandbox:{type:'workspaceWrite',networkAccess:false}}});}
  assert.notEqual(msg.id,2,'a turn must not start when the server returns a write-capable sandbox');
 });
 await assert.rejects(runWorkspaceWriteTurn(child,{...options,sandbox:'read-only'}),/read-only sandbox/);
});

test('engineering cycle only accepts ordered real command evidence and unchanged tests',()=>{
 const marker='random-test-witness';
 const fixture=engineeringFixture(marker),fixed=fixture.source.replace('a - b','a + b');
 const evidence=engineeringEvidence(marker);
 const fail={id:'f',command:'node --test --test-isolation=none verify.test.mjs',exitCode:1,aggregatedOutput:'OMNIA_TEST_FAIL:'+marker};
 const pass={...fail,id:'p',exitCode:0,aggregatedOutput:'OMNIA_TEST_PASS:'+marker};
 evidence.observe({...pass,id:'early'});
 evidence.observe({...fail,id:'wrong',aggregatedOutput:'OMNIA_TEST_FAIL:other'});
 assert.throws(()=>evidence.verify(fixed,fixture.testSource),/Missing ordered/);
 evidence.observe(fail);
 evidence.observe({...pass,id:'f'});
 assert.throws(()=>evidence.verify(fixed,fixture.testSource),/Missing ordered/);
 evidence.observe(pass);
 assert.throws(()=>evidence.verify(fixture.source,fixture.testSource),/arithmetic repair/);
 assert.throws(()=>evidence.verify(fixed,fixture.testSource+'\n'),/test was modified/);
 evidence.verify(fixed,fixture.testSource);
 evidence.observe({...fail,id:'later-failure'});
 assert.throws(()=>evidence.verify(fixed,fixture.testSource),/Missing ordered/);
});

test('only completed commands on the current thread and turn are forwarded',async()=>{
 const commands=[];
 const child=fakeServer((msg,send)=>{
  start(msg,send);
  if(msg.id===2){
   send({id:2,result:{turn:{id:'a'}}});
   const item={type:'commandExecution',id:'cmd',command:'node --test verify.test.mjs',exitCode:1,aggregatedOutput:'test output'};
   for(const [method,threadId,turnId] of [['item/started','t','a'],['item/completed','elsewhere','a'],['item/completed','t','other'],['item/completed','t','a']])send({method,params:{threadId,turnId,item}});
   send({method:'item/agentMessage/delta',params:{threadId:'t',turnId:'a',itemId:'i',delta:'done'}});
   send({method:'turn/completed',params:{threadId:'t',turn:{id:'a',status:'completed'}}});
  }
 });
 await runWorkspaceWriteTurn(child,{...options,onCommandComplete:item=>commands.push(item)});
 assert.equal(commands.length,1);assert.equal(commands[0].exitCode,1);
});

test('Windows sandbox restores only SystemRoot without inheriting credentials',()=>{
 const source={sYsTeMrOoT:'D:\\Windows',ACCESS_TOKEN:'secret',OPENAI_API_KEY:'paid',PATH:'arbitrary',NODE_OPTIONS:'--require malicious'};
 const config=sandboxConfig('workspace-write','win32',source);
 assert.ok(config.includes('inherit = "none"'));
 assert.ok(config.includes('[shell_environment_policy.set]\nSystemRoot = '+JSON.stringify(source.sYsTeMrOoT)+'\n[features]'));
 assert.ok(config.includes('sandbox = "unelevated"'));
 assert.ok(!config.includes('secret')&&!config.includes('paid')&&!config.includes('malicious')&&!config.includes('arbitrary'));
 assert.ok(sandboxConfig('read-only','win32',source).includes('sandbox_mode = "read-only"'));
 assert.ok(!sandboxConfig('workspace-write','linux',source).includes('[shell_environment_policy.set]'));
 assert.throws(()=>sandboxConfig('workspace-write','win32',{}),/SystemRoot is missing/);
});

test('persistent turn closes stdin and waits for clean process exit; resume preserves identity',async()=>{
 for(const resumeThreadId of [undefined,'saved']){
  let finished=false,opened;
  const child=fakeServer((msg,send)=>{
   if(msg.id===0)send({id:0,result:{}});
   if(msg.id===1){
    assert.equal(msg.method,resumeThreadId?'thread/resume':'thread/start');
    assert.equal(msg.params.modelProvider,'openai_chatgpt_plan');
    assert.equal(msg.params.sandbox,'read-only');
    if(resumeThreadId){assert.equal(msg.params.threadId,'saved');assert.equal(msg.params.excludeTurns,true);}
    else assert.equal(msg.params.ephemeral,false);
    send({id:1,result:{thread:{id:'saved',ephemeral:false},model:options.model,modelProvider:'openai_chatgpt_plan',approvalPolicy:'on-request',sandbox:{type:'readOnly',networkAccess:false}}});
   }
   if(msg.id===2){send({id:2,result:{turn:{id:'a'}}});send({method:'item/agentMessage/delta',params:{threadId:'saved',turnId:'a',itemId:'i',delta:'OK'}});send({method:'turn/completed',params:{threadId:'saved',turn:{id:'a',status:'completed'}}});}
  });
  child.stdin.on('finish',()=>setImmediate(()=>{assert.equal(finished,false);child.emit('exit',0,null);child.stdout.end();}));
  assert.equal(await runWorkspaceWriteTurn(child,{...options,persistent:true,sandbox:'read-only',resumeThreadId,onThread:id=>{opened=id;}}),'OK');
  finished=true;
  assert.equal(opened,'saved');assert.equal(child.killed,undefined);
 }
});
test('resume refuses a different or ephemeral thread before sending user input',async()=>{
 for(const thread of [{id:'different',ephemeral:false},{id:'saved',ephemeral:true}]){
  const child=fakeServer((msg,send)=>{
   if(msg.id===0)send({id:0,result:{}});
   if(msg.id===1)send({id:1,result:{thread,model:options.model,modelProvider:'openai_chatgpt_plan',approvalPolicy:'on-request',sandbox:{type:'readOnly',networkAccess:false}}});
   assert.notEqual(msg.id,2);
  });
  await assert.rejects(runWorkspaceWriteTurn(child,{...options,persistent:true,sandbox:'read-only',resumeThreadId:'saved'}),/different thread|persistent thread/);
 }
});
test('conversation proof sends witness once and requires exact recall',async()=>{
 const marker='random-conversation-witness';let count=0,saved=false;
 const run=async params=>{
  count++;assert.equal(params.persistent,true);
  if(count===1){assert.ok(params.prompt.includes(marker));params.onThread('stored-id');return 'ACK';}
  assert.equal(saved,true);assert.equal(params.resumeThreadId,'stored-id');assert.ok(!params.prompt.includes(marker));return marker;
 };
 await proveThreadResume(run,marker,()=>{saved=true;});assert.equal(count,2);
 await assert.rejects(proveThreadResume(async params=>{if(params.onThread){params.onThread('stored-id');return 'ACK';}return 'wrong';},marker),/did not recall/);
});

test('approval decisions are scoped to active turn and unknown requests fail closed',async()=>{
 const decisions=[];let called=0;
 const child=fakeServer((msg,send)=>{
  start(msg,send);
  if(msg.id===2){
   send({id:2,result:{turn:{id:'a'}}});
   send({id:'other',method:'item/commandExecution/requestApproval',params:{threadId:'t',turnId:'wrong'}});
   send({id:'unknown',method:'item/permissions/requestApproval',params:{threadId:'t',turnId:'a'}});
   send({id:'ours',method:'item/fileChange/requestApproval',params:{threadId:'t',turnId:'a'}});
  }
  if(['other','unknown','ours'].includes(msg.id)){
   decisions.push(msg.result?.decision??msg.error?.code);
   if(decisions.length===3){
    send({method:'item/agentMessage/delta',params:{threadId:'t',turnId:'a',itemId:'i',delta:'done'}});
    send({method:'turn/completed',params:{threadId:'t',turn:{id:'a',status:'completed'}}});
   }
  }
 });
 await runWorkspaceWriteTurn(child,{...options,onApproval:()=>{called++;return {decision:'accept'};}});
 assert.deepEqual(decisions,['decline',-32601,'accept']);assert.equal(called,1);
});
test('controls proof requires matched denial, unchanged file and interrupted live command',async()=>{
 const marker='random-control-witness';
 let calls=0;
 const run=async params=>{
  calls++;
  if(calls===1){
   assert.equal(params.onApproval('item/fileChange/requestApproval',{itemId:'f'}).decision,'decline');
   params.onItemComplete({id:'f',status:'declined'});return 'declined';
  }
  params.onCommandOutput('c','OMNIA_INTERRUPT:'+marker);
  assert.equal(params.signal.aborted,true);
  throw Error('Codex operation cancelled; the active turn was interrupted cleanly.');
 };
 await proveControls(run,{marker,readWitness:async()=>marker+'\n'});
 assert.equal(calls,2);
 await assert.rejects(proveControls(async()=> 'unverified',{marker,readWitness:async()=>marker+'\n'}),/Missing matching live approval/);
 await assert.rejects(proveControls(async params=>{
  params.onApproval('item/fileChange/requestApproval',{itemId:'f'});params.onItemComplete({id:'f',status:'declined'});
 },{marker,readWitness:async()=> 'CHANGED'}),/changed the protected fixture/);
});
test('live command output can trigger interrupt immediately',async()=>{
 const controller=new AbortController(),chunks=[];
 const child=fakeServer((msg,send)=>{
  start(msg,send);
  if(msg.id===2){
   send({id:2,result:{turn:{id:'a'}}});
   for(const delta of ['wit','ness'])send({method:'item/commandExecution/outputDelta',params:{threadId:'t',turnId:'a',itemId:'c',delta}});
  }
  if(msg.id===3){send({id:3,result:{}});send({method:'turn/completed',params:{threadId:'t',turn:{id:'a',status:'interrupted'}}});}
 });
 await assert.rejects(runWorkspaceWriteTurn(child,{...options,signal:controller.signal,onCommandOutput:(id,output)=>{chunks.push(output);if(output==='witness')controller.abort();}}),/interrupted cleanly/);
 assert.deepEqual(chunks,['wit','witness']);
});

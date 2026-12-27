import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {createInterface} from 'node:readline';
import {childEnvironment,sandboxConfig,validateCodexRequest,documentPrompt,runCodexTurn,CODEX_REPOSITORY_TOOLS} from '../scripts/codex-document-engine.mjs';

const model='gpt-6.2-sol',options={model,cwd:'/fixture',prompt:'hello',effort:'low',timeoutMs:1000};
const profile={accessToken:'token',scopes:['chatgpt.tokens.use.direct']};
const body={action:'chat',engine:'codex',billing:'subscription',images:[],files:[]};
function fakeServer(handle){
 const child=new EventEmitter();child.stdin=new PassThrough();child.stdout=new PassThrough();child.stderr=new PassThrough();
 child.kill=()=>{child.killed=true;child.stdout.end();};
 const input=createInterface({input:child.stdin});
 const send=value=>child.stdout.write(JSON.stringify(value)+'\n');
 input.on('line',line=>handle(JSON.parse(line),send));
 return child;
}
function start(msg,send,overrides={}){
 if(msg.id===0){assert.equal(msg.params.clientInfo.name,'Omnia');send({id:0,result:{}});}
 if(msg.id===1){
  assert.deepEqual(msg.params,{model,modelProvider:'openai_chatgpt_plan',cwd:'/fixture',approvalPolicy:'on-request'});
  send({id:1,result:{thread:{id:'t'},model,modelProvider:'openai_chatgpt_plan',approvalPolicy:'on-request',activePermissionProfile:{id:'omnia_read'},...overrides}});
 }
 if(msg.id===2){assert.equal(msg.params.effort,'low');assert.equal(msg.params.input[0].text,'hello');assert.equal(msg.params.permissions,undefined);assert.equal(msg.params.permissionProfile,undefined);assert.equal(msg.params.sandboxPolicy,undefined);send({id:2,result:{turn:{id:'a'}}});}
}
const event=(method,params={})=>({method,params:{threadId:'t',turnId:'a',...params}});
const completed=status=>({method:'turn/completed',params:{threadId:'t',turn:{id:'a',status}}});

test('direct engine remains default; Codex requires subscription text and no paid fallback',()=>{
 assert.equal(validateCodexRequest({action:'chat'},profile),false);
 assert.equal(validateCodexRequest({...body,engine:'direct'},profile),false);
 assert.equal(validateCodexRequest(body,profile),true);
 for(const patch of [{engine:'unknown'},{action:'estimate'},{billing:'api'},{images:['x']},{files:['x']},{githubScope:{}},{webSearch:true},{workspaceTools:true},{reasoningSummary:true},{maxEstimatedCost:1},{maxOutput:1},{cacheMode:'marked'}])assert.throws(()=>validateCodexRequest({...body,...patch},profile),/subscription text chat only/);
 assert.throws(()=>validateCodexRequest(body,{...profile,provider:'api'}));
 assert.throws(()=>validateCodexRequest(body,{...profile,scopes:[]}));
});

test('ordered bounded transcript stays data and provider credentials stay outside the command environment',()=>{
 const messages=[{role:'user',content:'[linked] source'},{role:'assistant',content:'prior answer'},{role:'user',content:'next question'}];
 const prompt=documentPrompt(messages);assert.deepEqual(JSON.parse(prompt.slice(prompt.indexOf('\n')+1)),messages);
 assert.throws(()=>documentPrompt([{role:'user',content:[{type:'input_image'}]}]));
 assert.deepEqual(childEnvironment({Path:'bin',OPENAI_API_KEY:'paid',CODEX_HOME:'old',ACCESS_TOKEN:'old',GH_TOKEN:'git'},'isolated','new'),{Path:'bin',CODEX_HOME:'isolated',ACCESS_TOKEN:'new'});
 const cfg=sandboxConfig('win32',{SYSTEMROOT:'C:\\Windows'},{root:'C:\\snapshot',readableRoots:['C:\\snapshot','C:\\deps']});
 for(const setting of ['default_permissions = "omnia_read"','[permissions.omnia_read]','extends = ":read-only"','[permissions.omnia_read.workspace_roots]','"C:\\\\snapshot" = true','"C:\\\\deps" = true','[agents]','enabled = false','inherit = "none"','web_search = false'])assert.ok(cfg.includes(setting),setting);
 assert.doesNotMatch(cfg,/^(goals|hooks|skill_mcp_dependency_install) =/m);
 assert.doesNotMatch(cfg,/permissions\\.omnia_read\\.filesystem/);
 assert.doesNotMatch(cfg,/sandbox_mode\s*=/);
 assert.match(cfg,/SystemRoot = "C:/);
});

test('streams only active turn, does not duplicate completed items, declines escalations',async()=>{
 const deltas=[];let declined=false;
 const child=fakeServer((msg,send)=>{
  start(msg,send);
  if(msg.id===2)send({id:'approval',method:'item/commandExecution/requestApproval',params:{threadId:'t',turnId:'a'}});
  if(msg.id==='approval'){
   declined=msg.result.decision==='decline';
   send(event('item/agentMessage/delta',{turnId:'unrelated',delta:'ignored'}));
   send(event('item/agentMessage/delta',{itemId:'first',delta:'he'}));
   send(event('item/agentMessage/delta',{itemId:'first',delta:'llo'}));
   send(event('item/completed',{item:{id:'first',type:'agentMessage',text:'hello'}}));
   send(completed('completed'));
  }
 });
 assert.equal(await runCodexTurn(child,{...options,onDelta:d=>deltas.push(d)}),'hello');
 assert.deepEqual(deltas,['he','llo']);assert.equal(declined,true);assert.equal(child.killed,true);
});
test('refuses unexpected provider, model, approval or permission profile before sending the prompt',async()=>{
 for(const bad of [{modelProvider:'openai'},{model:'other'},{approvalPolicy:'never'},{activePermissionProfile:{id:'workspace_write'}},{activePermissionProfile:null}]){
  const child=fakeServer((msg,send)=>{assert.notEqual(msg.id,2);start(msg,send,bad);});
  await assert.rejects(runCodexTurn(child,options),/did not confirm/);
 }
});
test('stop interrupts live turn, waits for completion and never succeeds',async()=>{
 const controller=new AbortController();let interrupted=false;
 const child=fakeServer((msg,send)=>{
  start(msg,send);
  if(msg.id===2)setImmediate(()=>controller.abort());
  if(msg.id===3){assert.equal(msg.method,'turn/interrupt');assert.deepEqual(msg.params,{threadId:'t',turnId:'a'});interrupted=true;send(completed('interrupted'));}
 });
 await assert.rejects(runCodexTurn(child,{...options,signal:controller.signal}),/interrupted/);assert.ok(interrupted);assert.ok(child.killed);
});
test('pre-aborted, failed, unexpected tool and timed-out turns all fail closed',async()=>{
 const controller=new AbortController();controller.abort();
 const first=fakeServer(()=>assert.fail('cancelled request sent RPC'));
 await assert.rejects(runCodexTurn(first,{...options,signal:controller.signal}),/interrupted/);
 for(const notification of [completed('failed'),event('item/started',{item:{type:'commandExecution'}})]){
  const child=fakeServer((msg,send)=>{start(msg,send);if(msg.id===2)send(notification);});
  await assert.rejects(runCodexTurn(child,options),/could not complete/);assert.ok(child.killed);
 }
 const child=fakeServer(()=>{});
 await assert.rejects(runCodexTurn(child,{...options,timeoutMs:15}),/timed out/);assert.ok(child.killed);
});

test('repository tools use experimental app-server RPC with scoped requests, no built-in command access',async()=>{
 const calls=[],statuses=[];
 const child=fakeServer((msg,send)=>{
  if(msg.id===0){assert.equal(msg.params.capabilities.experimentalApi,true);send({id:0,result:{}});}
  if(msg.id===1){assert.equal(msg.params.permissions,undefined);assert.equal(msg.params.cwd,'/fixture');assert.deepEqual(msg.params.dynamicTools.map(t=>t.name),['omnia_list_repository','omnia_read_repository_file','omnia_read_pending_edit','omnia_propose_repository_edit']);send({id:1,result:{thread:{id:'t'},model,modelProvider:'openai_chatgpt_plan',approvalPolicy:'on-request',activePermissionProfile:{id:'omnia_read'}}});}
  if(msg.id===2){
   send({id:2,result:{turn:{id:'a'}}});
   send({id:'wrong',method:'item/tool/call',params:{threadId:'t',turnId:'other',tool:'omnia_list_repository',arguments:{prefix:'',offset:0}}});
   send({id:'unknown',method:'item/tool/call',params:{threadId:'t',turnId:'a',tool:'run_command',arguments:{}}});
   send(event('item/started',{item:{type:'dynamicToolCall',tool:'omnia_read_repository_file'}}));
   send({id:'read',method:'item/tool/call',params:{threadId:'t',turnId:'a',tool:'omnia_read_repository_file',arguments:{path:'package.json',start_line:1,line_count:5}}});
  }
  if(msg.id==='wrong'||msg.id==='unknown')assert.equal(msg.error.code,-32601);
  if(msg.id==='read'){
   assert.deepEqual(msg.result,{success:true,contentItems:[{type:'inputText',text:'{"text":"repo witness"}'}]});
   send(event('item/completed',{item:{type:'dynamicToolCall',tool:'omnia_read_repository_file'}}));
   send(event('item/agentMessage/delta',{itemId:'i',delta:'repo witness'}));send(completed('completed'));
  }
 });
 const result=await runCodexTurn(child,{...options,repositoryTool:async(name,args)=>{calls.push({name,args});return {text:'repo witness'};},onToolStatus:status=>statuses.push(status)});
 assert.equal(result,'repo witness');assert.equal(calls.length,1);assert.equal(calls[0].args.path,'package.json');assert.deepEqual(statuses.map(s=>s.status),['running','completed']);
 assert.match(documentPrompt([{role:'user',content:'inspect'}],true),/omnia_read_repository_file/);
 assert.match(documentPrompt([{role:'user',content:'run tests'}],true),/read-only snapshot/);
 assert.throws(()=>validateCodexRequest({...body,engine:'direct',codexRepository:'id'},profile),/subscription text chat only/);
});


test('native shell is confined to a read-only repository snapshot',async()=>{
 const child=fakeServer((msg,send)=>{
  start(msg,send);
  if(msg.id===2){
   send({id:2,result:{turn:{id:'a'}}});
   send(event('item/started',{item:{type:'commandExecution',cwd:'/snapshot',command:['npm','test']}}));
   send(event('item/completed',{item:{type:'commandExecution',cwd:'/snapshot',command:['npm','test'],status:'completed',exitCode:0}}));
   send(event('item/agentMessage/delta',{itemId:'shell',delta:'All tests passed.'}));
   send(completed('completed'));
  }
 });
 const result=await runCodexTurn(child,{...options,sandboxWorkspace:{root:'/snapshot',readableRoots:['/snapshot','/snapshot/node_modules']}});
 assert.equal(result,'All tests passed.');
});

test('Codex startup and RPC failures expose sanitized diagnostics',async()=>{
 const child=fakeServer((msg,send)=>{if(msg.id===0)setImmediate(()=>send({id:0,error:{code:-32000,message:'Unsupported model for this subscription'}}));});
 const pending=runCodexTurn(child,options);
 child.stderr.write('ACCESS_TOKEN=secret-value\nCLI startup diagnostic');
 await assert.rejects(pending,error=>{
  assert.match(error.message,/Unsupported model for this subscription/);
  assert.match(error.message,/CLI startup diagnostic/);
  assert.doesNotMatch(error.message,/secret-value/);
  return true;
 });
});

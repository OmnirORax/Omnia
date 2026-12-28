import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {createInterface} from 'node:readline';
import {childEnvironment,sandboxConfig,validateCodexRequest,documentPrompt,runCodexTurn,runProjectCheck,CODEX_REPOSITORY_TOOLS} from '../scripts/codex-document-engine.mjs';

import {CODEX_GITHUB_TOOLS,codexGithubTools} from '../scripts/github-chat-tools.mjs';

const model='gpt-6.2-sol',options={model,cwd:'/fixture',prompt:'hello',effort:'low',timeoutMs:1000};
const profile={accessToken:'token',scopes:['chatgpt.tokens.use.direct']};
const body={action:'chat',engine:'codex',billing:'subscription',images:[],files:[]};
function fakeServer(handle){
 const child=new EventEmitter();child.stdin=new PassThrough();child.stdout=new PassThrough();
 child.kill=()=>{child.killed=true;child.stdout.end();};
 const input=createInterface({input:child.stdin});
 const send=value=>child.stdout.write(JSON.stringify(value)+'\n');
 input.on('line',line=>handle(JSON.parse(line),send));
 return child;
}
function start(msg,send,overrides={}){
 if(msg.id===0){assert.equal(msg.params.clientInfo.name,'Omnia');send({id:0,result:{}});}
 if(msg.id===1){
  assert.deepEqual(msg.params,{model,modelProvider:'openai_chatgpt_plan',cwd:'/fixture',sandbox:'read-only',approvalPolicy:'on-request',ephemeral:true});
  send({id:1,result:{thread:{id:'t'},model,modelProvider:'openai_chatgpt_plan',approvalPolicy:'on-request',sandbox:{type:'readOnly',networkAccess:false},...overrides}});
 }
 if(msg.id===2){assert.equal(msg.params.effort,'low');assert.equal(msg.params.input[0].text,'hello');send({id:2,result:{turn:{id:'a'}}});}
}
const event=(method,params={})=>({method,params:{threadId:'t',turnId:'a',...params}});
const completed=status=>({method:'turn/completed',params:{threadId:'t',turn:{id:'a',status}}});

test('direct engine remains default; Codex requires subscription text and no paid fallback',()=>{
 assert.equal(validateCodexRequest({action:'chat'},profile),false);
 assert.equal(validateCodexRequest({...body,engine:'direct'},profile),false);
 assert.equal(validateCodexRequest(body,profile),true);
 assert.equal(validateCodexRequest({...body,githubScope:{repository:'owner/project',ref:'main'}},profile),true);
 assert.throws(()=>validateCodexRequest({...body,githubScope:{repository:'owner/project'},codexRepository:'id'},profile),/subscription text chat only/);
 for(const patch of [{engine:'unknown'},{action:'estimate'},{billing:'api'},{images:['x']},{files:['x']},{githubScope:{}},{webSearch:true},{workspaceTools:true},{reasoningSummary:true},{maxEstimatedCost:1},{maxOutput:1},{cacheMode:'marked'}])assert.throws(()=>validateCodexRequest({...body,...patch},profile),/subscription text chat only/);
 assert.throws(()=>validateCodexRequest(body,{...profile,provider:'api'}));
 assert.throws(()=>validateCodexRequest(body,{...profile,scopes:[]}));
});

test('ordered bounded transcript stays data and provider credentials stay outside the command environment',()=>{
 const messages=[{role:'user',content:'[linked] source'},{role:'assistant',content:'prior answer'},{role:'user',content:'next question'}];
 const prompt=documentPrompt(messages);assert.deepEqual(JSON.parse(prompt.slice(prompt.indexOf('\n')+1)),messages);
 assert.throws(()=>documentPrompt([{role:'user',content:[{type:'input_image'}]}]));
 assert.deepEqual(childEnvironment({Path:'bin',OPENAI_API_KEY:'paid',CODEX_HOME:'old',ACCESS_TOKEN:'old',GH_TOKEN:'git'},'isolated','new'),{Path:'bin',CODEX_HOME:'isolated',ACCESS_TOKEN:'new'});
 const cfg=sandboxConfig('win32',{SYSTEMROOT:'C:\\Windows'});
 for(const setting of ['sandbox_mode = "read-only"','shell_tool = false','view_image = false','multi_agent = false','inherit = "none"','web_search = "disabled"','apps = false','plugins = false'])assert.ok(cfg.includes(setting),setting);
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
test('refuses unexpected provider, model, approval or sandbox before sending the prompt',async()=>{
 for(const bad of [{modelProvider:'openai'},{model:'other'},{approvalPolicy:'never'},{sandbox:{type:'workspaceWrite'}},{sandbox:{type:'readOnly',networkAccess:true}}]){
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
  if(msg.id===1){assert.equal(msg.params.sandbox,'read-only');assert.equal(msg.params.cwd,'/fixture');assert.deepEqual(msg.params.dynamicTools.map(t=>t.name),['omnia_list_repository','omnia_read_repository_file','omnia_read_pending_edit','omnia_propose_repository_edit','omnia_run_project_check']);send({id:1,result:{thread:{id:'t'},model,modelProvider:'openai_chatgpt_plan',approvalPolicy:'on-request',sandbox:{type:'readOnly'}}});}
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
 assert.match(documentPrompt([{role:'user',content:'run tests'}],true),/omnia_run_project_check/);
 assert.throws(()=>validateCodexRequest({...body,engine:'direct',codexRepository:'id'},profile),/subscription text chat only/);
});

test('Codex project-check tool exposes only bounded tests and typecheck operations',async()=>{
 assert.deepEqual(CODEX_REPOSITORY_TOOLS.map(tool=>tool.name),['omnia_list_repository','omnia_read_repository_file','omnia_read_pending_edit','omnia_propose_repository_edit','omnia_run_project_check']);
 const {mkdtemp,mkdir,writeFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');const {join}=await import('node:path');
 const root=await mkdtemp(join(tmpdir(),'omnia-project-check-'));
 try{
  await mkdir(join(root,'tests'));
  await writeFile(join(root,'tests','sample.test.mjs'),"import test from 'node:test';import assert from 'node:assert/strict';test('fixture passes',()=>assert.equal(2+2,4));");
  const result=await runProjectCheck({root},{check:'tests'});
  assert.equal(result.exitCode,0);assert.match(result.stdout,/pass 1/);assert.equal(result.check,'tests');
  assert.deepEqual(await runProjectCheck({root},{check:'npm test'}),{error:'Choose tests or typecheck.'});
  assert.deepEqual(await runProjectCheck({root},{check:'tests',command:'whoami'}),{error:'Choose tests or typecheck.'});
 }finally{await rm(root,{recursive:true,force:true});}
});


test('GitHub mode registers only the existing remote tools, reads pinned files and prepares review without writing',async()=>{
 const sha='a'.repeat(40),scope={repository:'owner/project',ref:'main',sha},requests=[],proposals=[],statuses=[];
 const dispatch=codexGithubTools(scope,async endpoint=>{
  requests.push(endpoint);
  return {type:'file',encoding:'base64',sha:'b'.repeat(40),content:Buffer.from('original\n').toString('base64')};
 },undefined,proposal=>proposals.push(proposal));
 const call=(send,id,tool,args)=>send({id,method:'item/tool/call',params:{threadId:'t',turnId:'a',tool,arguments:args}});
 const child=fakeServer((msg,send)=>{
  if(msg.id===0){assert.equal(msg.params.capabilities.experimentalApi,true);send({id:0,result:{}});}
  if(msg.id===1){assert.deepEqual(msg.params.dynamicTools,CODEX_GITHUB_TOOLS);assert.equal(msg.params.sandbox,'read-only');send({id:1,result:{thread:{id:'t'},model,modelProvider:'openai_chatgpt_plan',approvalPolicy:'on-request',sandbox:{type:'readOnly'}}});}
  if(msg.id===2){
   send({id:2,result:{turn:{id:'a'}}});
   call(send,'local','omnia_list_repository',{prefix:'',offset:0});
   call(send,'shell','run_command',{command:'git status'});
   call(send,'read','read_github_repository',{path:'README.md',start_line:1,line_count:2});
  }
  if(msg.id==='local'||msg.id==='shell')assert.equal(msg.error.code,-32601);
  if(msg.id==='read'){
   assert.equal(JSON.parse(msg.result.contentItems[0].text).text,'original\n');
   call(send,'wrong-scope','read_github_repository',{path:'README.md',start_line:1,line_count:2,repository:'other/repo'});
  }
  if(msg.id==='wrong-scope'){
   assert.equal(msg.result.success,false);
   call(send,'proposal','propose_github_edit',{files:[{path:'README.md',content:'changed\n'},{path:'docs/SIMULATION_MODE.md',content:'changed too\n'}],summary:'Change README'});
  }
  if(msg.id==='proposal'){
   assert.deepEqual(JSON.parse(msg.result.contentItems[0].text),{prepared:true,paths:['README.md','docs/SIMULATION_MODE.md'],summary:'Change README',sha});
   send(event('item/agentMessage/delta',{itemId:'i',delta:'Ready for review'}));send(completed('completed'));
  }
 });
 assert.equal(await runCodexTurn(child,{...options,repositoryTool:dispatch,toolDefinitions:CODEX_GITHUB_TOOLS,onToolStatus:s=>statuses.push(s)}),'Ready for review');
 assert.deepEqual(requests,[...Array(2).fill('/repos/owner/project/contents/README.md?ref='+sha),'/repos/owner/project/contents/docs/SIMULATION_MODE.md?ref='+sha]);
 assert.equal(proposals.length,1);assert.equal(proposals[0].files[0].original,'original\n');assert.equal(proposals[0].files[0].proposed,'changed\n');assert.equal(proposals[0].baseSha,sha);
 assert.deepEqual(statuses.filter(s=>s.status==='running').map(s=>s.name),['read_github_repository','read_github_repository','propose_github_edit']);
 assert.match(documentPrompt([{role:'user',content:'inspect'}],false,true),/read_github_repository and propose_github_edit/);
 assert.match(documentPrompt([{role:'user',content:'edit README.md'}],false,true),/MUST call read_github_repository/);
 assert.match(documentPrompt([{role:'user',content:'edit README.md'}],false,true),/Do not answer with a Markdown diff/);
 assert.match(documentPrompt([{role:'user',content:'edit README.md and docs/SIMULATION_MODE.md'}],false,true),/include every one in that same batch/);
 assert.doesNotMatch(documentPrompt([{role:'user',content:'inspect'}],false,true),/omnia_run_project_check/);
 assert.ok((await dispatch('propose_github_edit',{files:[{path:'README.md',content:'another'}],summary:'second'})).error);
});

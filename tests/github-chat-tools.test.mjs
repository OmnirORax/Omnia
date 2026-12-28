import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveGithubScope,readGithubRepository,proposeGithubEdit,validGithubScope,proposeGithubBatch,approveGithubBatch} from '../scripts/github-chat-tools.mjs';
import {infer} from '../scripts/chatgpt-local.mjs';
const sha='a'.repeat(40),scope={repository:'owner/project',ref:'feature/branch',sha};
const args=(path,start_line=1,line_count=2)=>JSON.stringify({path,start_line,line_count});
test('GitHub scope resolves a user-selected revision and rejects malformed repository identifiers',async()=>{
 const paths=[];
 const result=await resolveGithubScope({repository:'owner/project',ref:'feature/branch'},undefined,async path=>{paths.push(path);return paths.length===1?{default_branch:'main'}:{sha};});
 assert.deepEqual(result,scope);
 assert.deepEqual(paths,['/repos/owner/project','/repos/owner/project/commits/feature%2Fbranch']);
 for(const repository of ['https://github.com/owner/project','owner/../project','owner/..','owner/project?x=1'])assert.equal(validGithubScope({repository}),false);
 assert.equal(validGithubScope({repository:'owner/project',ref:'../main'}),false);
});
test('GitHub tool reads bounded UTF-8 data from the pinned repository and cannot choose another scope',async()=>{
 let path;
 const result=await readGithubRepository(scope,args('src/my file.ts',2),undefined,async endpoint=>{path=endpoint;return {type:'file',encoding:'base64',content:Buffer.from('first\nsecond\nthird\nfourth').toString('base64')};});
 assert.equal(path,'/repos/owner/project/contents/src/my%20file.ts?ref='+sha);
 assert.equal(result.text,'second\nthird');assert.equal(result.truncated,true);
 for(const raw of [args('../secret'),args('src/../../secret'),args('/absolute'),args('path\\secret'),args('secret',0),args('secret',1,201),JSON.stringify({path:'x',repository:'other/repo',start_line:1,line_count:1})])assert.ok((await readGithubRepository(scope,raw,undefined,()=>assert.fail())).error);
 const dir=await readGithubRepository(scope,args(''),undefined,async()=>Array.from({length:101},(_,i)=>({name:'file'+i,type:'file',download_url:'private'})));
 assert.equal(dir.entries.length,100);assert.equal(dir.truncated,true);assert.equal(dir.entries[0].download_url,undefined);
});
test('the existing bounded inference loop executes only explicitly enabled GitHub tools',async()=>{
 const api={provider:'api',apiKey:'sk-synthetic-key'},paths=[],statuses=[];let calls=0;
 function event(data){return new Response('data: '+JSON.stringify(data)+'\n\n',{headers:{'content-type':'text/event-stream'}});}
 const result=await infer(api,'gpt-6.2-sol','read code',()=>{},async(_url,req)=>{
  const body=JSON.parse(req.body);assert.deepEqual(body.tools.map(t=>t.name),['read_github_repository','propose_github_edit']);
  if(++calls===1)return event({type:'response.completed',response:{output:[{type:'function_call',name:'read_github_repository',call_id:'1',arguments:args('README.md')}]}});
  assert.deepEqual(JSON.parse(body.input.find(i=>i.type==='function_call_output').output),{text:'hello'});
  return new Response('data: '+JSON.stringify({type:'response.output_text.delta',delta:'Done'})+'\n\ndata: '+JSON.stringify({type:'response.completed',response:{output:[]}})+'\n\n',{headers:{'content-type':'text/event-stream'}});
 },undefined,undefined,undefined,undefined,undefined,undefined,{githubScope:scope,githubRead:async(sc,raw)=>{assert.deepEqual(sc,scope);paths.push(JSON.parse(raw).path);return {text:'hello'};},onToolStatus:value=>statuses.push(value)});
 assert.equal(result,'Done');assert.deepEqual(paths,['README.md']);assert.deepEqual(statuses.map(s=>s.status),['running','completed']);
 await assert.rejects(infer({provider:'subscription',accessToken:'token',scopes:['chatgpt.tokens.use.direct']},'unsupported-model','hi',()=>{},()=>assert.fail(),undefined,undefined,undefined,undefined,undefined,undefined,{githubScope:scope}),/GitHub tools are unavailable/);
});

test('ChatGPT subscription supports client-executed GitHub function tools through additional_tools',async()=>{
 const subscription={provider:'subscription',accessToken:'subscription-token',scopes:['chatgpt.tokens.use.direct']};
 const scope={repository:'owner/project',ref:'main',sha:'a'.repeat(40)};
 let calls=0,secondInput;
 const events=items=>new Response(items.map(item=>'data: '+JSON.stringify(item)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}});
 const result=await infer(subscription,'gpt-6.2-sol','read the README',()=>{},async(_url,req)=>{
  const body=JSON.parse(req.body);
  assert.equal(body.store,false);assert.equal(body.stream,true);
  assert.equal(body.tools,undefined);
  assert.equal(body.tool_choice,undefined);
  if(++calls===1){
   const declaration=body.input.find(item=>item.type==='additional_tools');
   assert.equal(declaration.role,'developer');
   assert.deepEqual(declaration.tools.map(tool=>tool.name),['read_github_repository','propose_github_edit']);
   return events([{type:'response.completed',response:{output:[{type:'function_call',name:'read_github_repository',call_id:'sub-call-1',arguments:args('README.md')}]}}]);
  }
  secondInput=body.input;
  return events([{type:'response.output_text.delta',delta:'Read it.'},{type:'response.completed',response:{output:[]}}]);
 },undefined,undefined,undefined,undefined,undefined,undefined,{githubScope:scope,githubRead:async(sc,raw)=>{assert.deepEqual(sc,scope);assert.equal(JSON.parse(raw).path,'README.md');return {text:'subscription tool result'};}});
 assert.equal(result,'Read it.');assert.equal(calls,2);
 assert.ok(secondInput.some(item=>item.type==='additional_tools'));
 assert.ok(secondInput.some(item=>item.type==='function_call_output'&&item.call_id==='sub-call-1'));
});

test('GitHub edit proposals are pinned, bounded, and never write repository content',async()=>{
 const original='one\\ntwo\\n';
 let endpoint;
 const proposal=await proposeGithubEdit(scope,JSON.stringify({path:'src/file.ts',content:'one\\nchanged\\n',summary:'Update the value'}),undefined,async path=>{endpoint=path;return {type:'file',encoding:'base64',content:Buffer.from(original).toString('base64')};});
 assert.equal(endpoint,'/repos/owner/project/contents/src/file.ts?ref='+sha);
 assert.deepEqual({type:proposal.type,path:proposal.path,summary:proposal.summary,original:proposal.original,proposed:proposal.proposed},{type:'github_edit_proposal',path:'src/file.ts',summary:'Update the value',original,proposed:'one\\nchanged\\n'});
 for(const raw of [JSON.stringify({path:'../secret',content:'x',summary:'x'}),JSON.stringify({path:'x',content:'x',summary:''}),JSON.stringify({path:'x',content:'x',summary:'x',branch:'main'})])assert.ok((await proposeGithubEdit(scope,raw,undefined,()=>assert.fail())).error);
 assert.ok((await proposeGithubEdit(scope,JSON.stringify({path:'src/file.ts',content:original,summary:'No change'}),undefined,async()=>({type:'file',encoding:'base64',content:Buffer.from(original).toString('base64')}))).error);
});

test('Codex GitHub batches review all files or none and reject duplicates before reading',async()=>{
 const files=[{path:'README.md',content:'new readme'},{path:'src/run.sh',content:'new script'}];
 const get=async endpoint=>({type:'file',encoding:'base64',sha:'b'.repeat(40),content:Buffer.from('original').toString('base64')});
 const batch=await proposeGithubBatch(scope,{summary:'Both files',files},undefined,get);
 assert.equal(batch.files.length,2);
 assert.deepEqual(batch.files.map(f=>f.path),files.map(f=>f.path));
 assert.ok((await proposeGithubBatch(scope,{summary:'Both',files:[files[0],files[0]]},undefined,()=>assert.fail())).error);
 assert.ok((await proposeGithubBatch(scope,{summary:'Both',files},undefined,endpoint=>endpoint.includes('README')?get(endpoint):Promise.reject(Error('not found')))).error);
});
test('GitHub approval creates one commit preserving file modes, then publishes only the new ref',async()=>{
 const blob='b'.repeat(40),tree='c'.repeat(40),sub='d'.repeat(40),newTree='e'.repeat(40),commit='f'.repeat(40),writes=[];
 const get=async endpoint=>{
  if(endpoint==='/repos/owner/project')return {default_branch:'main'};
  if(endpoint.includes('/commits/feature'))return {sha};
  if(endpoint.includes('/git/commits/'))return {tree:{sha:tree}};
  if(endpoint.endsWith(tree))return {tree:[{path:'README.md',type:'blob',mode:'100644',sha:blob},{path:'src',type:'tree',sha:sub}]};
  if(endpoint.endsWith(sub))return {tree:[{path:'run.sh',type:'blob',mode:'100755',sha:blob}]};
  assert.fail(endpoint);
 };
 const pending={repository:scope.repository,ref:scope.ref,baseSha:sha,summary:'Both files',files:[{path:'README.md',originalSha:blob,proposed:'one'},{path:'src/run.sh',originalSha:blob,proposed:'two'}]};
 const write=async(path,method,body)=>{writes.push({path,method,body});return {sha:path.endsWith('/trees')?newTree:commit};};
 const result=await approveGithubBatch(pending,'omnia/ai-test',undefined,get,write);
 assert.equal(result.commitSha,commit);
 assert.deepEqual(writes.map(w=>w.path.split('/').at(-1)),['trees','commits','refs']);
 assert.deepEqual(writes[0].body,{base_tree:tree,tree:[{path:'README.md',type:'blob',mode:'100644',content:'one'},{path:'src/run.sh',type:'blob',mode:'100755',content:'two'}]});
 assert.deepEqual(writes[1].body.parents,[sha]);
 assert.deepEqual(writes[2].body,{ref:'refs/heads/omnia/ai-test',sha:commit});
 await assert.rejects(approveGithubBatch({...pending,baseSha:commit},'omnia/ai-test',undefined,get,()=>assert.fail()),/branch changed/);
 await assert.rejects(approveGithubBatch(pending,'omnia/ai-test',undefined,get,(path)=>{assert.ok(!path.endsWith('/refs'));throw Error('write failed');}),/write failed/);
 await assert.rejects(approveGithubBatch({...pending,files:[{...pending.files[0],originalSha:commit}]},'omnia/ai-test',undefined,get,()=>assert.fail()),/file changed/);
});

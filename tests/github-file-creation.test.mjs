import test from 'node:test';
import assert from 'node:assert/strict';
import {proposeGithubBatch,approveGithubBatch,codexGithubTools} from '../scripts/github-chat-tools.mjs';

const sha='a'.repeat(40),blob='b'.repeat(40),root='c'.repeat(40),dir='d'.repeat(40),nextTree='e'.repeat(40),commit='f'.repeat(40);
const scope={repository:'owner/project',ref:'main',sha};
const prefix='/repos/owner/project';
function fixture({head=sha,truncated=false}={}){
 const reads=[],writes=[];
 const get=async path=>{
  reads.push(path);
  if(path===prefix)return {default_branch:'main'};
  if(path===prefix+'/commits/main')return {sha:head};
  if(path===prefix+'/git/commits/'+sha)return {tree:{sha:root}};
  if(path===prefix+'/git/trees/'+root)return {truncated,tree:[{path:'README.md',type:'blob',mode:'100755',sha:blob},{path:'src',type:'tree',sha:dir}]};
  if(path===prefix+'/git/trees/'+dir)return {tree:[{path:'exists.txt',type:'blob',mode:'100644',sha:blob}]};
  if(path===prefix+'/contents/README.md?ref='+sha)return {type:'file',encoding:'base64',sha:blob,content:Buffer.from('original').toString('base64')};
  throw Error('unavailable '+path);
 };
 const write=async(path,method,body)=>{writes.push({path,method,body});return {sha:path.endsWith('/trees')?nextTree:commit};};
 return {get,write,reads,writes};
}
const create=(path,content='new text')=>({path,content,operation:'create'});
const batch=files=>({summary:'Review these files',files});

test('one review creates new files including new directories and edits existing files without writing',async()=>{
 const {get,write,reads,writes}=fixture();
 let pending;
 const invoke=codexGithubTools(scope,get,undefined,p=>{pending=p;});
 const result=await invoke('propose_github_edit',batch([create('src/new.txt'),create('fresh/deep/empty.txt',''),{path:'README.md',content:'edited'}]));
 assert.equal(result.prepared,true);
 assert.deepEqual(pending.files.map(f=>[f.path,f.originalSha,f.original,f.proposed]),[['src/new.txt',null,'','new text'],['fresh/deep/empty.txt',null,'',''],['README.md',blob,'original','edited']]);
 assert.equal(writes.length,0);
 assert.equal(reads.filter(p=>p.endsWith('/git/trees/'+root)).length,1);
 await approveGithubBatch(pending,'omnia/ai-test',undefined,get,write);
 assert.deepEqual(writes.map(w=>w.path.split('/').at(-1)),['trees','commits','refs']);
 assert.deepEqual(writes[0].body.tree,[{path:'src/new.txt',mode:'100644',type:'blob',content:'new text'},{path:'fresh/deep/empty.txt',mode:'100644',type:'blob',content:''},{path:'README.md',mode:'100755',type:'blob',content:'edited'}]);
 assert.deepEqual(writes[1].body.parents,[sha]);
 assert.deepEqual(writes[2].body,{ref:'refs/heads/omnia/ai-test',sha:commit});
});
test('new file proposal fails closed for existing paths, file ancestors, missing access, incomplete trees and collisions',async()=>{
 for(const path of ['README.md','src','src/exists.txt','README.md/nested.txt','src/EXISTS.txt']){
  assert.ok((await proposeGithubBatch(scope,batch([create(path)]),undefined,fixture().get)).error,path);
 }
 assert.ok((await proposeGithubBatch(scope,batch([create('new.txt')]),undefined,fixture({truncated:true}).get)).error);
 assert.ok((await proposeGithubBatch(scope,batch([create('new.txt')]),undefined,async()=>{throw Error('403');})).error);
 for(const files of [[create('x'),create('x/y')],[create('x'),create('X')],[create('X/a'),create('x/b')],[create('.git/config')],[create('x','bad\0text')]]){
  assert.ok((await proposeGithubBatch(scope,batch(files),undefined,()=>assert.fail('read before validation'))).error);
 }
 const {get}=fixture();
 assert.ok((await proposeGithubBatch(scope,batch([{path:'new.txt',content:'not an explicit creation'}]),undefined,get)).error);
});
test('approval rejects stale branches or unexpected existing paths before writing anything',async()=>{
 const pending=await proposeGithubBatch(scope,batch([create('src/new.txt')]),undefined,fixture().get);
 await assert.rejects(approveGithubBatch(pending,'omnia/ai-test',undefined,fixture({head:commit}).get,()=>assert.fail()),/branch changed/);
 await assert.rejects(approveGithubBatch({...pending,files:[{...pending.files[0],path:'src/exists.txt'}]},'omnia/ai-test',undefined,fixture().get,()=>assert.fail()),/file changed/);
});

// Local historical-workspace launcher. Install once outside the checked-out tree.
import {promisify} from 'node:util';
import { execFile, execFileSync, spawnSync, fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer as createTCPServer } from 'node:net';
import { randomUUID, createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, openSync, fsyncSync, closeSync, copyFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { localDraftPlugin } from './local-draft-transport.mjs';
import {createDraftBinding} from './classified-draft.ts';

export const MARKER='omnium.dev.compatibility.1';
const SHA=/^[a-f0-9]{40}$/;
const HOST='127.0.0.1', PORT=5174, ORIGIN='http://'+HOST+':'+PORT;
const PREFIX='/__omnium_workspace__/';
const ENTRY='<script type="module" src="/src/main.ts"></script>';
const own=(o,k)=>Object.hasOwn(o,k);
const assert=(condition,message)=>{if(!condition)throw Error(message);};
const id=value=>{assert(typeof value==='string'&&SHA.test(value),'Expected a full Git commit SHA.');return value;};
const clone=value=>JSON.parse(JSON.stringify(value));

export function initialize(revision){
 id(revision);return {version:1,commits:{[revision]:revision},groups:{[revision]:{parent:null}}};
}
export function registerCompatibility(registry,report){
 const previous=id(report.previous),current=id(report.candidate??report.current);
 const compatible=report.outcome===undefined?report.compatible:report.outcome==='compatible'?true:report.outcome==='incompatible'?false:undefined;
 assert(typeof compatible==='boolean','A completed compatibility test must report compatible or incompatible, not an indeterminate outcome.');
 if(report.outcome!==undefined&&report.compatible!==undefined)assert(report.compatible===compatible,'Conflicting compatibility outcomes.');
 assert(own(registry.commits,previous),'Register the previous revision first.');
 const parent=registry.commits[previous],group=compatible?parent:current;
 if(own(registry.commits,current)){
  assert(registry.commits[current]===group,'Existing group assignments cannot be changed automatically.');
  return registry;
 }
 const next=clone(registry);
 if(!compatible){assert(!own(next.groups,group),'Group already exists.');next.groups[group]={parent};}
 next.commits[current]=group;
 return next;
}
export function groupFor(registry,revision){
 id(revision);assert(own(registry.commits,revision),'Unknown revision: register a compatibility result before launching it.');
 return id(registry.commits[revision]);
}
function knownGroup(registry,group){id(group);assert(own(registry.groups,group),'Unknown workspace group.');return group;}
// Account identity belongs to the browser origin, never a workspace group.
// Include the SDK's derived keys (for example the PKCE verifier).
function isWorkspaceStorageKey(key){
 return key!==MARKER&&key!=='omnium.ui.clock-position'&&!key.startsWith('omnia.backend.auth.');
}
export function checkSnapshot(value){
 assert(value&&typeof value==='object'&&!Array.isArray(value),'Invalid workspace snapshot.');
 for(const [key,item] of Object.entries(value)){
  assert(isWorkspaceStorageKey(key),'Invalid workspace storage entry: reserved browser key.');
  assert(typeof item==='string','Invalid workspace storage entry: expected text, received '+(item===null?'null':typeof item)+'.');
 }
 return value;
}
// Save the outgoing group before returning any destination data. A new group
// inherits its registered parent, never whichever historical version happens to be open.
export function prepareTransition(registry,target,request,archives){
 knownGroup(registry,target);
 assert(request&&typeof request==='object','Invalid workspace transition.');
 const marker=request.marker;
 if(marker!==null){
  assert(marker&&typeof marker==='object'&&typeof marker.pending==='boolean','Invalid active workspace marker.');
  knownGroup(registry,marker.group);
  if(!marker.pending)archives.write(marker.group,checkSnapshot(request.data));
  else assert(archives.read(marker.group)!==undefined,'Interrupted transition has no archived destination.');
 }else assert(Object.keys(checkSnapshot(request.data)).length===0,'Testing origin already contains unassigned data; no data was overwritten.');
 const saved=archives.read(target);
 if(saved!==undefined)return checkSnapshot(saved);
 const parent=registry.groups[target].parent;
 const initial=parent===null?{}:archives.read(knownGroup(registry,parent));
 assert(initial!==undefined,'Open and seed the parent compatibility group before opening this new group.');
 archives.write(target,checkSnapshot(initial));
 return initial;
}
export function storageSnapshot(storage){
 const entries=[];
 for(let i=0;i<storage.length;i++){
  const key=storage.key(i);if(key===null||!isWorkspaceStorageKey(key))continue;
  const value=storage.getItem(key);if(value!==null)entries.push([key,value]);
 }
 return Object.fromEntries(entries);
}
export async function activateGroup(storage,target,exchange){
 const raw=storage.getItem(MARKER),marker=raw===null?null:JSON.parse(raw);
 if(marker&&marker.group===target&&marker.pending===false)return false;
 const snapshot=await exchange({marker,data:marker?.pending?null:storageSnapshot(storage)});
 checkSnapshot(snapshot);
 // If replacing localStorage is interrupted or runs out of quota, the pending
 // marker prevents archiving a partially restored workspace on the next launch.
 storage.setItem(MARKER,JSON.stringify({group:target,pending:true}));
 for(const key of Object.keys(storageSnapshot(storage)))storage.removeItem(key);
 for(const [key,value] of Object.entries(snapshot))storage.setItem(key,value);
 storage.setItem(MARKER,JSON.stringify({group:target,pending:false}));
 return true;
}
export function atomicJSON(path,value){
 const temporary=path+'.'+randomUUID()+'.tmp';
 try{
  const fd=openSync(temporary,'wx',0o600);
  try{writeFileSync(fd,JSON.stringify(value));fsyncSync(fd);}finally{closeSync(fd);}
  renameSync(temporary,path);
 }finally{if(existsSync(temporary))unlinkSync(temporary);}
}
export function diskArchives(directory){
 mkdirSync(directory,{recursive:true});
 const path=group=>join(directory,id(group)+'.json');
 return {
  read(group){
   const file=path(group);
   if(!existsSync(file))return;
   const data=JSON.parse(readFileSync(file,'utf8'));
   // Older saves included settings now owned by the browser origin. Never
   // restore them, rewrite the source on read, or relax live snapshot checks.
   if(data&&typeof data==='object'&&!Array.isArray(data)){
    for(const key of Object.keys(data))if(key!==MARKER&&!isWorkspaceStorageKey(key))delete data[key];
   }
   try{return checkSnapshot(data);}
   catch(error){throw Error('Archive '+group.slice(0,7)+': '+error.message);}
  },
  write(group,data){atomicJSON(path(group),checkSnapshot(data));}
 };
}
function git(root,...args){return execFileSync('git',args,{cwd:root,encoding:'utf8'}).trim();}
function commit(root,ref){assert(typeof ref==='string'&&ref&&!ref.startsWith('-'),'Expected a Git revision.');return id(git(root,'rev-parse','--verify',ref+'^{commit}'));}
// Fetch only for an unresolved commit ID, not on normal reloads or switches.
export function resolvePreviewRevision(ref,lookup,fetchMissing){
 try{return lookup(ref);}catch(error){
  if(typeof ref!=='string'||!/^[a-f0-9]{4,40}$/i.test(ref)||!fetchMissing)throw error;
 }
 fetchMissing();
 try{return lookup(ref);}catch{throw Error('Commit '+ref+' could not be resolved after fetching origin. Check the SHA or use a longer prefix.');}
}
function fetchOrigin(root){
 console.log('Commit not available locally; fetching origin.');
 try{execFileSync('git',['fetch','origin'],{cwd:root,stdio:['ignore','inherit','inherit'],timeout:60000});}
 catch(error){throw Error('Could not fetch origin: '+error.message);}
}
function directory(root){return resolve(root,git(root,'rev-parse','--git-common-dir'),'omnium-workspaces');}
function loadRegistry(dir){
 const path=join(dir,'groups.json');
 assert(existsSync(path),'Initialize the workspace group registry first.');
 const value=JSON.parse(readFileSync(path,'utf8'));
 assert(value.version===1&&value.commits&&value.groups,'Invalid workspace group registry.');
 return value;
}
// Unknown destinations are checked directly against the last served revision.
 // Git ancestry is irrelevant to whether a workspace can be shared.
export function classifyRevision(registry,revision,previous,compare,checkpoint){
 const current=id(revision);
 if(own(registry.commits,current))return registry;
 assert(previous&&own(registry.commits,previous),'Open a previously registered workspace revision first.');
 const result=compare(id(previous),current);
 assert(result.previous===previous&&(result.candidate??result.current)===current,'Compatibility result does not match the requested revisions.');
 const next=registerCompatibility(registry,result);
 checkpoint(next);
 return next;
}
const TOOL_FILES=['scripts/workspace-compatibility.mjs','scripts/workspace-compatibility/fixtures.mjs','scripts/workspace-compatibility/round-trip.mjs','tests/fixtures/workspace-appearance.mjs'];
// The report is reusable only for the exact revision pair and checker inputs.
export function compatibilityFingerprint(root){
 const hash=createHash('sha256');
 for(const path of TOOL_FILES)hash.update(path+'\0').update(readFileSync(join(root,path),'utf8').replace(/\r\n/g,'\n')).update('\0');
 return hash.digest('hex').slice(0,32);
}
export function compatibilityStatusContext(previous,fingerprint){
 id(previous);assert(/^[a-f0-9]{32}$/.test(fingerprint),'Invalid compatibility checker fingerprint.');
 return 'workspace-compat/v1/'+fingerprint+'/'+previous;
}
export function compatibilityStatusDescription(outcome){
 assert(outcome==='compatible'||outcome==='incompatible','Cannot publish an incomplete comparison.');
 return outcome==='compatible'?'Workspace compatible':'Workspace incompatible (separate group)';
}
export function githubRepository(remote){
 const match=/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9_-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(remote);
 return match?match[1]+'/'+match[2]:undefined;
}
export async function publishedCompatibility(repository,previous,candidate,fingerprint,fetcher=fetch){
 if(!repository||!(/^[A-Za-z0-9_-]+\/[A-Za-z0-9_.-]+$/.test(repository)))return;
 const context=compatibilityStatusContext(previous,fingerprint);id(candidate);
 try{
  const response=await fetcher('https://api.github.com/repos/'+repository+'/commits/'+candidate+'/statuses?per_page=100',{headers:{accept:'application/vnd.github+json'},signal:AbortSignal.timeout(2500)});
  if(!response.ok)return;
  const statuses=await response.json();if(!Array.isArray(statuses))return;
  const status=statuses.find(item=>item?.context===context);
  if(status?.state!=='success'||status.creator?.login!=='github-actions[bot]')return;
  const outcome=['compatible','incompatible'].find(value=>status.description===compatibilityStatusDescription(value));
  if(outcome)return {previous,candidate,outcome,source:'github-actions',checkerFingerprint:fingerprint};
 }catch{/* Offline, rate-limited, or missing evidence: use the existing checker. */}
}
// Compatibility compares both directions. Reuse an exact pair in either order,
// never infer compatibility from a chain of reports or group membership.
export function compatibilityEvidenceKey(previous,candidate){
 return [id(previous),id(candidate)].sort().join('-');
}
function orientEvidence(report,previous,candidate,fingerprint){
 if(!report||report.checkerFingerprint!==fingerprint||!['compatible','incompatible'].includes(report.outcome))return;
 if(report.previous===previous&&report.candidate===candidate)return report;
 if(report.previous===candidate&&report.candidate===previous)return {...report,previous,candidate};
}
export async function resolveCompatibilityEvidence(previous,candidate,fingerprint,{read,published,check,write}){
 const key=compatibilityEvidenceKey(previous,candidate);
 compatibilityStatusContext(previous,fingerprint);
 const cached=orientEvidence(read(key),previous,candidate,fingerprint);
 if(cached)return cached;
 const remote=orientEvidence(await published(previous,candidate),previous,candidate,fingerprint);
 if(remote){write(key,remote);return remote;}
 const report=check(previous,candidate);
 assert(report.previous===previous&&report.candidate===candidate,'Compatibility result does not match the requested revisions.');
 const completed=orientEvidence({...report,checkerFingerprint:fingerprint},previous,candidate,fingerprint);
 assert(completed,'Compatibility is indeterminate; no workspace group was assigned.');
 write(key,completed);return completed;
}
function installTools(root,dir){
 mkdirSync(dir,{recursive:true});
 const destination=join(dir,'launcher.mjs');
 if(resolve(fileURLToPath(import.meta.url))!==resolve(destination))copyFileSync(fileURLToPath(import.meta.url),destination);
 for(const name of ['local-draft-transport.mjs','local-draft-actions.ts','classified-draft-relay.mjs','classified-draft.ts']){
  const source=fileURLToPath(new URL(name,import.meta.url)),target=join(dir,name);
  if(resolve(source)!==resolve(target))copyFileSync(source,target);
 }
 for(const name of ['client','sync','request'])copyFileSync(join(root,'src/cloud',name+'.ts'),join(dir,'draft-'+name+'.ts'));
 for(const path of TOOL_FILES){
  const source=join(root,path),target=join(dir,'tooling',path);
  assert(existsSync(source),'Install from the integrated compatibility-tooling revision: missing '+path);
  mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target);
 }
 console.log('Installed '+destination);
}
function checkerReport(root,dir,previous,current){
 const checker=join(dir,'tooling','scripts','workspace-compatibility.mjs');
 assert(existsSync(checker),'Install the integrated compatibility tooling first.');
 console.log('Checking '+previous.slice(0,7)+' -> '+current.slice(0,7)+' (first use only)');
 const run=spawnSync(process.execPath,[checker,previous,current],{cwd:root,encoding:'utf8',maxBuffer:16*1024*1024,stdio:['ignore','pipe','inherit'],timeout:420000,
  env:{...process.env,npm_config_cache:process.env.npm_config_cache??join(dir,'npm-cache')}});
 if(run.error)throw run.error;
 let report;try{report=JSON.parse(run.stdout);}catch{throw Error('Compatibility checker did not produce JSON. '+(run.stderr??''));}
 assert(report.previous===previous&&report.candidate===current,'Compatibility checker returned the wrong revisions.');
 assert(({compatible:0,incompatible:1,indeterminate:2})[report.outcome]===run.status,'Compatibility checker returned an inconsistent exit status.');
 if(report.outcome==='indeterminate'){
  const reports=join(dir,'reports');mkdirSync(reports,{recursive:true});
  atomicJSON(join(reports,compatibilityEvidenceKey(previous,current)+'.indeterminate.json'),report);
  throw Error('Compatibility is indeterminate; no workspace group was assigned. '+JSON.stringify(report.reasons));
 }
 console.log(report.outcome==='compatible'?'Reusing existing workspace group.':'Creating a separate compatibility group.');
 return report;
}
function freePort(){
 return new Promise((ok,fail)=>{
  const server=createTCPServer();
  server.once('error',()=>fail(Error('Stop the previous workspace launcher before switching versions.')));
  server.listen(PORT,HOST,()=>server.close(ok));
 });
}
// Only the historical test origin uses this protection. Original scene images
// are content-addressed and shared; don't physically delete a source that a
// different compatibility group might reference. Disposable caches are unaffected.
function protectSharedAssets(){
 const proto=IDBObjectStore.prototype,del=proto.delete,clear=proto.clear;
 const shared=store=>store.transaction.db.name==='omnium-scene-library';
 proto.delete=function(key){return shared(this)?this.get(key):del.call(this,key);};
 proto.clear=function(){return shared(this)?this.count():clear.call(this);};
 const factory=IDBFactory.prototype,drop=factory.deleteDatabase;
 factory.deleteDatabase=function(name){
  if(name==='omnium-scene-library')throw Error('Shared test images cannot be physically deleted.');
  return drop.call(this,name);
 };
}
const gitAsync=promisify(execFile);
export function requestedPull(url){
 if(!['/','/index.html'].includes(url.pathname)||!url.searchParams.has('pr')||url.searchParams.has('rev'))return null;
 const pulls=url.searchParams.getAll('pr');
 assert(pulls.length===1&&/^[1-9][0-9]{0,9}$/.test(pulls[0]),'Expected one positive PR number.');
 return pulls[0];
}
export async function resolvePullHead(root,number,run=gitAsync,fetcher=fetch){
 assert(typeof number==='string'&&/^[1-9][0-9]{0,9}$/.test(number),'Expected a positive PR number.');
 const ref='refs/pull/'+number+'/head';
 const options={cwd:root,timeout:30000,windowsHide:true,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}};
 // A fork can submit code to a PR ref. Only run commits also published as
 // branch heads on this checkout's own origin.
 async function remoteRefs(){
  const {stdout}=await run('git',['ls-remote','--refs','origin',ref,'refs/heads/*'],options);
  return new Map(stdout.trim().split(/\r?\n/).map(line=>line.split('\t').reverse()));
 }
 let refs=await remoteRefs();
 const matches=()=>[...refs].some(([name,tip])=>name.startsWith('refs/heads/')&&tip===refs.get(ref));
 let sha=refs.get(ref);
 assert(sha,'PR #'+number+' was not found on origin.');
 if(!matches()){
  // A push can update the branch before GitHub refreshes refs/pull/N/head.
  // Only trust an exact origin branch named by a same-repository open PR.
  const repo=githubRepository(git(root,'remote','get-url','origin'));
  let branch;
  if(repo)try{
   const response=await fetcher('https://api.github.com/repos/'+repo+'/pulls/'+number,{signal:AbortSignal.timeout(4000)});
   if(response.ok){
    const pull=await response.json();
    if(pull.state==='open'&&pull.number===Number(number)&&pull.head.repo?.full_name?.toLowerCase()===repo.toLowerCase())
     branch='refs/heads/'+pull.head.ref;
   }
  }catch{/* Retry Git even when PR metadata is unavailable. */}
  for(const delay of [0,350,900]){
   if(delay)await new Promise(done=>setTimeout(done,delay));
   refs=await remoteRefs();
   if(matches()||refs.has(branch))break;
  }
  sha=refs.get(branch)??(matches()?refs.get(ref):undefined);
  assert(sha,'PR #'+number+' has no verified branch tip on origin. Refresh to retry or use a reviewed pinned revision.');
 }
 id(sha);
 try{await run('git',['cat-file','-e',sha+'^{commit}'],options);}
 catch{
  await run('git',['fetch','--no-tags','--no-write-fetch-head','origin',sha],options);
  await run('git',['cat-file','-e',sha+'^{commit}'],options);
 }
 return sha;
}
// GitHub's test merge records the actual base and PR head as its two
// parents. This also works when the unauthenticated API quota is exhausted.
export async function mergeInfo(root,number){
 assert(/^[1-9][0-9]{0,9}$/.test(number),'Invalid PR.');
 const options={cwd:root,timeout:30000,windowsHide:true,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}};
 const ref='refs/pull/'+number+'/merge';
 const {stdout}=await gitAsync('git',['ls-remote','--refs','origin',ref],options);
 const merge=id(stdout.split('\t')[0]);
 try{commit(root,merge);}catch{
  await gitAsync('git',['fetch','--no-tags','--no-write-fetch-head','origin',ref],options);
 }
 const parents=git(root,'show','-s','--format=%P',merge).split(' ');
 assert(parents.length===2,'PR merge history unavailable.');
 const [base,head]=parents.map(id);
 const total=Number(git(root,'rev-list','--count',base+'..'+head));
 return {base,head,total};
}
async function pullInfo(root,number,fetcher){
 assert(/^[1-9][0-9]{0,9}$/.test(number),'Invalid PR.');
 const repo=githubRepository(git(root,'remote','get-url','origin'));
 if(repo)try{
  const response=await fetcher('https://api.github.com/repos/'+repo+'/pulls/'+number,{signal:AbortSignal.timeout(5000)});
  if(response.ok){
   const pull=await response.json(),total=pull.commits;
   if(Number.isSafeInteger(total)&&total>0)return {total,head:id(pull.head.sha),base:id(pull.base.sha)};
  }
 }catch{/* Fall back to the Git remote. */}
 return mergeInfo(root,number);
}
async function orderedCommits(root,{base,head,total}){
 // Metadata can advance while a historical checkout stays pinned. Fetch
 // missing endpoints without moving HEAD, tracking branches or FETCH_HEAD.
 const options={cwd:root,timeout:30000,windowsHide:true,env:{...process.env,GIT_TERMINAL_PROMPT:'0'}};
 const missing=[];
 for(const sha of [base,head]){
  try{await gitAsync('git',['cat-file','-e',sha+'^{commit}'],options);}
  catch{missing.push(sha);}
 }
 if(missing.length)await gitAsync('git',['fetch','--no-tags','--no-write-fetch-head','origin',...missing],options);
 const {stdout}=await gitAsync('git',['rev-list','--reverse','--topo-order',base+'..'+head],{cwd:root,timeout:5000});
 const commits=stdout.trim().split(/\s+/);
 assert(commits.length===total&&commits.at(-1)===head,'Incomplete PR history. Refresh or enter a SHA.');
 return commits;
}
export async function pullPosition(root,number,revision,fetcher=fetch){
 const info=await pullInfo(root,number,fetcher);
 if(info.head===revision)return info.total+'/'+info.total;
 const index=(await orderedCommits(root,info)).indexOf(revision);
 return index>=0?(index+1)+'/'+info.total:null;
}
export async function pullCommit(root,number,index,fetcher=fetch,resolve=resolvePullHead){
 const info=await pullInfo(root,number,fetcher);
 assert(Number.isSafeInteger(index)&&index>=1&&index<=info.total,'Choose a commit from 1 to '+info.total+'.');
 assert(await resolve(root,number)===info.head,'The PR changed during lookup. Retry.');
 return (await orderedCommits(root,info))[index-1];
}
export function revisionAddress(href,revision,position){
 const url=new URL(href);
 url.searchParams.delete('__omnium_loaded');
 url.searchParams.delete('sha');
 url.searchParams.delete('commit');
 if(url.searchParams.has('rev')||!url.searchParams.has('pr')){
  url.searchParams.delete('pr');
  url.searchParams.delete('rev');
  url.searchParams.set('rev',revision.slice(0,7));
 }else{
  position??='latest';
  url.searchParams.set('sha',revision.slice(0,7));
 }
 if(position)url.searchParams.set('commit',position);
 return url.pathname+url.search.replace(/([?&]commit=\d+)%2F(\d+)/,'$1/$2')+url.hash;
}
export function requestedRevision(url){
 return url.pathname===PREFIX+'switch'||url.pathname==='/'||url.pathname==='/index.html'?url.searchParams.get('rev'):null;
}
async function displayPosition(prefix,revision){
 const url=new URL(location.href),pr=url.searchParams.get('pr')||url.searchParams.get('fromPR');
 if(!pr)return;
 const response=await fetch(prefix+'position?pr='+encodeURIComponent(pr),{cache:'no-store'});
 if(!response.ok)return;
 const data=await response.json();
 const current=new URL(location.href);
 if(data.revision===revision&&data.position&&['pr','fromPR','rev','sha'].every(key=>current.searchParams.get(key)===url.searchParams.get(key)))
  history.replaceState(history.state,'',revisionAddress(location.href,revision,data.position));
}
// Serialized into boot.mjs. Only the tab holding the workspace lock watches.
export function watchPull(prefix,revision,tab=window){
 const selection=()=>{
  const params=new URL(tab.location.href).searchParams;
  return params.get('auto')==='1'&&!params.has('rev')?params.get('pr'):null;
 };
 const pr=selection();
 if(!pr)return;
 const doc=tab.document;
 let timer,stopped=false,held=false,lastInput=0;
 const input=event=>{
  if(event.type==='pointerdown')held=true;
  if(['pointerup','pointercancel','blur'].includes(event.type))held=false;
  lastInput=Date.now();
 };
 const events=['pointerdown','pointerup','pointercancel','keydown','input','wheel','blur'];
 const busy=()=>doc.hidden||held||doc.pointerLockElement||Date.now()-lastInput<5000||
  doc.activeElement?.isContentEditable||doc.activeElement?.matches('input,textarea,select');
 const active=()=>!stopped&&selection()===pr;
 function schedule(){
  if(active())timer=tab.setTimeout(check,30000);
 }
 async function check(){
  if(!active())return;
  if(!busy()){
   try{
    const response=await tab.fetch(prefix+'head?pr='+encodeURIComponent(pr),{cache:'no-store'});
    if(response.ok){
     const data=await response.json();
     if(data.revision===revision&&data.head!==revision&&/^[a-f0-9]{40}$/.test(data.head)&&active()&&!busy()){
      if(!tab.confirm('PR #'+pr+' has an update. Reload Omnium now?\n\nCancel pauses automatic updates in this tab until you reload manually.')){
       stop();
       return;
      }
      // Re-enter the normal verified navigation and compatibility checks.
      const url=new URL(tab.location.href);
      url.searchParams.delete('sha');
      url.searchParams.delete('commit');
      tab.location.replace(url.href);
      return;
     }
    }
   }catch{/* Offline or restarting. Keep the current workspace open. */}
  }
  schedule();
 }
 for(const type of events)tab.addEventListener(type,input,{capture:true,passive:true});
 function stop(){
  stopped=true;
  tab.removeEventListener('pagehide',stop);
  tab.clearTimeout(timer);
  for(const type of events)tab.removeEventListener(type,input,true);
 }
 tab.addEventListener('pagehide',stop,{once:true});
 schedule();
}
function browserModule(group,token,revision){
 // The same pure transition implementation is tested in Node and executed in
 // the browser before the historical entry module is imported.
 return [
  'const MARKER='+JSON.stringify(MARKER)+';',
  'const assert='+assert.toString()+';',
  isWorkspaceStorageKey.toString(),checkSnapshot.toString(),storageSnapshot.toString(),activateGroup.toString(),protectSharedAssets.toString(),revisionAddress.toString(),displayPosition.toString(),watchPull.toString(),
  'const target='+JSON.stringify(group)+',token='+JSON.stringify(token)+';',
  "function fail(error){document.body.replaceChildren();const pre=document.createElement('pre');pre.textContent='Historical workspace not opened: '+String(error);pre.style.whiteSpace='pre-wrap';document.body.append(pre);}",
  "addEventListener('pageshow',event=>{if(event.persisted)location.reload();});",
  "if(!navigator.locks){fail('Web Locks are required; use a current Chromium browser.');}else navigator.locks.request('omnium-historical-workspace',{ifAvailable:true},async lock=>{",
  "if(!lock)throw Error('Close the other historical workspace tab and reload.');",
  "const changed=await activateGroup(localStorage,target,async payload=>{const response=await fetch("+JSON.stringify(PREFIX+'transition')+",{method:'POST',headers:{'content-type':'application/json','x-omnium-launcher':token},body:JSON.stringify(payload)});const result=await response.json();if(!response.ok)throw Error(result.error||'Workspace transition failed.');if(result.created)document.documentElement.dataset.omniumWorkspaceInherited='true';return result.data;});",
  "if(changed)sessionStorage.clear();protectSharedAssets();",
  "history.replaceState(history.state,'',revisionAddress(location.href,"+JSON.stringify(revision)+"));",
  "displayPosition("+JSON.stringify(PREFIX)+","+JSON.stringify(revision)+").catch(()=>{});",
  "await import('/src/main.ts');",
  "watchPull("+JSON.stringify(PREFIX)+","+JSON.stringify(revision)+");",
  "await new Promise(resolve=>addEventListener('pagehide',resolve,{once:true}));",
  "}).catch(fail);"
 ].join('\n');
}
const bootTag='<script type="module" src="'+PREFIX+'boot.mjs"></script>';
const bootSlot='<!--omnium-workspace-boot-->';
// The bootstrap is generated by middleware. Insert its URL after Vite's
// filesystem module scan, while removing the real entry before that scan.
export const bootPlugin={name:'omnium-workspace-boot',transformIndexHtml:{order:'post',
 handler(html){return html.replace(bootSlot,bootTag);}
}};
export function replaceEntry(html,revision,tag=bootTag){
 assert(html.split(ENTRY).length===2,'Unsupported historical entry point; no application was started.');
 const entry=html.replace(ENTRY,tag);
 if(revision===undefined)return entry;
 const title='Omnium · '+id(revision).slice(0,7);
 return /<title>[^<]*<\/title>/i.test(entry)?entry.replace(/<title>[^<]*<\/title>/i,`<title>${title}</title>`):entry.replace(/<\/head>/i,`<title>${title}</title></head>`);
}
async function requestJSON(request){
 const chunks=[];let bytes=0;
 for await(const chunk of request){bytes+=chunk.length;assert(bytes<=32*1024*1024,'Workspace transition exceeds its safety limit.');chunks.push(chunk);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
// Navigate the existing browser tab to a neutral page, rather than asking
// the live application to tear down all of its historical subsystems.
// The neutral page owns the same Web Lock throughout the switch. No live app
// can load while it holds that lock, including one in a second tab.
export function switchPage(revision,instance,token){
 id(revision);
 const config=JSON.stringify({revision,instance,token,prefix:PREFIX});
 return '<!doctype html><meta charset="utf-8"><title>Switching Omnium</title><body style="background:#111;color:#eee;font:16px system-ui;padding:24px"><p id="status">Switching workspace revision…</p><script type="module">'+
 'const c='+config+';const status=document.getElementById("status");'+
 'const sleep=()=>new Promise(resolve=>setTimeout(resolve,750));'+
 'if(!navigator.locks){status.textContent="Web Locks are required.";}else navigator.locks.request("omnium-historical-workspace",{ifAvailable:true},async lock=>{'+
 'if(!lock)throw Error("Another historical workspace tab is active. Close it and retry.");'+
 'const response=await fetch(c.prefix+"switch",{method:"POST",headers:{"content-type":"application/json","x-omnium-launcher":c.token},body:JSON.stringify({revision:c.revision})});'+
 'const result=await response.json();if(!response.ok)throw Error(result.error||"Switch rejected.");'+
 'status.textContent="Switching to "+c.revision.slice(0,7)+". See CMD for compatibility-check progress.";' +
 'for(;;){try{const ready=await fetch(c.prefix+"ready",{cache:"no-store"});if(ready.ok){const next=await ready.json();if(next.instance!==c.instance){if(next.revision!==c.revision){status.textContent="Switch failed. The previous revision was restored; see CMD.";const link=document.createElement("a");link.href="/";link.textContent=" Return to workspace";status.append(link);await new Promise(resolve=>addEventListener("pagehide",resolve,{once:true}));return;}const url=new URL(location.href);url.pathname="/";url.searchParams.delete("__omnium_loaded");url.searchParams.delete("sha");url.searchParams.delete("commit");location.replace(url.href);await new Promise(resolve=>addEventListener("pagehide",resolve,{once:true}));return;}}}catch{}await sleep();}'+
 '}).catch(error=>{status.textContent=String(error);const link=document.createElement("a");link.href="/";link.textContent=" Return to workspace";status.append(link);});'+
 '</script>';
}
// Only the browser can distinguish F5 on an old tab from typing a new SHA.
function routeDisplayedEdit(){
 const url=new URL(location.href),params=url.searchParams;
 params.delete('commit');
 if(performance.getEntriesByType('navigation')[0]?.type==='reload')params.delete('sha');
 location.replace(url.href);
}
export function launcherPlugin(registry,group,archives,{revision,root,onSwitch,resolvePull=resolvePullHead,lookupCommit=pullCommit,lookupPosition=pullPosition}){
 let displayed;
 const token=randomUUID(),instance=randomUUID();let switching=false;
 return {name:'omnium-historical-workspace',enforce:'pre',
  transformIndexHtml:{order:'pre',handler(html,context){return context.path==='/'||context.path==='/index.html'?replaceEntry(html,revision,bootSlot):html;}},
  configureServer(server){
   server.middlewares.use(async(req,res,next)=>{
    res.setHeader('Content-Security-Policy',"connect-src 'self' ws://127.0.0.1:8986/omnium/audio-v1; form-action 'none'");
    const reply=(status,data)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(data));};
    const url=new URL(req.url,'http://localhost');
    if(url.pathname===PREFIX+'ready'&&req.method==='GET'){reply(200,{revision,instance});return;}
    if(url.pathname===PREFIX+'head'&&req.method==='GET'){
     if(req.headers.host!==HOST+':'+PORT||req.headers['sec-fetch-site']!=='same-origin'){reply(403,{});return;}
     if(switching){reply(409,{});return;}
     try{
      const head=await resolvePull(root,url.searchParams.get('pr'));
      reply(200,{revision,head});
     }catch{reply(503,{});}
     return;
    }
    if(url.pathname===PREFIX+'position'&&req.method==='GET'){
     if(req.headers.host!==HOST+':'+PORT||req.headers['sec-fetch-site']!=='same-origin'){reply(403,{});return;}
     const pr=url.searchParams.get('pr');
     const position=await lookupPosition(root,pr,revision).catch(error=>{
      console.warn('PR #'+pr+' commit position unavailable: '+error.message);return null;
     });
     if(position)displayed=position;
     reply(200,{revision,position});return;
    }
    const requested=requestedRevision(url);
    const following=['/','/index.html'].includes(url.pathname)&&url.searchParams.has('pr')&&requested===null;
    if((requested!==null||following)&&req.method==='GET'){
     if(switching){reply(409,{error:'A switch is already in progress.'});return;}
     const trusted=req.headers.host===HOST+':'+PORT&&['none','same-origin',undefined].includes(req.headers['sec-fetch-site']);
     try{
      if(following&&!trusted){reply(403,{error:'Open the PR address directly in the historical workspace tab.'});return;}
      const params=url.searchParams;
      const pr=following?requestedPull(url):params.get('fromPR');
      const value=params.get('commit');
      const redirect=()=>{
       params.delete('commit');params.delete('sha');
       res.statusCode=303;res.setHeader('Cache-Control','no-store');
       res.setHeader('Location',url.pathname+url.search);res.end();
      };
      const pin=sha=>{
       params.set('fromPR',pr);params.delete('pr');params.set('rev',sha);
       redirect();
      };
      if(following){
       const sha=params.get('sha')?.trim().toLowerCase();
       if(sha&&sha!==revision.slice(0,7)){
        assert(/^[a-f0-9]{4,40}$/.test(sha),'Expected a commit SHA of 4 to 40 hexadecimal characters.');
        if(value){
         res.setHeader('Cache-Control','no-store');
         res.setHeader('Content-Type','text/html; charset=utf-8');
         res.end('<!doctype html><script>('+routeDisplayedEdit.toString()+')()</script>');
         return;
        }
        return pin(sha);
       }
      }
      // Ignore the counter echoed by F5 or carried across a PR edit. A
      // changed numerator is a one-shot request, then the resolved SHA pins it.
      if(trusted&&pr&&value&&(following||requested===revision.slice(0,7))){
       if(value==='latest'&&!following){
        params.delete('rev');params.delete('fromPR');params.set('pr',pr);return redirect();
       }
       if(value!=='latest'&&value!==displayed){
        const match=/^(\d+)(?:\/(\d+))?$/.exec(value);
        assert(match,'Use a commit number, x/total or latest.');
        const unchangedHead=following&&params.has('sha')&&match[1]===match[2];
        if(!unchangedHead)return pin(await lookupCommit(root,pr,Number(match[1])));
       }
      }
      // A newer head may have landed during compatibility checks or server startup.
      // Resolve again on the return navigation before allowing the app to boot.
      if(following)res.setHeader('Cache-Control','no-store');
      const target=following?await resolvePull(root,requestedPull(url)):resolvePreviewRevision(requested,ref=>commit(root,ref),trusted?()=>fetchOrigin(root):undefined);
      if(switching){reply(409,{error:'A switch is already in progress.'});return;}
      if(following)console.log('PR #'+requestedPull(url)+' | running '+revision+' | origin '+target+(target===revision?' | current':' | switching'));
      if(target===revision){
       if(url.pathname===PREFIX+'switch'){res.statusCode=303;res.setHeader('Location','/?rev='+revision.slice(0,7));res.end();return;}
       return next();
      }
      if(!trusted){reply(403,{error:'Open the switch address directly in the historical workspace tab.'});return;}
      assert(onSwitch,'Start the launcher using its launch command.');
      res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(switchPage(target,instance,token));
     }catch(error){
      if(following&&trusted){
       reply(409,{error:error.code?'Could not check the PR on origin. Check Git connectivity and retry.':error.message,retry:'Refresh to retry.',current:ORIGIN+'/?rev='+revision});
       return;
      }
      reply(trusted?409:403,{error:trusted?error.message:'Open the switch address directly in the historical workspace tab.'});}
     return;
    }
    if(switching){reply(409,{error:'Workspace switch in progress.'});return;}
    if(url.pathname===PREFIX+'boot.mjs'&&req.method==='GET'){
     res.setHeader('Content-Type','text/javascript; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(browserModule(group,token,revision));return;
    }
    if(url.pathname!==PREFIX+'transition'&&url.pathname!==PREFIX+'switch')return next();
    if(req.method!=='POST'||req.headers.host!==HOST+':'+PORT||req.headers.origin!==ORIGIN||req.headers['x-omnium-launcher']!==token){reply(403,{error:'Untrusted workspace transition.'});return;}
    try{
     const data=await requestJSON(req);
     if(url.pathname===PREFIX+'switch'){
      assert(!switching,'A switch is already in progress.');
      assert(onSwitch,'Start the launcher using its launch command.');
      const target=commit(root,data.revision);
      assert(target!==revision,'The requested revision is already running.');
      assert(!git(root,'status','--porcelain','--untracked-files=no'),'Commit or stash tracked changes before switching versions.');
      switching=true;res.once('finish',()=>onSwitch(target));reply(200,{accepted:true});return;
     }
     assert(!switching,'A switch is already in progress.');
     const created=archives.read(group)===undefined;
     reply(200,{data:prepareTransition(registry,group,data,archives),created});
    }catch(error){reply(409,{error:error instanceof Error?error.message:'Workspace transition failed.'});}
   });
  }
 };
}
// Each historical revision starts in a fresh Node/Vite process. The supervisor
// has no browser/rendering role and retains only the current child and target.
function supervise(root,initial){
 return new Promise((resolve,reject)=>{
  let child,stopping=false,previous=null,requested=null;
  const stop=()=>{stopping=true;child?.kill();};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
  const cleanup=()=>{process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);};
  function start(revision){
   let ready=false;
   child=fork(fileURLToPath(import.meta.url),['serve',revision],{cwd:root,stdio:['ignore','inherit','inherit','ipc']});
   child.on('message',message=>{
    if(message?.type==='ready'){ready=true;previous=revision;}
    if(message?.type==='switch'&&ready&&!requested&&!stopping)requested=id(message.revision);
   });
   child.once('error',error=>{cleanup();reject(error);});
   child.once('exit',(code,signal)=>{
    if(stopping){cleanup();resolve();return;}
    if(requested){const next=requested;requested=null;start(next);return;}
    if(!ready&&previous&&previous!==revision){console.error('Switch failed; reopening '+previous.slice(0,7));start(previous);return;}
    cleanup();if(code===0)resolve();else reject(Error('Historical server exited: '+(signal??code)));
   });
  }
  start(initial);
 });
}
async function main(){
 const root=git(process.cwd(),'rev-parse','--show-toplevel'),dir=directory(root),registryPath=join(dir,'groups.json');
 const [command,arg]=process.argv.slice(2);
 if(command==='install'){
  installTools(root,dir);return;
 }
 if(command==='init'){
  assert(!existsSync(registryPath),'Registry already exists; initialization will not replace it.');
  mkdirSync(dir,{recursive:true});atomicJSON(registryPath,initialize(commit(root,arg)));console.log('Initialized workspace group registry.');return;
 }
 if(command==='register'){
  const report=JSON.parse(readFileSync(resolve(arg),'utf8'));
  const registry=registerCompatibility(loadRegistry(dir),report);
  const current=report.candidate??report.current;
  assert(commit(root,report.previous)===report.previous&&commit(root,current)===current,'Compared commits must exist locally.');
  atomicJSON(registryPath,registry);console.log('Registered '+current+' in '+groupFor(registry,current));return;
 }
 if(command==='status'){console.log(JSON.stringify(loadRegistry(dir),null,2));return;}
 assert(command==='launch'||command==='serve'&&typeof process.send==='function','Usage: launcher.mjs install | init REV | register RESULT.json | status | launch REV');
 const revision=command==='launch'?resolvePreviewRevision(arg,ref=>commit(root,ref),()=>fetchOrigin(root)):commit(root,arg);
 if(command==='launch'){await freePort();return supervise(root,revision);}
 await freePort();
 assert(!git(root,'status','--porcelain','--untracked-files=no'),'Commit or stash tracked changes before switching versions.');
 const registered=loadRegistry(dir);
 // Older installations have no lastRevision. Their registered checkout is
 // sufficient for the first launch; never guess a group from unrelated history.
 const previous=registered.lastRevision??(own(registered.commits,revision)?revision:commit(root,'HEAD'));
 let evidence;
 if(!own(registered.commits,revision)&&previous&&own(registered.commits,previous)){
  const fingerprint=compatibilityFingerprint(join(dir,'tooling')),reports=join(dir,'reports');
  let repository;try{repository=githubRepository(git(root,'remote','get-url','origin'));}catch{/* No remote; compare locally. */}
  evidence=await resolveCompatibilityEvidence(previous,revision,fingerprint,{
   read:key=>{try{return JSON.parse(readFileSync(join(reports,key+'.json'),'utf8'));}catch{return undefined;}},
   published:(from,to)=>publishedCompatibility(repository,from,to,fingerprint),
   check:(from,to)=>checkerReport(root,dir,from,to),
   write:(key,report)=>{mkdirSync(reports,{recursive:true});atomicJSON(join(reports,key+'.json'),report);},
  });
  if(evidence.source==='github-actions')console.log('Using precomputed compatibility: '+evidence.outcome);
 }
 const registry=classifyRevision(registered,revision,previous,
  ()=>{assert(evidence,'No compatibility evidence for the requested revisions.');return evidence;},
  value=>atomicJSON(registryPath,value));
 const group=groupFor(registry,revision);
 git(root,'switch','--detach',revision);
 const require=createRequire(join(root,'package.json'));
 const {createServer}=await import(pathToFileURL(require.resolve('vite')).href);
 const server=await createServer({root,configFile:join(root,'vite.config.mjs'),
  define:{'import.meta.env.VITE_SUPABASE_URL':'""','import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY':'""'},
  server:{host:HOST,port:PORT,strictPort:true,cors:false,hmr:false,fs:{deny:['.env','.env.*','*.{crt,pem,key,p12,pfx,cer,der}','.npmrc','.yarnrc.yml','**/.git/**','**/reuse/**','**/omnium-workspaces/**']}},
  plugins:[launcherPlugin(registry,group,diskArchives(join(dir,'saves')),{revision,root,onSwitch:async target=>{
   // IPC delivery is acknowledged before the child exits. The supervisor only
   // changes checkout after the old server has fully shut down.
   try{
    await new Promise((ok,fail)=>process.send({type:'switch',revision:target},error=>error?fail(error):ok()));
    await server.close();process.exit(0);
   }catch(error){console.error(error);process.exit(1);}
  }}),bootPlugin,localDraftPlugin({historical:true,revision,binding:createDraftBinding()})]
 });
 await server.listen();
 try{
  if(registry.lastRevision!==revision)atomicJSON(registryPath,{...registry,lastRevision:revision});
 }catch(error){await server.close();throw error;}
 console.log('Historical revision '+revision.slice(0,7)+' | workspace group '+group.slice(0,7)+' | '+ORIGIN);
 console.log('Switch in the same browser tab using '+ORIGIN+'/?rev=COMMIT or follow on refresh with '+ORIGIN+'/?pr=NUMBER');
 console.log('Shared Draft reconnects using your existing Cloudflare Access session. Scene originals and local recovery are retained.');
 process.send({type:'ready',revision});
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.message);process.exitCode=1;});

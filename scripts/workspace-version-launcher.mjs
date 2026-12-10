// Local historical-workspace launcher. Install once outside the checked-out tree.
import { execFileSync, spawnSync, fork } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer as createTCPServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, openSync, fsyncSync, closeSync, copyFileSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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
export function checkSnapshot(value){
 assert(value&&typeof value==='object'&&!Array.isArray(value),'Invalid workspace snapshot.');
 for(const [key,item] of Object.entries(value)){
  assert(key!==MARKER&&typeof item==='string','Invalid workspace storage entry.');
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
  const key=storage.key(i);if(key===null||key===MARKER)continue;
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
  read(group){const file=path(group);return existsSync(file)?checkSnapshot(JSON.parse(readFileSync(file,'utf8'))):undefined;},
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
// Only unclassified revisions are checked. Walk back along the first-parent
// chain to a known revision; never guess across an unclassified history.
export function unclassifiedChain(registry,revision,parentOf){
 const chain=[];let current=id(revision);
 while(!own(registry.commits,current)){
  const previous=parentOf(current);
  assert(previous!==null,'No registered ancestor for this revision. Initialize a separate registry or register its comparison explicitly.');
  id(previous);chain.push({previous,current});current=previous;
 }
 return chain.reverse();
}
export function classifyRevision(registry,revision,parentOf,compare,checkpoint){
 for(const {previous,current} of unclassifiedChain(registry,revision,parentOf)){
  const result=compare(previous,current);
  assert(result.previous===previous&&(result.candidate??result.current)===current,'Compatibility result does not match the requested revisions.');
  registry=registerCompatibility(registry,result);
  checkpoint(registry);
 }
 return registry;
}
const TOOL_FILES=['scripts/workspace-compatibility.mjs','scripts/workspace-compatibility/fixtures.mjs','scripts/workspace-compatibility/round-trip.mjs','tests/fixtures/workspace-appearance.mjs'];
function installTools(root,dir){
 mkdirSync(dir,{recursive:true});
 const destination=join(dir,'launcher.mjs');
 if(resolve(fileURLToPath(import.meta.url))!==resolve(destination))copyFileSync(fileURLToPath(import.meta.url),destination);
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
 const reports=join(dir,'reports');mkdirSync(reports,{recursive:true});atomicJSON(join(reports,current+'.json'),report);
 if(report.outcome==='indeterminate')throw Error('Compatibility is indeterminate; no workspace group was assigned. '+JSON.stringify(report.reasons));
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
export function revisionAddress(href,revision){
 const url=new URL(href);
 url.searchParams.delete('rev');
 url.searchParams.set('rev',revision.slice(0,7));
 return url.pathname+url.search+url.hash;
}
export function requestedRevision(url){
 return url.pathname===PREFIX+'switch'||url.pathname==='/'||url.pathname==='/index.html'?url.searchParams.get('rev'):null;
}
// An inactive preview has no application or writer. Only another foreground
// Omnium tab requests handover; visiting an unrelated tab does not park it.
export async function takePreviewTurn(run,env=globalThis){
 const {document,navigator,BroadcastChannel,AbortController,crypto}=env;
 if(!navigator.locks||!BroadcastChannel)throw Error('Web Locks and BroadcastChannel are required.');
 const focused=()=>!document.hidden&&document.hasFocus();
 const waitForFocus=()=>new Promise(resolve=>{
  function check(){if(!focused())return;document.removeEventListener('visibilitychange',check);env.removeEventListener('focus',check);resolve();}
  document.addEventListener('visibilitychange',check);env.addEventListener('focus',check);check();
 });
 for(;;){
  await waitForFocus();
  const channel=new BroadcastChannel('omnium-preview-handover'),request=crypto.randomUUID(),abort=new AbortController();
  let blocked;
  channel.onmessage=({data})=>{if(data?.type==='blocked'&&data.request===request){blocked=data.error;abort.abort();}};
  try{
   channel.postMessage({type:'activate',request});
   const ran=await navigator.locks.request('omnium-historical-workspace',{signal:abort.signal},async()=>{
    if(!focused())return false;
    await run(channel);return true;
   });
   if(ran)return;
  }catch(error){throw blocked?Error(blocked):error;}
  finally{channel.close();}
 }
}
export function previewAddress(href,revision,park=false){
 const url=new URL(href);
 url.pathname='/';url.searchParams.delete('__omnium_park');url.searchParams.delete('rev');
 if(park)url.searchParams.set('__omnium_park','1');
 url.searchParams.set('rev',revision.slice(0,7));
 return url.pathname+url.search+url.hash;
}
export function previewSaveBridge(code){
 // Reuse the actual action, not a synthetic keypress that might be intercepted
 // by a focused editor or a changed shortcut binding. Only local dev is transformed.
 if(!code.includes('function worldShortcutActions(')||!code.includes("label:'Save workspace state',key:'5'"))return code;
 return code+"\nexport function __omniumPreviewSave(){const action=worldShortcutActions(true).find(a=>a.id===worldShortcutId('5'));if(!action)throw Error('Workspace save action unavailable.');universalHistory.transaction(()=>{view?.commitSelection();action.execute();});if(/saving failed|saving is paused/i.test(store.message))throw Error(store.message);if(!universalHistory.branches.flush())throw Error(universalHistory.branches.message||'Branch save failed.');}\n";
}
function browserModule(group,token,revision,instance){
 return [
  'const MARKER='+JSON.stringify(MARKER)+';',
  'const assert='+assert.toString()+';',
  checkSnapshot.toString(),storageSnapshot.toString(),activateGroup.toString(),protectSharedAssets.toString(),revisionAddress.toString(),previewAddress.toString(),takePreviewTurn.toString(),
  'const target='+JSON.stringify(group)+',token='+JSON.stringify(token)+',revision='+JSON.stringify(revision)+',instance='+JSON.stringify(instance)+';',
  "function fail(error){document.body.replaceChildren();const pre=document.createElement('pre');pre.textContent='Historical workspace not opened: '+String(error);pre.style.whiteSpace='pre-wrap';document.body.append(pre);}",
  "addEventListener('pageshow',event=>{if(event.persisted)location.reload();});",
  "takePreviewTurn(async channel=>{",
  "const leave=new Promise(resolve=>addEventListener('pagehide',resolve,{once:true}));",
  "let save,parked=false,requests=[];const handover=()=>{if(!save||parked||!requests.length)return;try{save();parked=true;location.replace(previewAddress(location.href,revision,true));}catch(error){for(const request of requests)channel.postMessage({type:'blocked',request,error:'Previous tab could not save: '+String(error)});requests=[];}};",
  "channel.onmessage=({data})=>{if(data?.type==='activate'){requests.push(data.request);handover();}};",
  "const requested=new URL(location.href).searchParams.get('rev');const ready=await fetch("+JSON.stringify(PREFIX+'ready')+",{cache:'no-store'}).then(r=>r.json());",
  "if(ready.instance!==instance||requested&&/^[a-f0-9]{4,40}$/i.test(requested)&&!revision.startsWith(requested.toLowerCase())){location.reload();await leave;return;}",
  "const changed=await activateGroup(localStorage,target,async payload=>{const response=await fetch("+JSON.stringify(PREFIX+'transition')+",{method:'POST',headers:{'content-type':'application/json','x-omnium-launcher':token},body:JSON.stringify(payload)});const result=await response.json();if(!response.ok)throw Error(result.error||'Workspace transition failed.');return result.data;});",
  "if(changed)sessionStorage.clear();protectSharedAssets();",
  "const app=await import('/src/main.ts');",
  "history.replaceState(history.state,'',previewAddress(location.href,revision));",
  "save=()=>{if(typeof app.__omniumPreviewSave!=='function')throw Error('This revision has no supported save action. Close it manually before switching.');app.__omniumPreviewSave();};handover();",
  "await leave;",
  "}).catch(fail);"
 ].join('\n');
}
export function replaceEntry(html,revision){
 assert(html.split(ENTRY).length===2,'Unsupported historical entry point; no application was started.');
 const entry=html.replace(ENTRY,'<script type="module" src="'+PREFIX+'boot.mjs"></script>');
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
 return '<!doctype html><meta charset="utf-8"><title>Omnium · '+revision.slice(0,7)+'</title><body style="background:#111;color:#eee;font:16px system-ui;padding:24px"><p id="status">Activating workspace…</p><script type="module">'+
 takePreviewTurn.toString()+previewAddress.toString()+
 'const c='+config+';const status=document.getElementById("status");'+
 'const sleep=()=>new Promise(resolve=>setTimeout(resolve,750));'+
 'takePreviewTurn(async()=>{const leave=new Promise(resolve=>addEventListener("pagehide",resolve,{once:true}));'+
 'const open=()=>location.replace(previewAddress(location.href,c.revision,document.hidden||!document.hasFocus()));'+
 'const ready=await fetch(c.prefix+"ready",{cache:"no-store"}).then(r=>r.json());'+
 'if(ready.instance!==c.instance||ready.revision===c.revision){open();await leave;return;}'+
 'const response=await fetch(c.prefix+"switch",{method:"POST",headers:{"content-type":"application/json","x-omnium-launcher":c.token},body:JSON.stringify({revision:c.revision})});'+
 'const result=await response.json();if(!response.ok)throw Error(result.error||"Switch rejected.");'+
 'status.textContent="Switching to "+c.revision.slice(0,7)+". See CMD for compatibility-check progress.";'+
 'for(;;){try{const ready=await fetch(c.prefix+"ready",{cache:"no-store"});if(ready.ok){const next=await ready.json();if(next.instance!==c.instance){if(next.revision!==c.revision)throw Error("Switch failed. The previous revision was restored; see CMD.");open();await leave;return;}}}catch(error){if(error.message.startsWith("Switch failed."))throw error;}await sleep();}'+
 '}).catch(error=>{status.textContent=String(error);const link=document.createElement("a");link.href="/";link.textContent=" Return to workspace";status.append(link);});'+
 '</script>';
}
export function parkedPage(revision){
 id(revision);
 return '<!doctype html><meta charset="utf-8"><title>Omnium · '+revision.slice(0,7)+'</title><body style="background:#111;color:#eee;font:16px system-ui;padding:24px"><p id="status">Workspace parked. Select this tab to resume.</p><script type="module">'+
 takePreviewTurn.toString()+previewAddress.toString()+
 'takePreviewTurn(async()=>{const leave=new Promise(resolve=>addEventListener("pagehide",resolve,{once:true}));location.replace(previewAddress(location.href,'+JSON.stringify(revision)+'));await leave;}).catch(error=>{document.getElementById("status").textContent=String(error);});</script>';
}
function launcherPlugin(registry,group,archives,{revision,root,onSwitch}){
 const token=randomUUID(),instance=randomUUID();let switching=false;
 return {name:'omnium-historical-workspace',enforce:'pre',
  transform(code,moduleId){
   if(moduleId.split('?')[0].replaceAll('\\','/')===join(root,'src','main.ts').replaceAll('\\','/'))return previewSaveBridge(code);
  },
  transformIndexHtml:{order:'pre',handler(html,context){return context.path==='/'||context.path==='/index.html'?replaceEntry(html,revision):html;}},
  configureServer(server){
   server.middlewares.use(async(req,res,next)=>{
    res.setHeader('Content-Security-Policy',"connect-src 'self'; form-action 'none'");
    const reply=(status,data)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(data));};
    const url=new URL(req.url,'http://localhost');
    if(url.pathname===PREFIX+'ready'&&req.method==='GET'){reply(200,{revision,instance});return;}
    const requested=requestedRevision(url);
    if(requested!==null&&req.method==='GET'){
     if(switching){reply(409,{error:'A switch is already in progress.'});return;}
     const trusted=req.headers.host===HOST+':'+PORT&&['none','same-origin',undefined].includes(req.headers['sec-fetch-site']);
     try{
      const target=resolvePreviewRevision(requested,ref=>commit(root,ref),trusted?()=>fetchOrigin(root):undefined);
      if(url.searchParams.get('__omnium_park')==='1'){
       if(!trusted){reply(403,{error:'Open the preview address directly in the historical workspace tab.'});return;}
       res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(parkedPage(target));return;
      }
      if(target===revision){
       if(url.pathname===PREFIX+'switch'){res.statusCode=303;res.setHeader('Location','/?rev='+revision.slice(0,7));res.end();return;}
       return next();
      }
      if(!trusted){reply(403,{error:'Open the switch address directly in the historical workspace tab.'});return;}
      assert(onSwitch,'Start the launcher using its launch command.');
      res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(switchPage(target,instance,token));
     }catch(error){reply(trusted?409:403,{error:trusted?error.message:'Open the switch address directly in the historical workspace tab.'});}
     return;
    }
    if(switching){reply(409,{error:'Workspace switch in progress.'});return;}
    if(url.pathname===PREFIX+'boot.mjs'&&req.method==='GET'){
     res.setHeader('Content-Type','text/javascript; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(browserModule(group,token,revision,instance));return;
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
     reply(200,{data:prepareTransition(registry,group,data,archives)});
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
 const registry=classifyRevision(loadRegistry(dir),revision,current=>{
  const parents=git(root,'show','-s','--format=%P',current);return parents?parents.split(' ')[0]:null;
 },(previous,current)=>checkerReport(root,dir,previous,current),value=>atomicJSON(registryPath,value));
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
  }})]
 });
 await server.listen();
 console.log('Historical revision '+revision.slice(0,7)+' | workspace group '+group.slice(0,7)+' | '+ORIGIN);
 console.log('Switch in the same browser tab using '+ORIGIN+'/?rev=COMMIT');
 console.log('Cloud access is disabled; scene originals are retained.');
 process.send({type:'ready',revision});
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.message);process.exitCode=1;});

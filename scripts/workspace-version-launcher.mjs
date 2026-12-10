// Local historical-workspace launcher. Install once outside the checked-out tree.
import { execFileSync, spawnSync } from 'node:child_process';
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
function browserModule(group,token){
 // The same pure transition implementation is tested in Node and executed in
 // the browser before the historical entry module is imported.
 return [
  'const MARKER='+JSON.stringify(MARKER)+';',
  'const assert='+assert.toString()+';',
  checkSnapshot.toString(),storageSnapshot.toString(),activateGroup.toString(),protectSharedAssets.toString(),
  'const target='+JSON.stringify(group)+',token='+JSON.stringify(token)+';',
  "function fail(error){document.body.replaceChildren();const pre=document.createElement('pre');pre.textContent='Historical workspace not opened: '+String(error);pre.style.whiteSpace='pre-wrap';document.body.append(pre);}",
  "addEventListener('pageshow',event=>{if(event.persisted)location.reload();});",
  "if(!navigator.locks){fail('Web Locks are required; use a current Chromium browser.');}else navigator.locks.request('omnium-historical-workspace',{ifAvailable:true},async lock=>{",
  "if(!lock)throw Error('Close the other historical workspace tab and reload.');",
  "const changed=await activateGroup(localStorage,target,async payload=>{const response=await fetch("+JSON.stringify(PREFIX+'transition')+",{method:'POST',headers:{'content-type':'application/json','x-omnium-launcher':token},body:JSON.stringify(payload)});const result=await response.json();if(!response.ok)throw Error(result.error||'Workspace transition failed.');return result.data;});",
  "if(changed)sessionStorage.clear();protectSharedAssets();",
  "await import('/src/main.ts');",
  "await new Promise(resolve=>addEventListener('pagehide',resolve,{once:true}));",
  "}).catch(fail);"
 ].join('\n');
}
export function replaceEntry(html){
 assert(html.split(ENTRY).length===2,'Unsupported historical entry point; no application was started.');
 return html.replace(ENTRY,'<script type="module" src="'+PREFIX+'boot.mjs"></script>');
}
async function requestJSON(request){
 const chunks=[];let bytes=0;
 for await(const chunk of request){bytes+=chunk.length;assert(bytes<=32*1024*1024,'Workspace transition exceeds its safety limit.');chunks.push(chunk);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function launcherPlugin(registry,group,archives){
 const token=randomUUID();
 return {name:'omnium-historical-workspace',enforce:'pre',
  transformIndexHtml:{order:'pre',handler(html,context){return context.path==='/'||context.path==='/index.html'?replaceEntry(html):html;}},
  configureServer(server){
   server.middlewares.use(async(req,res,next)=>{
    res.setHeader('Content-Security-Policy',"connect-src 'self'; form-action 'none'");
    if(req.url===PREFIX+'boot.mjs'&&req.method==='GET'){
     res.setHeader('Content-Type','text/javascript; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(browserModule(group,token));return;
    }
    if(req.url!==PREFIX+'transition')return next();
    const reply=(status,data)=>{res.statusCode=status;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(data));};
    if(req.method!=='POST'||req.headers.host!==HOST+':'+PORT||req.headers.origin!==ORIGIN||req.headers['x-omnium-launcher']!==token){reply(403,{error:'Untrusted workspace transition.'});return;}
    try{reply(200,{data:prepareTransition(registry,group,await requestJSON(req),archives)});}
    catch(error){reply(409,{error:error instanceof Error?error.message:'Workspace transition failed.'});}
   });
  }
 };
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
 assert(command==='launch','Usage: launcher.mjs install | init REV | register RESULT.json | status | launch REV');
 const revision=commit(root,arg);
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
  plugins:[launcherPlugin(registry,group,diskArchives(join(dir,'saves')))]
 });
 await server.listen();
 console.log('Historical revision '+revision.slice(0,7)+' | workspace group '+group.slice(0,7)+' | '+ORIGIN);
 console.log('Use only this testing address. Close other historical tabs; cloud access is disabled and scene originals are retained.');
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(error=>{console.error(error.message);process.exitCode=1;});

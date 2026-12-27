// Check the installed Codex CLI's actual config parser and app-server RPC contract without making an inference request.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {promisify} from 'node:util';
import {execFile as execFileCallback} from 'node:child_process';
import {tmpdir,homedir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {childEnvironment,sandboxConfig,codexCommand,CODEX_CLIENT,CODEX_PROVIDER} from './codex-document-engine.mjs';

const execFile=promisify(execFileCallback);
const requestedModel=process.argv[2];
const base=process.platform==='win32'
 ? (Object.entries(process.env).find(([key,value])=>key.toUpperCase()==='LOCALAPPDATA'&&value)?.[1]||join(homedir(),'AppData','Local'))
 : join(homedir(),'.local','share');
const home=join(base,'Omnia','CodexRuntimeDiagnostic');
const root=await mkdtemp(join(tmpdir(),'omnia-codex-runtime-check-'));
const cwd=join(root,'workspace');
let child,stderr='',closed;
const clean=value=>String(value||'').replace(/Bearer\s+\S+/gi,'Bearer [redacted]').replace(/(ACCESS_TOKEN|OPENAI_API_KEY|CODEX_API_KEY)(\s*[=:]\s*)[^\s,;]+/gi,'$1$2[redacted]').replace(/[\r\n\t]+/g,' ').slice(0,1200);
const pending=new Map();
let nextId=0;
function request(method,params={}){
 const id=++nextId;
 return new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{pending.delete(id);reject(Error(method+' timed out'));},20000);
  pending.set(id,{resolve,reject,timer});
  child.stdin.write(JSON.stringify({method,id,params})+'\n');
 });
}
try{
 await mkdir(cwd,{recursive:true});await mkdir(home,{recursive:true});
 await writeFile(join(home,'config.toml'),sandboxConfig(process.platform,process.env,{root:cwd,readableRoots:[cwd]}),{mode:0o600});
 const [command,prefix]=await codexCommand();
 const version=await execFile(command,[...prefix,'--version'],{env:childEnvironment(process.env,home,'diagnostic-token-not-used'),timeout:10000,windowsHide:true});
 console.log('Codex CLI: '+clean(version.stdout.trim()||version.stderr.trim()));
 child=spawn(command,[...prefix,'app-server','--listen','stdio://'],{cwd,env:childEnvironment(process.env,home,'diagnostic-token-not-used'),stdio:['pipe','pipe','pipe'],shell:false,windowsHide:true});
 closed=new Promise(resolve=>child.once('close',resolve));
 child.stderr.on('data',chunk=>{stderr=(stderr+chunk.toString()).slice(-12000);});
 child.once('error',error=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error(clean(error.message)));}pending.clear();});
 const lines=createInterface({input:child.stdout});
 lines.on('line',line=>{
  try{
   const message=JSON.parse(line),p=pending.get(message.id);
   if(p){pending.delete(message.id);clearTimeout(p.timer);message.error?p.reject(Error(message.error.message||JSON.stringify(message.error))):p.resolve(message.result);}
  }catch{}
 });
 await request('initialize',{clientInfo:CODEX_CLIENT,capabilities:{experimentalApi:true}});
 console.log('App-server initialize: PASS');
 child.stdin.write(JSON.stringify({method:'initialized',params:{}})+'\n');
 const catalog=await request('model/list',{});
 const models=Array.isArray(catalog.data)?catalog.data:[];
 const selected=requestedModel?models.find(item=>item.model===requestedModel||item.id===requestedModel):models.find(item=>item.isDefault&&!item.hidden)||models.find(item=>!item.hidden);
 if(!selected)throw Error('App-server model/list returned no selectable models: '+JSON.stringify(catalog).slice(0,800));
 const model=selected.model||selected.id;
 console.log('Model catalog: PASS ('+model+')');
 const thread=await request('thread/start',{model,modelProvider:CODEX_PROVIDER,cwd,approvalPolicy:'on-request',permissions:'omnia_read',ephemeral:true});
 if(thread.activePermissionProfile?.id!=='omnia_read')throw Error('Thread started without the requested omnia_read permission profile: '+JSON.stringify(thread.activePermissionProfile||null));
 console.log('Named permission profile: PASS ('+thread.activePermissionProfile.id+')');
 console.log('Codex CLI config parser and app-server RPC baseline: PASS');
}catch(error){
 console.error('Codex runtime baseline: FAIL');
 console.error(clean(error.message));
 const details=clean(stderr);
 if(details)console.error('CLI stderr: '+details);
 process.exitCode=1;
}finally{
 for(const [id,p] of pending){pending.delete(id);clearTimeout(p.timer);p.reject(Error('Diagnostic stopped'));}
 if(child){child.kill();if(closed)await Promise.race([closed,new Promise(resolve=>setTimeout(resolve,3000))]);}
 await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});
}
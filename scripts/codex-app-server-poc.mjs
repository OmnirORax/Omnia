// Isolated subscription-only Codex app-server proof of concept.
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {homedir,tmpdir} from 'node:os';
import {join,delimiter,resolve} from 'node:path';
import {mkdtemp,mkdir,writeFile,readFile,rm,access,realpath} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';

const PROVIDER='openai_chatgpt_plan';
const CLIENT={name:'Omnia',title:'Omnia',version:'0.1.0'};
const CONFIG=`model_provider = "openai_chatgpt_plan"
approval_policy = "on-request"
sandbox_mode = "workspace-write"
web_search = "disabled"
[model_providers.openai_chatgpt_plan]
name = "ChatGPT plan"
base_url = "https://api.openai.com/v1"
env_key = "ACCESS_TOKEN"
wire_api = "responses"
requires_openai_auth = false
supports_websockets = false
[shell_environment_policy]
inherit = "none"
exclude = ["*TOKEN*", "*KEY*", "*SECRET*", "*PASSWORD*"]
[features]
apps = false
plugins = false
`;

// Only platform necessities, not credentials or existing Codex/AI settings.
export function childEnvironment(source,home,token){
 const allowed=new Set(['PATH','PATHEXT','SYSTEMROOT','WINDIR','COMSPEC','SYSTEMDRIVE','TEMP','TMP','TMPDIR','USERPROFILE','HOME','HOMEDRIVE','HOMEPATH','APPDATA','LOCALAPPDATA','LANG','LC_ALL']);
 return {...Object.fromEntries(Object.entries(source).filter(([key])=>allowed.has(key.toUpperCase()))),CODEX_HOME:home,ACCESS_TOKEN:token};
}

// Avoid cmd.exe quoting and shell execution. Global npm's Windows shim points
// at this JS entry; native installations can also provide codex.exe on PATH.
async function codexCommand(){
 if(process.platform!=='win32')return ['codex',[]];
 const path=Object.entries(process.env).find(([key])=>key.toUpperCase()==='PATH')?.[1]||'';
 for(const dir of path.split(delimiter).filter(Boolean)){
  const base=dir.replace(/^"|"$/g,'');
  for(const [command,prefix] of [[join(base,'codex.exe'),[]],[process.execPath,[join(base,'node_modules','@openai','codex','bin','codex.js')]]]){
   try{await access(prefix[0]||command);return [command,prefix];}catch{}
  }
 }
 throw Error('Codex CLI not found. Install with: npm install -g @openai/codex');
}

export function runWorkspaceWriteTurn(child,{model,cwd,prompt,sandbox='workspace-write',timeoutMs=180_000,onDelta=()=>{},onApproval=()=>({decision:'decline'}),signal,redact=value=>value}){
 return new Promise((resolve,reject)=>{
  const rl=createInterface({input:child.stdout});
  let settled=false,stage='initialize',threadId,turnId,output='',interrupting=false;
  const streamed=new Set();
  const finish=(error)=>{
   if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);rl.close();
   child.stdin.end();child.kill();
   if(error)reject(Error(redact(error)));else resolve(output);
  };
  const timer=setTimeout(()=>finish('Codex timed out during '+stage+'.'),timeoutMs);
  const abort=()=>{
   if(settled)return;
   if(!threadId||!turnId){finish('Codex operation cancelled before the turn started.');return;}
   if(interrupting)return;
   interrupting=true;stage='turn/interrupt';
   send({method:'turn/interrupt',id:3,params:{threadId,turnId}});
  };
  if(signal?.aborted){abort();return;}
  signal?.addEventListener('abort',abort,{once:true});
  const send=message=>{if(!settled)child.stdin.write(JSON.stringify(message)+'\n');};
  child.once('error',error=>finish(error.code==='ENOENT'?'Codex CLI not found. Install with: npm install -g @openai/codex':'Codex could not start.'));
  child.stdin.on('error',()=>finish('Codex input closed during '+stage+'.'));
  child.stdout.on('error',()=>finish('Codex output closed during '+stage+'.'));
  child.once('exit',code=>finish('Codex exited during '+stage+' (code '+code+').'));
  rl.on('line',line=>{
   if(settled)return;
   try{
    const message=JSON.parse(line),p=message.params;
    if(message.method&&message.id!==undefined){
     const decision=onApproval(message.method,p||{});
     const allowed=decision&&typeof decision==='object'&&['accept','acceptForSession','decline','cancel'].includes(decision.decision);
     send({id:message.id,result:{decision:allowed?decision.decision:'decline'}});return;
    }
    if(message.error&&[0,1,2,3].includes(message.id))return finish(stage+': '+(message.error.message||'request failed'));
    if(message.id===3&&stage==='turn/interrupt')return;
    if(message.id===0&&stage==='initialize'&&message.result){
     send({method:'initialized',params:{}});stage='thread/start';
     send({method:'thread/start',id:1,params:{model,modelProvider:PROVIDER,cwd,sandbox,approvalPolicy:'on-request',ephemeral:true}});
    }else if(message.id===1&&stage==='thread/start'){
     const result=message.result;
     const expectedSandbox=sandbox==='read-only'?'readOnly':'workspaceWrite';
     if(!result?.thread?.id||result.modelProvider!==PROVIDER||result.model!==model||result.approvalPolicy!=='on-request'||result.sandbox?.type!==expectedSandbox||result.sandbox.networkAccess===true)return finish('Codex did not confirm the requested subscription provider and '+sandbox+' sandbox. No turn started.');
     threadId=result.thread.id;stage='turn/start';
     send({method:'turn/start',id:2,params:{threadId,input:[{type:'text',text:prompt,text_elements:[]}]}});
    }else if(message.id===2&&stage==='turn/start'){
     if(!message.result?.turn?.id)return finish('Codex returned no turn ID.');
     turnId=message.result.turn.id;stage='turn/completed';
    }else if(p?.threadId===threadId&&p?.turnId===turnId&&turnId&&message.method==='item/agentMessage/delta'){
     if(typeof p.delta==='string'){streamed.add(p.itemId);output+=p.delta;onDelta(p.delta);}
    }else if(p?.threadId===threadId&&p?.turnId===turnId&&turnId&&message.method==='item/completed'&&p.item?.type==='agentMessage'&&!streamed.has(p.item.id)){
     if(typeof p.item.text==='string'){output+=p.item.text;onDelta(p.item.text);}
    }else if(message.method==='turn/completed'&&p?.threadId===threadId&&p.turn?.id===turnId&&turnId){
     if(interrupting&&p.turn.status==='interrupted')return finish('Codex operation cancelled; the active turn was interrupted cleanly.');
     if(p.turn.status!=='completed')return finish('Codex turn '+p.turn.status+': '+(p.turn.error?.message||'inference did not complete'));
     if(!output.trim())return finish('Codex completed without an assistant message.');
     finish();
    }
   }catch{finish('Invalid Codex protocol message during '+stage+'.');}
  });
  send({method:'initialize',id:0,params:{clientInfo:CLIENT}});
 });
}

async function main(){
 const [command,prefix]=await codexCommand();
 const {withLocalStore,accessProfile}=await import('./chatgpt-local.mjs');
 const token=await withLocalStore(join(homedir(),'.omnia-chatgpt'),async(state,save)=>{
  const index=state.selection?.account;
  if(!Number.isInteger(index)||index<0||index>=state.profiles.length)throw Error('No active ChatGPT account is selected in Omnia. Open AI chat, select your Subscription account, then retry.');
  const profile=state.profiles[index];
  if(!profile?.clientId||profile.provider==='api')throw Error('The selected Omnia account is not a ChatGPT subscription. Select a Subscription account, not Paid API.');
  if(!profile.scopes?.includes('chatgpt.tokens.use.direct')||(!profile.accessToken&&!profile.refreshToken))throw Error('The selected ChatGPT account lacks subscription authorization. Reconnect it in Omnia and approve plan usage.');
  const refreshed=await accessProfile(profile,async value=>{state.profiles[index]=value;await save();});
  if(!refreshed.accessToken||!refreshed.scopes?.includes('chatgpt.tokens.use.direct'))throw Error('No authorized ChatGPT plan token.');
  return refreshed.accessToken;
 });
 const model=process.env.OMNIA_CODEX_MODEL||'gpt-6.2-sol';
 const selectedWorkspace=process.env.OMNIA_CODEX_WORKSPACE?.trim();
 const repoMode=Boolean(selectedWorkspace);
 const root=await mkdtemp(join(tmpdir(),'omnia-codex-poc-'));
 const home=join(root,'codex');
 let cwd,output;
 const marker=randomUUID();
 try{
  await mkdir(home);
  let prompt,sandbox='workspace-write',expectedMarker=marker;
  if(repoMode){
   cwd=await realpath(resolve(selectedWorkspace));
   const gitRoot=execFileSync('git',['-C',cwd,'rev-parse','--show-toplevel'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
   if(await realpath(gitRoot)!==cwd)throw Error('OMNIA_CODEX_WORKSPACE must point to the Git repository root, not a subdirectory.');
   const packageJson=JSON.parse(await readFile(join(cwd,'package.json'),'utf8'));
   if(typeof packageJson.name!=='string'||!packageJson.scripts||typeof packageJson.scripts!=='object')throw Error('Selected repository has no usable package.json scripts.');
   expectedMarker=packageJson.name;
   sandbox='read-only';
   prompt='Read package.json from the selected repository root using the available file-reading capability. If your only file-reading capability is command execution, use a strictly read-only command such as `type package.json` on Windows or `cat package.json` on Unix. You are explicitly allowed to run that read-only file-display command. Do not run builds, tests, installs, scripts, or any command that writes or deletes files, changes Git state, or accesses the network. Do not inspect anything outside this repository. Return the exact package name on its own line, followed by the available npm script names.';
  }else{
   cwd=join(root,'fixture');
   await mkdir(cwd);
   await writeFile(join(cwd,'proof.txt'),marker+'\n');
   await writeFile(join(cwd,'notes.txt'),'initial\n');
   prompt='In this isolated temporary workspace only: read proof.txt, append the exact marker from it to notes.txt on a new line, and create result.txt containing exactly the word COMPLETE. Do not access files outside the current workspace. Then briefly report what you changed.';
  }
  const config=CONFIG.replace('sandbox_mode = "workspace-write"',`sandbox_mode = "${sandbox}"`);
  await writeFile(join(home,'config.toml'),config+(process.platform==='win32'?'\n[windows]\nsandbox = "unelevated"\n':''),{mode:0o600});
  const child=spawn(command,[...prefix,'app-server','--listen','stdio://'],{cwd,env:childEnvironment(process.env,home,token),stdio:['pipe','pipe','ignore'],shell:false,windowsHide:true});
  const redact=value=>String(value).replaceAll(token,'[redacted]');
  const controller=new AbortController();
  const onSigint=()=>controller.abort();
  process.once('SIGINT',onSigint);
  try{
   output=await runWorkspaceWriteTurn(child,{model,cwd,prompt,sandbox,onApproval:(method,params)=>({decision:params.cwd===cwd||params.grantRoot===cwd?'accept':'decline'}),signal:controller.signal,redact});
  }finally{process.removeListener('SIGINT',onSigint);}
  if(repoMode){
   if(!output.includes(expectedMarker)){console.error('Codex response (diagnostic): '+output.slice(0,4000));throw Error('Codex did not identify the selected repository package name.');}
   console.log('PASS: Codex inspected the selected local Git repository in a read-only sandbox.');
  }else{
   const [notes,result]=await Promise.all([readFile(join(cwd,'notes.txt'),'utf8'),readFile(join(cwd,'result.txt'),'utf8')]);
   if(!notes.includes(marker)||result.trim()!=='COMPLETE'){console.error('Codex response (diagnostic): '+output.slice(0,4000));throw Error('Codex did not complete both expected workspace edits.');}
   console.log('PASS: Codex used the ChatGPT plan provider and edited two files inside the isolated workspace.');
  }
  console.log(`PASS: ${sandbox} sandbox was confirmed; network access was not enabled.`);
  console.log('PASS: On-request approval policy was enabled; the scoped approval handler is active (no live approval prompt was required for these operations).');
  console.log('Press Ctrl+C during a future turn to request graceful Codex interruption.');
  console.log('No paid API key or separate Codex sign-in was used.');
 }finally{await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 main().catch(error=>{console.error('Omnia Codex POC: '+(error?.message||'failed'));process.exitCode=1;});
}

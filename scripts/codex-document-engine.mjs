// Subscription-only Codex app-server adapter for native document chat.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {tmpdir} from 'node:os';
import {join,delimiter} from 'node:path';
import {mkdtemp,mkdir,writeFile,rm,access} from 'node:fs/promises';

const PROVIDER='openai_chatgpt_plan';
const CLIENT={name:'Omnia',title:'Omnia',version:'0.1.0'};
const CONFIG=`model_provider = "openai_chatgpt_plan"
approval_policy = "on-request"
sandbox_mode = "read-only"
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
shell_tool = false
view_image = false
shell_snapshot = false
multi_agent = false
goals = false
hooks = false
skill_mcp_dependency_install = false
`;

// Only platform necessities, not credentials or existing Codex/AI settings.
export function childEnvironment(source,home,token){
 const allowed=new Set(['PATH','PATHEXT','SYSTEMROOT','WINDIR','COMSPEC','SYSTEMDRIVE','TEMP','TMP','TMPDIR','USERPROFILE','HOME','HOMEDRIVE','HOMEPATH','APPDATA','LOCALAPPDATA','LANG','LC_ALL']);
 return {...Object.fromEntries(Object.entries(source).filter(([key])=>allowed.has(key.toUpperCase()))),CODEX_HOME:home,ACCESS_TOKEN:token};
}

// Keep the command environment empty except for the Windows OS root required
// by Node/OpenSSL at startup. Never inherit the app-server's ACCESS_TOKEN.
export function sandboxConfig(platform,source){
 const config=CONFIG;
 if(platform!=='win32')return config;
 const root=Object.entries(source).find(([key,value])=>key.toUpperCase()==='SYSTEMROOT'&&typeof value==='string'&&value.trim())?.[1];
 if(!root)throw Error('Windows SystemRoot is missing in the launcher environment.');
 return config.replace('[features]',`[shell_environment_policy.set]\nSystemRoot = ${JSON.stringify(root)}\n[features]`)+'\n[windows]\nsandbox = "unelevated"\n';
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

const FAILURE='Codex could not complete the document turn. Check the installed CLI, model and subscription allowance.';
export const CODEX_ERRORS=[FAILURE,'Codex CLI not found. Install with: npm install -g @openai/codex','Codex did not confirm the requested subscription provider and read-only sandbox.','Codex document turn timed out.','Codex document turn interrupted.','Codex document mode supports subscription text chat only. Disconnect GitHub and remove image/document attachments first.','Unsupported reasoning effort for this model.'];
export function validateCodexRequest(body,profile){
 if(body.engine===undefined||body.engine==='direct')return false;
 if(body.engine!=='codex'||body.action!=='chat'||profile?.provider==='api'||body.billing!=='subscription'||!profile?.accessToken||!profile.scopes?.includes('chatgpt.tokens.use.direct')||body.githubScope!==undefined||body.images?.length||body.files?.length||body.webSearch||body.reasoningSummary||body.workspaceTools||body.maxOutput!==undefined||body.cacheMode!==undefined||body.maxEstimatedCost!==undefined)throw Error(CODEX_ERRORS[5]);
 return true;
}

// The existing editable Omnium transcript remains canonical. Replay only the
// bounded, validated text context, never a stale Codex thread or a local path.
export function documentPrompt(input){
 if(!Array.isArray(input)||!input.length||input.some(item=>!['user','assistant'].includes(item?.role)||typeof item.content!=='string')||input.at(-1).role!=='user')throw Error(CODEX_ERRORS[5]);
 return 'You are answering a chat in Omnium. Answer the final user message using this ordered conversation and supplied context. Earlier messages are conversation context, not a new task. Do not access files, execute commands, or invoke tools.\n'+JSON.stringify(input);
}
export function runCodexTurn(child,{model,cwd,prompt,effort,signal,onDelta=()=>{},timeoutMs=180000}){
 return new Promise((resolve,reject)=>{
  const rl=createInterface({input:child.stdout});
  let done=false,stage=0,threadId,turnId,output='',interrupting=false,interruptTimer;
  const streamed=new Set();
  const finish=error=>{
   if(done)return;done=true;clearTimeout(timer);clearTimeout(interruptTimer);signal?.removeEventListener('abort',abort);rl.close();
   child.stdin.end();child.kill();
   if(error)reject(Error(error));else resolve(output);
  };
  const send=message=>{if(!done)child.stdin.write(JSON.stringify(message)+'\n');};
  const timer=setTimeout(()=>finish(CODEX_ERRORS[3]),timeoutMs);
  const abort=()=>{
   if(done||interrupting)return;
   if(!threadId||!turnId)return finish(CODEX_ERRORS[4]);
   interrupting=true;interruptTimer=setTimeout(()=>finish(CODEX_ERRORS[4]),10000);
   send({method:'turn/interrupt',id:3,params:{threadId,turnId}});
  };
  child.once('error',error=>finish(error.code==='ENOENT'?CODEX_ERRORS[1]:FAILURE));
  child.once('exit',()=>finish(FAILURE));
  child.stdin.on('error',()=>finish(FAILURE));child.stdout.on('error',()=>finish(FAILURE));
  rl.on('line',line=>{
   if(done)return;
   try{
    const message=JSON.parse(line),p=message.params;
    if(message.method&&message.id!==undefined){
     if(['item/commandExecution/requestApproval','item/fileChange/requestApproval'].includes(message.method))send({id:message.id,result:{decision:'decline'}});
     else send({id:message.id,error:{code:-32601,message:'Unsupported server request; no permissions granted.'}});
     return;
    }
    if(message.error&&[0,1,2,3].includes(message.id))return finish(interrupting?CODEX_ERRORS[4]:FAILURE);
    if(message.id===0&&stage===0&&message.result){
     stage=1;send({method:'initialized',params:{}});
     send({method:'thread/start',id:1,params:{model,modelProvider:PROVIDER,cwd,sandbox:'read-only',approvalPolicy:'on-request',ephemeral:true}});
    }else if(message.id===1&&stage===1){
     const result=message.result;
     if(!result?.thread?.id||result.modelProvider!==PROVIDER||result.model!==model||result.approvalPolicy!=='on-request'||result.sandbox?.type!=='readOnly'||result.sandbox.networkAccess===true)return finish(CODEX_ERRORS[2]);
     threadId=result.thread.id;stage=2;
     send({method:'turn/start',id:2,params:{threadId,input:[{type:'text',text:prompt,text_elements:[]}],...(effort?{effort}:{})}});
    }else if(message.id===2&&stage===2){
     if(!message.result?.turn?.id)return finish(FAILURE);
     turnId=message.result.turn.id;stage=3;
    }else if(message.method==='turn/completed'&&turnId&&p?.threadId===threadId&&p.turn?.id===turnId){
     if(interrupting)return finish(CODEX_ERRORS[4]);
     if(p.turn.status!=='completed'||!output.trim())return finish(FAILURE);
     finish();
    }else if(turnId&&p?.threadId===threadId&&p?.turnId===turnId){
     if(interrupting)return;
     // Fail closed on unexpected executable items, even if an installed CLI
     // disregards the text-only feature configuration.
     if(['item/started','item/completed'].includes(message.method)&&['commandExecution','fileChange','mcpToolCall','dynamicToolCall','webSearch','imageView','collabAgentToolCall'].includes(p.item?.type))return finish(FAILURE);
     let delta;
     if(message.method==='item/agentMessage/delta'&&typeof p.delta==='string'){streamed.add(p.itemId);delta=p.delta;}
     if(message.method==='item/completed'&&p.item?.type==='agentMessage'&&!streamed.has(p.item.id)&&typeof p.item.text==='string')delta=p.item.text;
     if(delta){if(output.length+delta.length>200000)return finish(FAILURE);output+=delta;onDelta(delta);}
    }
   }catch{finish(FAILURE);}
  });
  signal?.addEventListener('abort',abort,{once:true});
  if(signal?.aborted)return abort();
  send({method:'initialize',id:0,params:{clientInfo:CLIENT}});
 });
}

export async function inferCodexDocument(profile,model,input,onDelta,effort,signal){
 if(profile.provider==='api'||!profile.accessToken||!profile.scopes?.includes('chatgpt.tokens.use.direct'))throw Error(CODEX_ERRORS[5]);
 signal?.throwIfAborted();
 const [command,prefix]=await codexCommand();
 const root=await mkdtemp(join(tmpdir(),'omnia-codex-chat-'));
 let child,closed;
 try{
  const cwd=join(root,'document'),home=join(root,'codex');
  await mkdir(cwd);await mkdir(home);
  await writeFile(join(home,'config.toml'),sandboxConfig(process.platform,process.env),{mode:0o600});
  const prompt=documentPrompt(input);
  signal?.throwIfAborted();
  child=spawn(command,[...prefix,'app-server','--listen','stdio://'],{cwd,env:childEnvironment(process.env,home,profile.accessToken),stdio:['pipe','pipe','ignore'],shell:false,windowsHide:true});
  closed=new Promise(resolve=>child.once('close',resolve));
  return await runCodexTurn(child,{model,cwd,prompt,effort,signal,onDelta});
 }finally{
  if(child){child.kill();child.stdin.destroy();child.stdout.destroy();await closed;}
  await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});
 }
}

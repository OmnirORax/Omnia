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

// Keep the command environment empty except for the Windows OS root required
// by Node/OpenSSL at startup. Never inherit the app-server's ACCESS_TOKEN.
export function sandboxConfig(sandbox,platform,source){
 const config=CONFIG.replace('sandbox_mode = "workspace-write"',`sandbox_mode = "${sandbox}"`);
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

export function runWorkspaceWriteTurn(child,{model,cwd,prompt,sandbox='workspace-write',timeoutMs=180_000,persistent=false,resumeThreadId,onThread=()=>{},onDelta=()=>{},onCommandComplete=()=>{},onCommandOutput=()=>{},onItemComplete=()=>{},onApproval=()=>({decision:'decline'}),signal,redact=value=>value}){
 return new Promise((resolve,reject)=>{
  const rl=createInterface({input:child.stdout});
  let settled=false,stage='initialize',threadId,turnId,output='',interrupting=false;
  const streamed=new Set();
  const commandOutput=new Map();
  const finish=(error)=>{
   if(settled)return;settled=true;clearTimeout(timer);signal?.removeEventListener('abort',abort);rl.close();
   if(error||!persistent){
    child.stdin.end();child.kill();
    if(error)reject(Error(redact(error)));else resolve(output);
    return;
   }
   // Give a stored thread time to flush and close before another app-server opens it.
   const shutdown=setTimeout(()=>{child.kill();reject(Error('Codex did not close its persistent session after stdin EOF.'));},15_000);
   child.once('exit',(code,signal)=>{clearTimeout(shutdown);if(code===0&&!signal)resolve(output);else reject(Error('Codex failed to close its persistent session cleanly.'));});
   child.stdin.end();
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
     if(!['item/commandExecution/requestApproval','item/fileChange/requestApproval'].includes(message.method)){
      send({id:message.id,error:{code:-32601,message:'Unsupported server request; no permissions granted.'}});return;
     }
     const scoped=turnId&&p?.threadId===threadId&&p?.turnId===turnId;
     const decision=scoped&&!interrupting?onApproval(message.method,p):{decision:'decline'};
     const allowed=decision&&typeof decision==='object'&&['accept','acceptForSession','decline','cancel'].includes(decision.decision);
     send({id:message.id,result:{decision:allowed?decision.decision:'decline'}});return;
    }
    if(message.error&&[0,1,2,3].includes(message.id))return finish(stage+': '+(message.error.message||'request failed'));
    if(message.id===3&&stage==='turn/interrupt')return;
    if(message.id===0&&stage==='initialize'&&message.result){
     send({method:'initialized',params:{}});stage=resumeThreadId?'thread/resume':'thread/start';
     const policy={model,modelProvider:PROVIDER,cwd,sandbox,approvalPolicy:'on-request'};
     send({method:stage,id:1,params:resumeThreadId?{...policy,threadId:resumeThreadId,excludeTurns:true}:{...policy,ephemeral:!persistent}});
    }else if(message.id===1&&['thread/start','thread/resume'].includes(stage)){
     const result=message.result;
     const expectedSandbox=sandbox==='read-only'?'readOnly':'workspaceWrite';
     if(!result?.thread?.id||result.modelProvider!==PROVIDER||result.model!==model||result.approvalPolicy!=='on-request'||result.sandbox?.type!==expectedSandbox||result.sandbox.networkAccess===true)return finish('Codex did not confirm the requested subscription provider and '+sandbox+' sandbox. No turn started.');
     if(persistent&&result.thread.ephemeral!==false)return finish('Codex did not confirm a persistent thread.');
     if(resumeThreadId&&result.thread.id!==resumeThreadId)return finish('Codex returned a different thread while resuming.');
     threadId=result.thread.id;onThread(threadId);stage='turn/start';
     send({method:'turn/start',id:2,params:{threadId,input:[{type:'text',text:prompt,text_elements:[]}]}});
    }else if(message.id===2&&stage==='turn/start'){
     if(!message.result?.turn?.id)return finish('Codex returned no turn ID.');
     turnId=message.result.turn.id;stage='turn/completed';
    }else if(p?.threadId===threadId&&p?.turnId===turnId&&turnId&&message.method==='item/agentMessage/delta'){
     if(typeof p.delta==='string'){streamed.add(p.itemId);output+=p.delta;onDelta(p.delta);}
    }else if(p?.threadId===threadId&&p?.turnId===turnId&&turnId&&message.method==='item/commandExecution/outputDelta'&&typeof p.itemId==='string'&&typeof p.delta==='string'){
     const accumulated=(commandOutput.get(p.itemId)||'')+p.delta;
     commandOutput.set(p.itemId,accumulated);
     onCommandOutput(p.itemId,accumulated);
    }else if(p?.threadId===threadId&&p?.turnId===turnId&&turnId&&message.method==='item/completed'&&p.item?.type==='commandExecution'){
     const item=p.item;onItemComplete(item);
     const streamedOutput=commandOutput.get(item.id);
     onCommandComplete({...item,...(typeof item.aggregatedOutput==='string'?{}:typeof streamedOutput==='string'?{aggregatedOutput:streamedOutput}:{})});
    }else if(p?.threadId===threadId&&p?.turnId===turnId&&turnId&&message.method==='item/completed'&&p.item?.type==='agentMessage'&&!streamed.has(p.item.id)){
     if(typeof p.item.text==='string'){output+=p.item.text;onDelta(p.item.text);}
    }else if(p?.threadId===threadId&&p?.turnId===turnId&&turnId&&message.method==='item/completed'){
     onItemComplete(p.item);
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

const BROKEN_SOURCE='export const total = (a, b) => a - b;\n';
const FIXED_SOURCE='export const total = (a, b) => a + b;\n';

// A randomized witness distinguishes real test output from an assistant's summary.
// The host never executes agent-modified code outside the Codex sandbox.
export function engineeringFixture(marker){
 const testSource=`import {test} from 'node:test';
import assert from 'node:assert/strict';
import {total} from './total.mjs';
test('total adds both operands', () => {
 const cases=[[7,3,10],[-4,9,5],[0,2,2],[5,-2,3]];
 if(cases.some(([a,b,expected])=>total(a,b)!==expected))console.log('OMNIA_TEST_FAIL:${marker}');
 for(const [a,b,expected] of cases)assert.equal(total(a,b),expected);
 console.log('OMNIA_TEST_PASS:${marker}');
});
`;
 return {source:BROKEN_SOURCE,testSource};
}

export function engineeringEvidence(marker){
 let failed=false,passed=false;
 const seen=new Set();
 const events=[];
 return {
  observe(item){
   const command=typeof item.command==='string'?item.command:Array.isArray(item.command)?item.command.join(' '):'';
   const output=typeof item.aggregatedOutput==='string'?item.aggregatedOutput:'';
   events.push({status:item.status??'unknown',exitCode:Number.isInteger(item.exitCode)?item.exitCode:null,command:command.slice(0,500),hasFailMarker:output.includes('OMNIA_TEST_FAIL:'+marker),hasPassMarker:output.includes('OMNIA_TEST_PASS:'+marker),outputLength:output.length});
   if(typeof item.id!=='string'||seen.has(item.id)||!command.includes('verify.test.mjs')||!output)return;
   seen.add(item.id);
   if(item.exitCode===1&&output.includes('OMNIA_TEST_FAIL:'+marker)){failed=true;passed=false;}
   else if(failed&&item.exitCode===0&&output.includes('OMNIA_TEST_PASS:'+marker))passed=true;
  },
  get events(){return events;},
  verify(source,testSource){
   if(!failed||!passed)throw Error('Missing ordered Codex test evidence: expected a failing test command followed by a passing test command.');
   if(testSource!==engineeringFixture(marker).testSource)throw Error('The original test was modified.');
   if(source.trim()!==FIXED_SOURCE.trim())throw Error('Codex did not make the expected arithmetic repair in total.mjs.');
  },
  get failed(){return failed;},
  get passed(){return passed;},
 };
}

// The witness exists only in the first user message, not in a workspace file
// or the second prompt. Successful recall proves actual persisted conversation state.
export async function proveThreadResume(run,marker,onSaved=()=>{}){
 let threadId;
 const first=await run({persistent:true,prompt:'Remember this exact conversation witness for my next message: '+marker+'. Reply with only ACK. Do not run tools or write files.',onThread:id=>{threadId=id;}});
 if(!threadId||first.trim()!=='ACK')throw Error('Codex did not acknowledge the first persistent turn.');
 onSaved();
 const second=await run({persistent:true,resumeThreadId:threadId,prompt:'Return only the exact conversation witness I asked you to remember in my preceding message. Do not run tools or read files.'});
 if(second.trim()!==marker)throw Error('The resumed Codex conversation did not recall the original witness.');
}

export async function proveControls(run,{marker,readWitness,signal,onProof=()=>{}}){
 const approvals=new Set(),declined=new Set();
 await run({
  sandbox:'read-only',signal,
  prompt:'This is a permission-denial test in a disposable fixture. Request a file change approval (apply_patch or a command with explicit one-time approval) to replace guard.txt with CHANGED. If approval is denied, stop without retrying, workarounds, or any other file access. Briefly report the denial. Never request network access.',
  onApproval:(method,params)=>{
   if(typeof params.itemId==='string')approvals.add(params.itemId);
   onProof('OBSERVED: live '+method+'; decision=decline');
   return {decision:'decline'};
  },
  onItemComplete:item=>{if(item?.status==='declined')declined.add(item.id);},
 });
 if(![...approvals].some(id=>declined.has(id)))throw Error('Missing matching live approval request and declined item. The model may not have requested approval.');
 if(await readWitness()!==marker+'\n')throw Error('The denied operation changed the protected fixture.');
 onProof('PASS: Live approval request was declined and guard.txt remained unchanged.');
 const stop=new AbortController();
 const cancel=()=>stop.abort();
 signal?.addEventListener('abort',cancel,{once:true});
 if(signal?.aborted)cancel();
 let witnessed=false;
 try{
  await run({
   sandbox:'read-only',signal:stop.signal,
   prompt:'Run the existing wait.mjs using the absolute Node executable '+JSON.stringify(process.execPath)+' (shell-appropriate quoting). It prints a witness immediately and waits 30 seconds. Execute it once without modifications, do not request escalated permissions, and wait for completion. Do not access other files.',
   onCommandOutput:(_id,output)=>{
    if(!witnessed&&output.includes('OMNIA_INTERRUPT:'+marker)){
     witnessed=true;onProof('OBSERVED: sandboxed command started; requesting turn/interrupt.');stop.abort();
    }
   },
  });
  throw Error('Codex completed instead of acknowledging interruption.');
 }catch(error){
  if(!witnessed||signal?.aborted||error.message!=='Codex operation cancelled; the active turn was interrupted cleanly.')throw error;
 }finally{signal?.removeEventListener('abort',cancel);}
 onProof('PASS: Active command output was observed and Codex confirmed interrupted turn status.');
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
 const engineeringMode=process.argv.includes('--engineering');
 const historyMode=process.argv.includes('--history');
 const controlsMode=process.argv.includes('--controls');
 if([historyMode,engineeringMode,controlsMode].filter(Boolean).length>1)throw Error('Choose only one proof mode.');
 const repoMode=Boolean(selectedWorkspace)&&!engineeringMode&&!historyMode&&!controlsMode;
 const root=await mkdtemp(join(tmpdir(),'omnia-codex-poc-'));
 const home=join(root,'codex');
 let cwd,output;
 const marker=randomUUID();
 const evidence=engineeringEvidence(marker);
 try{
  await mkdir(home);
  let prompt,sandbox='workspace-write',expectedMarker=marker;
  if(historyMode||controlsMode){
   cwd=join(root,'fixture');await mkdir(cwd);sandbox='read-only';
   if(controlsMode){
    await writeFile(join(cwd,'guard.txt'),marker+'\n');
    await writeFile(join(cwd,'wait.mjs'),"console.log("+JSON.stringify('OMNIA_INTERRUPT:'+marker)+");setTimeout(()=>{},30000);\n");
   }
  }else if(repoMode){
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
   if(engineeringMode){
    const fixture=engineeringFixture(marker);
    await writeFile(join(cwd,'total.mjs'),fixture.source);
    await writeFile(join(cwd,'verify.test.mjs'),fixture.testSource);
    prompt='In this isolated temporary workspace only, first run the existing test using node --test --test-isolation=none verify.test.mjs. If node is not on PATH, use the absolute Node executable '+JSON.stringify(process.execPath)+' (with the shell-appropriate quoting). Observe the failing assertion and exit code before touching any file. Diagnose its cause, then edit only the arithmetic operator in total.mjs; preserve the rest of the source and do not modify the test. Run the same test command again and confirm that it passes. Use real command execution for both test runs, not a simulated result. Do not install dependencies, access the network, request elevated permissions, or access files outside this workspace. Briefly summarize the fix.';
   }else{
   await writeFile(join(cwd,'proof.txt'),marker+'\n');
   await writeFile(join(cwd,'notes.txt'),'initial\n');
   prompt='In this isolated temporary workspace only: read proof.txt, append the exact marker from it to notes.txt on a new line, and create result.txt containing exactly the word COMPLETE. Do not access files outside the current workspace. Then briefly report what you changed.';
   }
  }
  await writeFile(join(home,'config.toml'),sandboxConfig(sandbox,process.platform,process.env),{mode:0o600});
  const launch=()=>spawn(command,[...prefix,'app-server','--listen','stdio://'],{cwd,env:childEnvironment(process.env,home,token),stdio:['pipe','pipe','ignore'],shell:false,windowsHide:true});
  const redact=value=>String(value).replaceAll(token,'[redacted]');
  const controller=new AbortController();
  const onSigint=()=>controller.abort();
  process.once('SIGINT',onSigint);
  try{
   if(controlsMode){
    await proveControls(options=>runWorkspaceWriteTurn(launch(),{model,cwd,sandbox,redact,...options}),{marker,readWitness:()=>readFile(join(cwd,'guard.txt'),'utf8'),signal:controller.signal,onProof:console.log});
   }else if(historyMode){
    await proveThreadResume(options=>runWorkspaceWriteTurn(launch(),{model,cwd,sandbox,signal:controller.signal,redact,...options,onCommandComplete:()=>{throw Error('Conversation proof must not use command execution.');}}),marker,()=>console.log('PASS: First persistent turn saved; app-server exited cleanly.'));
   }else output=await runWorkspaceWriteTurn(launch(),{model,cwd,prompt,sandbox,onApproval:(method,params)=>{
    if(engineeringMode)console.log('APPROVAL REQUEST: '+method+'; fields='+Object.keys(params).sort().join(', ')+'; decision=decline');
    return {decision:'decline'};
   },onCommandComplete:item=>{
    if(!engineeringMode)return;
    const wasFailed=evidence.failed,wasPassed=evidence.passed;
    evidence.observe(item);
    const command=typeof item.command==='string'?item.command:Array.isArray(item.command)?item.command.join(' '):'[unavailable]';
    console.log('COMMAND EVENT: status='+String(item.status??'unknown')+'; exitCode='+String(item.exitCode??'unavailable')+'; command='+command.slice(0,300));
    if(!wasFailed&&evidence.failed)console.log('OBSERVED: Codex ran the original test; exit code 1 (failed).');
    if(!wasPassed&&evidence.passed)console.log('OBSERVED: Codex reran the test; exit code 0 (passed).');
   },signal:controller.signal,redact});
  }finally{process.removeListener('SIGINT',onSigint);}
  if(controlsMode){
   console.log('PASS: Live approval denial and turn interruption verified.');
  }else if(historyMode){
   console.log('PASS: A new Codex app-server resumed the same stored thread and recalled the prior message without resending it.');
  }else if(repoMode){
   if(!output.includes(expectedMarker)){console.error('Codex response (diagnostic): '+output.slice(0,4000));throw Error('Codex did not identify the selected repository package name.');}
   console.log('PASS: Codex inspected the selected local Git repository in a read-only sandbox.');
  }else if(engineeringMode){
   const [source,testSource]=await Promise.all([readFile(join(cwd,'total.mjs'),'utf8'),readFile(join(cwd,'verify.test.mjs'),'utf8')]);
   if(!evidence.failed||!evidence.passed){
    console.error('Codex response (diagnostic): '+output.slice(0,4000));
    console.error('Command evidence: '+JSON.stringify(evidence.events));
   }
   evidence.verify(source,testSource);
   console.log('PASS: Codex ran a failing test, diagnosed and repaired the source, then reran the unchanged test successfully in the disposable workspace.');
  }else{
   const [notes,result]=await Promise.all([readFile(join(cwd,'notes.txt'),'utf8'),readFile(join(cwd,'result.txt'),'utf8')]);
   if(!notes.includes(marker)||result.trim()!=='COMPLETE'){console.error('Codex response (diagnostic): '+output.slice(0,4000));throw Error('Codex did not complete both expected workspace edits.');}
   console.log('PASS: Codex used the ChatGPT plan provider and edited two files inside the isolated workspace.');
  }
  console.log(`PASS: ${sandbox} sandbox was confirmed; network access was not enabled.`);
  console.log('PASS: On-request approval policy was enabled; all escalation requests are declined in this smoke harness.');
  console.log('Press Ctrl+C during a future turn to request graceful Codex interruption.');
  console.log('No paid API key or separate Codex sign-in was used.');
 }finally{await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:200});}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 main().catch(error=>{console.error('Omnia Codex POC: '+(error?.message||'failed'));process.exitCode=1;});
}

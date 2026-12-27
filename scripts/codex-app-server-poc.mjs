// Isolated Codex app-server proof of concept.
// Reuses Omnia's existing ChatGPT subscription OAuth credentials.
// Read-only first milestone: no repository writes, API key, or separate sign-in.
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {withLocalStore,accessProfile} from './chatgpt-local.mjs';

const MODEL=process.env.OMNIA_CODEX_MODEL||'gpt-6.2-sol';
const CLIENT={name:'Omnia',title:'Omnia',version:'0.1.0'};
const timeoutMs=180_000;

async function main(){
 const prompt=process.argv.slice(2).join(' ').trim()||'Inspect this repository read-only. Summarize its architecture and identify its package manager and test command. Do not modify files.';
 await withLocalStore(join(homedir(),'.omnia-chatgpt'),async(state,save)=>{
  const index=state.profiles.findIndex(p=>p?.scopes?.includes('chatgpt.tokens.use.direct')&&p?.accessToken);
  if(index<0)throw Error('No saved ChatGPT subscription connection. Connect ChatGPT in Omnia first.');
  const profile=await accessProfile(state.profiles[index],async value=>{state.profiles[index]=value;await save();});
  const args=['app-server','--listen','stdio://',
   '-c','model_provider="openai_chatgpt_plan"',
   '-c','model_providers.openai_chatgpt_plan.name="ChatGPT plan"',
   '-c','model_providers.openai_chatgpt_plan.base_url="https://api.openai.com/v1"',
   '-c','model_providers.openai_chatgpt_plan.env_key="ACCESS_TOKEN"',
   '-c','model_providers.openai_chatgpt_plan.wire_api="responses"',
   '-c','model_providers.openai_chatgpt_plan.requires_openai_auth=false',
   '-c','model_providers.openai_chatgpt_plan.supports_websockets=false',
   '-c','model_provider="openai_chatgpt_plan"'];
  const child=spawn('codex',args,{cwd:process.cwd(),env:{...process.env,ACCESS_TOKEN:profile.accessToken},stdio:['pipe','pipe','inherit'],shell:process.platform==='win32'});
  let nextId=0,threadId,turnId,finished=false,output='';
  const pending=new Map();
  const fail=(error)=>{if(finished)return;finished=true;clearTimeout(timer);child.kill();throw error;};
  const timer=setTimeout(()=>{if(!finished){finished=true;child.kill();console.error('Codex app-server timed out.');process.exitCode=1;}},timeoutMs);
  const send=(message)=>child.stdin.write(JSON.stringify(message)+'\\n');
  const rl=createInterface({input:child.stdout});
  const done=new Promise((resolve,reject)=>{
   child.once('error',error=>{clearTimeout(timer);reject(error.code==='ENOENT'?Error('Codex CLI not found. Install it with: npm install -g @openai/codex'):error);});
   child.once('exit',code=>{if(!finished){clearTimeout(timer);reject(Error('Codex app-server exited before completing the turn (code '+code+').'));}});
   rl.on('line',line=>{
    let message;try{message=JSON.parse(line);}catch{clearTimeout(timer);child.kill();reject(Error('Codex app-server emitted invalid JSONL.'));return;}
    if(message.error){clearTimeout(timer);child.kill();reject(Error(message.error.message||'Codex app-server request failed.'));return;}
    if(message.id===0&&message.result){
     send({method:'initialized',params:{}});
     send({method:'thread/start',id:1,params:{model:MODEL}});
    }else if(message.id===1&&message.result?.thread?.id){
     threadId=message.result.thread.id;
     send({method:'turn/start',id:2,params:{threadId,input:[{type:'text',text:prompt}]}});
    }else if(message.id===2&&message.result?.turn?.id){
     turnId=message.result.turn.id;
    }else if(message.method==='item/agentMessage/delta'){
     const delta=message.params?.delta;if(typeof delta==='string'){output+=delta;process.stdout.write(delta);}
    }else if(message.method==='item/completed'&&message.params?.item?.type==='agentMessage'&&!output){
     const text=message.params.item.text;if(typeof text==='string'){output+=text;process.stdout.write(text);}
    }else if(message.method==='turn/completed'){
     const turn=message.params?.turn;
     if(turn?.status!=='completed'||(threadId&&message.params?.threadId!==threadId)||(turnId&&turn.id!==turnId)){
      clearTimeout(timer);child.kill();reject(Error('Codex turn did not complete successfully.'));return;
     }
     finished=true;clearTimeout(timer);child.stdin.end();rl.close();
     resolve();
    }else if(message.method&&message.id!==undefined){
     // The first proof is read-only. Deny any server-initiated permission request.
     send({id:message.id,error:{code:-32000,message:'Denied by Omnia read-only proof of concept.'}});
    }
   });
   send({method:'initialize',id:nextId++,params:{clientInfo:CLIENT}});
  });
  await done;
  if(!output.trim())throw Error('Codex completed without returning an assistant message.');
  console.log('\\n\\nCodex app-server completed using the existing ChatGPT subscription.');
  console.log('Workspace: '+process.cwd());
  console.log('Mode: read-only proof of concept');
 });
}
main().catch(error=>{console.error('Omnia Codex POC: '+(error?.message||'failed'));process.exitCode=1;});

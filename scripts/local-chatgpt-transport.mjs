import {homedir} from 'node:os';
import {join} from 'node:path';
import {withLocalStore,accessProfile,listModels,infer,reasoningChoices} from './chatgpt-local.mjs';
import {trustedLocal} from './local-draft-transport.mjs';

// Only known runtime messages cross the local HTTP boundary. Never return raw
// filesystem errors, credentials, request payloads or arbitrary exception text.
export function chatFailure(error,stage){
 const message=error instanceof Error?error.message:'';
 const known=['Unsupported reasoning effort for this model.','ChatGPT plan usage is not enabled.','ChatGPT plan permission is not enabled. Sign in again and approve plan usage.','Sign in again to renew your ChatGPT connection.','ChatGPT plan permission is no longer enabled.','Unexpected model catalog.','Invalid token response.','Invalid local ChatGPT connection store.','Another ChatGPT session is active, or a previous session left a lock. Close it before removing session.lock.','ChatGPT plan usage limit or rate limit reached. Manage usage at https://chatgpt.com/settings/usage.','Inference event too large.'];
 let detail;
 if(error instanceof SyntaxError)detail='Invalid JSON in local or provider response.';
 else if(known.includes(message)||/^OpenAI request failed \(HTTP \d{3}\)\.$/.test(message)||/^(Inference (request failed|did not complete successfully|stream ended before completion)|Expected an inference event stream|Invalid inference event JSON)\. \(HTTP \d{3};/.test(message))detail=message;
 else if(error?.name==='TimeoutError'||error?.name==='AbortError')detail='Request timed out or was interrupted.';
 else if(message==='fetch failed'){
  const code=error.cause?.code;
  detail='Network request failed'+(typeof code==='string'&&/^[A-Z0-9_]{1,40}$/.test(code)?' ('+code+')':'')+'.';
 }else detail='Unexpected runtime failure'+(error instanceof TypeError?' (TypeError)':'')+'.';
 return 'ChatGPT '+stage+': '+detail;
}

export function modelCatalog(load=listModels){
 const catalogs=new Map();
 return {
  async refresh(profile){const models=await load(profile);catalogs.set(profile.subject,models);return models;},
  allows(profile,model){return catalogs.get(profile.subject)?.some(m=>m.slug===model)??false;}
 };
}

export function localChatGPTPlugin(){
 const catalog=modelCatalog();
 return {name:'omnium-local-chatgpt',apply:'serve',configureServer(server){
  server.middlewares.use(async(req,res,next)=>{
   if(req.url!=='/api/local-chatgpt')return next();
   const reply=(status,data)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));};
   if(!trustedLocal(req)||req.method!=='POST'||req.headers['x-omnium-chatgpt']!=='1'||req.headers['content-type']!=='application/json')return reply(403,{error:'Local ChatGPT requires a same-origin workspace request.'});
   let stage='request';
   const controller=new AbortController();res.once('close',()=>controller.abort());
   try{
    let size=0;const chunks=[];
    for await(const chunk of req.iterator({destroyOnReturn:false})){size+=chunk.length;if(size>1000000){req.resume();return reply(413,{error:'Chat request too large.'});}chunks.push(chunk);}
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    stage='credential store';
    await withLocalStore(join(homedir(),'.omnia-chatgpt'),async(state,save)=>{
     if(body.action==='accounts')return reply(200,{accounts:state.profiles.map((p,index)=>({index,name:p.email||'Connection '+(index+1)})).filter((_,index)=>state.profiles[index].accessToken)});
     const index=body.account;
     if(!Number.isInteger(index)||!state.profiles[index]?.accessToken)return reply(400,{error:'Select a saved ChatGPT connection.'});
     stage='authorization';
     const profile=await accessProfile(state.profiles[index],async value=>{state.profiles[index]=value;await save();});
     if(body.action==='models'){
      stage='model catalog';
      const models=await catalog.refresh(profile);
      return reply(200,{models:models.map(m=>({...m,efforts:reasoningChoices(m.slug)}))});
     }
     if(body.action!=='chat'||!catalog.allows(profile,body.model)||!Array.isArray(body.input)||!body.input.length||body.input.length>200||body.input.some(m=>!m||!['user','assistant'].includes(m.role)||typeof m.content!=='string'||!m.content.trim())||body.input.at(-1).role!=='user')return reply(400,{error:'Invalid chat request.'});
     stage='inference';
     controller.signal.throwIfAborted();
     res.writeHead(200,{'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store','x-accel-buffering':'no'});
     res.flushHeaders();
     const emit=data=>{if(!res.destroyed)res.write(JSON.stringify(data)+'\n');};
     const result=await infer(profile,body.model,body.input,delta=>emit({delta}),undefined,body.effort,controller.signal);
     emit({text:result});res.end();
    });
   }catch(error){if(!res.destroyed&&!res.headersSent)reply(502,{error:chatFailure(error,stage)});else if(!res.destroyed)res.end(JSON.stringify({error:chatFailure(error,stage)})+'\n');}
  });
 }};
}

import {homedir} from 'node:os';
import {join} from 'node:path';
import {withLocalStore,accessProfile,listModels,infer,reasoningChoices} from './chatgpt-local.mjs';
import {trustedLocal} from './local-draft-transport.mjs';

export function localChatGPTPlugin(){
 return {name:'omnium-local-chatgpt',apply:'serve',configureServer(server){
  server.middlewares.use(async(req,res,next)=>{
   if(req.url!=='/api/local-chatgpt')return next();
   const reply=(status,data)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));};
   if(!trustedLocal(req)||req.method!=='POST'||req.headers['x-omnium-chatgpt']!=='1'||req.headers['content-type']!=='application/json')return reply(403,{error:'Local ChatGPT requires a same-origin workspace request.'});
   try{
    let size=0;const chunks=[];
    for await(const chunk of req.iterator({destroyOnReturn:false})){size+=chunk.length;if(size>1000000){req.resume();return reply(413,{error:'Chat request too large.'});}chunks.push(chunk);}
    const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));
    await withLocalStore(join(homedir(),'.omnia-chatgpt'),async(state,save)=>{
     if(body.action==='accounts')return reply(200,{accounts:state.profiles.map((p,index)=>({index,name:p.email||'Connection '+(index+1)})).filter((_,index)=>state.profiles[index].accessToken)});
     const index=body.account;
     if(!Number.isInteger(index)||!state.profiles[index]?.accessToken)return reply(400,{error:'Select a saved ChatGPT connection.'});
     const profile=await accessProfile(state.profiles[index],async value=>{state.profiles[index]=value;await save();});
     const models=await listModels(profile);
     if(body.action==='models')return reply(200,{models:models.map(m=>({...m,efforts:reasoningChoices(m.slug)}))});
     if(body.action!=='chat'||!models.some(m=>m.slug===body.model)||!Array.isArray(body.input)||!body.input.length||body.input.length>200||body.input.some(m=>!m||!['user','assistant'].includes(m.role)||typeof m.content!=='string'||!m.content.trim())||body.input.at(-1).role!=='user')return reply(400,{error:'Invalid chat request.'});
     const result=await infer(profile,body.model,body.input,()=>{},fetch,body.effort);
     return reply(200,{text:result});
    });
   }catch(error){if(!res.headersSent)reply(502,{error:error instanceof SyntaxError?'Invalid local ChatGPT data.':String(error.message).startsWith('Inference ')?error.message:'ChatGPT connection unavailable. Close any active ChatGPT terminal session and check your saved connection.'});}
  });
 }};
}

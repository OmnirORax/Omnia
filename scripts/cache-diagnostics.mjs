import {randomUUID} from 'node:crypto';
import {infer,reasoningChoices} from './chatgpt-local.mjs';
import {estimateApiCost,supportsCacheBreakpoints} from './openai-api-models.mjs';

export const cacheScenarios=['repeat','delta','snapshot','effort','breakpoint'];

export async function diagnoseCache(profile,model,effort,scenario,signal,request=infer,onUsage=()=>{}){
 const api=profile.provider==='api';
 const alternative=reasoningChoices(model).find(value=>value!==effort);
 if(scenario==='effort'&&(!effort||!alternative))return {rows:[],unsupported:'Select a specific reasoning effort on a model with multiple efforts.'};
 if(scenario==='breakpoint'&&(!api||!supportsCacheBreakpoints(model)))return {rows:[],unsupported:'Explicit breakpoints are unavailable for this account and model.'};
 const source='Synthetic fixture '+randomUUID()+'\n'+Array.from({length:420},(_,i)=>'Sample record '+i+' contains a blue lamp and a wooden table.').join('\n');
 const prompt={role:'user',content:'Reply with the single word OK.'};
 const rows=[];
 for(let index=0;index<2;index++){
  signal?.throwIfAborted();
  const text=index&&scenario==='snapshot'?source.replace('blue','green'):source;
  const snapshot={role:'user',content:scenario==='breakpoint'?[{type:'input_text',text,prompt_cache_breakpoint:{mode:'explicit',ttl:'30m'}}]:text};
  const input=[snapshot,...(index&&scenario==='delta'?[{role:'user',content:'Delta: Record 12 now contains a red lamp.'}]:[]),prompt];
  const started=performance.now();
  let usage,limited=false,failed=false;
  try{
   await request(profile,model,input,()=>{},undefined,index&&scenario==='effort'?alternative:effort,signal,value=>{usage=value;},api?256:undefined,()=>{limited=true;},scenario==='breakpoint'?'marked':undefined);
  }catch{failed=true;}
  const cost=api&&usage?estimateApiCost(model,usage):undefined;
  if(api)onUsage(cost);
  if(signal?.aborted)signal.throwIfAborted();
  const {input:total,cached}=usage??{};
  rows.push({label:index?'Comparison':'Baseline',effort:index&&scenario==='effort'?alternative:effort,
   ms:Math.round(performance.now()-started),cached,fresh:total!==undefined&&cached!==undefined?total-cached:undefined,cost,
   status:failed?'Failed':limited?'Output limit reached':'Completed'});
  if(failed)break;
 }
 return {rows};
}

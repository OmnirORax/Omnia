// Standard synchronous Responses rates, USD per million tokens, checked 2026-12-27.
// https://developers.openai.com/api/docs/pricing
// https://developers.openai.com/api/docs/guides/prompt-caching
const model=(slug,name,input,cached,output,contextWindow=1050000,long=true)=>({slug,name,contextWindow,maxOutput:128000,cacheBreakpoints:slug!=='chat-latest',input,cached,output,long});
export const apiModels=[
 model('gpt-6.2-sol','GPT-6.2 Sol',2,.1,10),
 model('gpt-6.3-astra','GPT-6.3 Astra',8,.4,40),
 model('gpt-6.2-astra','GPT-6.2 Astra',8,.4,40),
 model('gpt-6.1-terra','GPT-6.1 Terra',1,.05,5),
 model('gpt-6-luna','GPT-6 Luna',.1,.01,.5),
 model('chat-latest','ChatGPT Instant (latest)',5,.5,30,400000,false)
];
export const validOutputLimit=value=>Number.isSafeInteger(value)&&value>=16&&value<=128000;
const count=v=>Number.isSafeInteger(v)&&v>=0;
export function estimateApiCost(slug,usage){
 const m=apiModels.find(m=>m.slug===slug);
 if(!m||!count(usage.input)||!count(usage.output)||!count(usage.cached))return undefined;
 const writes=usage.cacheWrite??(m.long?undefined:0);
 if(!count(writes)||usage.cached+writes>usage.input)return undefined;
 if(!m.long&&writes)return undefined;
 const short=usage.cacheWrite30m??0,long=usage.cacheWrite12h??0;
 if(!count(short)||!count(long)||short+long!==writes)return undefined;
 const factor=m.long&&usage.input>272000?2:1,outputFactor=factor===2?1.5:1;
 return ((usage.input-usage.cached-writes)*m.input*factor+usage.cached*m.cached*factor+
  (short*1.25+long*2.5)*m.input*factor+usage.output*m.output*outputFactor)/1000000;
}

export const supportsCacheBreakpoints=slug=>apiModels.some(m=>m.slug===slug&&m.cacheBreakpoints);
export const validCacheTtl=value=>value==='30m'||value==='12h';

 // An illustrative text-only quote, not an invoice or a token count. The caller
 // supplies the existing UTF-8/JSON budget proxy rather than an extra tokenizer.
export function previewApiCost(slug,inputProxy,maxOutput,cacheMode,marked){
 const m=apiModels.find(m=>m.slug===slug);
 if(!m||!count(inputProxy))return undefined;
 const output=maxOutput??m.maxOutput;
 const factor=m.long&&inputProxy>272000?2:1,outputFactor=factor===2?1.5:1;
 return {inputProxy,outputLimit:output,explicitLimit:maxOutput!==undefined,
  uncachedInput:inputProxy*m.input*factor/1000000,
  cachedInput:cacheMode==='off'?undefined:inputProxy*m.cached*factor/1000000,
  possibleWriteInput:cacheMode==='marked'&&marked?inputProxy*m.input*factor*2.5/1000000:undefined,
  outputAtLimit:output*m.output*outputFactor/1000000};
}

import {questPanelInput} from './questPointer.ts';
// Passive timing of existing work, with no polling, tracing or user data.
const enabled=questPanelInput(),peaks=new Map<string,{at:number;ms:number}>();
export const questWorkStart=()=>enabled?performance.now():undefined;
export function questWorkEnd(label:string,start:number|undefined){
 if(start===undefined)return;const now=performance.now(),ms=now-start;
 if(ms<16)return;
 const previous=peaks.get(label);
 if(!previous||now-previous.at>60000||ms>=previous.ms)peaks.set(label,{at:now,ms});
}
// The browser attributes slow frames to their actual callback and source position.
type SlowScript=PerformanceEntry&{invoker?:string;sourceFunctionName?:string;sourceURL?:string;sourceCharPosition?:number;forcedStyleAndLayoutDuration?:number};
type SlowFrame=PerformanceEntry&{scripts?:SlowScript[];styleAndLayoutStart?:number};
let longest:{at:number;ms:number;detail:string}|undefined;
const hasFrames=enabled&&typeof PerformanceObserver!=='undefined'&&PerformanceObserver.supportedEntryTypes?.includes('long-animation-frame');
if(hasFrames)new PerformanceObserver(list=>{
 for(const entry of list.getEntries() as SlowFrame[]){
  if(entry.duration<100||longest&&entry.startTime-longest.at<60000&&entry.duration<longest.ms)continue;
  const script=entry.scripts?.reduce<SlowScript|undefined>((best,current)=>!best||current.duration>best.duration?current:best,undefined);
  const source=script?.sourceURL?.split('/').pop()?.split('?')[0]??'';
  const detail=script?[
   (script.invoker||'callback').replace(/https?:\/\/[^\s]+\//g,''),script.sourceFunctionName||'',source+(script.sourceCharPosition===undefined?'':':'+script.sourceCharPosition),
   Math.round(script.duration)+'ms', 'layout '+Math.round(script.forcedStyleAndLayoutDuration??0)+'ms'
  ].filter(Boolean).join(' · '):'no script attribution';
  longest={at:entry.startTime,ms:entry.duration,detail};
 }
}).observe({entryTypes:['long-animation-frame']});
if(enabled)Object.assign(globalThis,{__omniumQuestTiming:()=>{
 const now=performance.now(),recent=[...peaks].filter(([,v])=>now-v.at<60000).sort((a,b)=>b[1].ms-a[1].ms);
 return '\nSlow stages (60s): '+(recent.slice(0,5).map(([name,v])=>name+' '+Math.round(v.ms)+'ms').join(' · ')||'none')+ '\nSlow frame: '+(longest&&now-longest.at<60000?Math.round(longest.ms)+'ms · '+longest.detail:hasFrames?'none':'attribution unavailable');
}});

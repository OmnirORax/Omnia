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
if(enabled)Object.assign(globalThis,{__omniumQuestTiming:()=>{
 const now=performance.now(),recent=[...peaks].filter(([,v])=>now-v.at<60000).sort((a,b)=>b[1].ms-a[1].ms);
 return recent.length?'\nSlow stages (60s): '+recent.map(([name,v])=>name+' '+Math.round(v.ms)+'ms').join(' · '):'\nSlow stages (60s): none';
}});

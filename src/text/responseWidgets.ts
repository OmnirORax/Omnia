// Versioned, inert snapshots from visible reply controls. No action capability
// is implied by a saved document marker, even when the source was enabled.
type WidgetBase={version:1;id:string;label:string;disabled:boolean};
type Option={label:string;value:string;selected:boolean;disabled:boolean};
export type ResponseWidget=WidgetBase&(
 {kind:'choice';variant:'checkbox'|'radio'|'switch';checked:boolean|'mixed'}|
 {kind:'slider';min:number;max:number;value:number;step?:number;valueText?:string}|
 {kind:'dropdown';value:string;options:Option[];optionsKnown:boolean}
);
const prefix='omnium-widget:';
const short=(value:unknown):value is string=>typeof value==='string'&&value.length<=240&&!/[\x00-\x1f\x7f]/.test(value);
const finite=(value:unknown):value is number=>typeof value==='number'&&Number.isFinite(value);

export function parseResponseWidget(destination:string,title:string):ResponseWidget|undefined{
 if(!destination.startsWith(prefix)||!title.startsWith(prefix)||title.length>160_000)return;
 try{
  const w=JSON.parse(decodeURIComponent(title.slice(prefix.length)));
  if(!w||typeof w!=='object'||w.version!==1||typeof w.id!=='string'||!/^widget-[a-z0-9-]{1,100}$/.test(w.id)||
   destination!==prefix+w.id||!short(w.label)||!w.label||typeof w.disabled!=='boolean')return;
  const base={version:1 as const,id:w.id as string,label:w.label,disabled:w.disabled as boolean};
  if(w.kind==='choice'&&['checkbox','radio','switch'].includes(w.variant)&&(typeof w.checked==='boolean'||w.checked==='mixed'))
   return {...base,kind:'choice',variant:w.variant,checked:w.checked};
  if(w.kind==='slider'&&finite(w.min)&&finite(w.max)&&finite(w.value)&&w.min<=w.value&&w.value<=w.max&&
   (w.step===undefined||finite(w.step)&&w.step>0)&&(w.valueText===undefined||short(w.valueText)))
   return {...base,kind:'slider',min:w.min,max:w.max,value:w.value,...(w.step!==undefined?{step:w.step}:{}),...(w.valueText!==undefined?{valueText:w.valueText}:{})};
  if(w.kind==='dropdown'&&short(w.value)&&typeof w.optionsKnown==='boolean'&&Array.isArray(w.options)&&w.options.length<=40&&
   w.options.every((o:Option)=>o&&short(o.label)&&short(o.value)&&typeof o.selected==='boolean'&&typeof o.disabled==='boolean'))
   return {...base,kind:'dropdown',value:w.value,options:w.options.map((o:Option)=>({label:o.label,value:o.value,selected:o.selected,disabled:o.disabled})),optionsKnown:w.optionsKnown};
 }catch{return;}
}
export function responseWidgetValue(w:ResponseWidget):string{
 return w.kind==='choice'?(w.checked==='mixed'?'Mixed':w.checked?'On':'Off'):w.kind==='slider'?(w.valueText||String(w.value)):(w.value||'No selection');
}

/** Rewrite only valid markers already present in this document. Keep remote
 * changes outside undo history at the caller; never insert a new marker. */
export function responseWidgetChanges(source:string,states:ResponseWidget[]):{from:number;to:number;insert:string}[]{
 const byId=new Map(states.map(state=>[state.id,state]));
 const changes:{from:number;to:number;insert:string}[]=[];
 const pattern=/\[(?:\\.|[^\]\\])*\]\(<(omnium-widget:widget-[a-z0-9-]+)> "(omnium-widget:[^"\r\n]+)"\)/g;
 for(const match of source.matchAll(pattern)){
  const old=parseResponseWidget(match[1],match[2]),next=old&&byId.get(old.id);
  if(!old||!next||old.kind!==next.kind||JSON.stringify(old)===JSON.stringify(next))continue;
  const label=(next.label+' · '+responseWidgetValue(next)).replace(/[\\*_~\x60\[\]]/g,'\\$&');
  changes.push({from:match.index!,to:match.index!+match[0].length,insert:'['+label+'](<omnium-widget:'+next.id+'> "omnium-widget:'+encodeURIComponent(JSON.stringify(next))+'")'});
 }
 return changes;
}

export function responseWidgetIds(source:string):string[]{
 const ids=new Set<string>();
 const pattern=/<(omnium-widget:widget-[a-z0-9-]+)> "(omnium-widget:[^"\r\n]+)"/g;
 for(const match of source.matchAll(pattern)){const state=parseResponseWidget(match[1],match[2]);if(state)ids.add(state.id);if(ids.size===150)break;}
 return [...ids];
}

/** Map an absolute pointer position to the slider’s actual range, optionally
 * snapping to a known source increment. The endpoint remains reachable. */
export function responseSliderPointerValue(min:number,max:number,fraction:number,step?:number):number{
 const ratio=Math.max(0,Math.min(1,fraction));
 if(ratio===0)return min;if(ratio===1)return max;
 const raw=min+(max-min)*ratio;
 const value=step&&Number.isFinite(step)&&step>0?min+Math.round((raw-min)/step)*step:raw;
 return Math.max(min,Math.min(max,Number(value.toPrecision(12))));
}

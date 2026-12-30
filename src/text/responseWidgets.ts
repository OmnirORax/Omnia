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

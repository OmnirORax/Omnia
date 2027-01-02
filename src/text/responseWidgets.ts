// Versioned, inert snapshots from visible reply controls. No action capability
// is implied by a saved document marker, even when the source was enabled.
type WidgetBase={version:1;id:string;label:string;disabled:boolean};
type Option={label:string;value:string;selected:boolean;disabled:boolean};
export type ResponseWidget=WidgetBase&(
 {kind:'choice';variant:'checkbox'|'radio'|'switch';checked:boolean|'mixed'}|
 {kind:'slider';min:number;max:number;value:number;step?:number;valueText?:string}|
 {kind:'dropdown';multiple?:true;value:string;options:Option[];optionsKnown:boolean}|
 {kind:'action';symbol?:string;tooltip?:string;variant:'button'|'disclosure'|'tab'|'toggle';selected?:boolean;busy:boolean}|
 {kind:'input';readOnly?:boolean;variant:'text'|'textarea'|'number'|'password'|'search'|'email'|'url'|'tel'|'date'|'time'|'datetime-local'|'month'|'week';value:string;placeholder:string;required:boolean;invalid:boolean;min?:string;max?:string;step?:string}
);
const prefix='omnium-widget:';
const short=(value:unknown):value is string=>typeof value==='string'&&value.length<=240&&!/[\x00-\x1f\x7f]/.test(value);
const inputValue=(value:unknown):value is string=>typeof value==='string'&&value.length<=4096&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value);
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
   return {...base,kind:'dropdown',...(w.multiple===true?{multiple:true as const}:{}),value:w.value,options:w.options.map((o:Option)=>({label:o.label,value:o.value,selected:o.selected,disabled:o.disabled})),optionsKnown:w.optionsKnown};
  if(w.kind==='action'&&['button','disclosure','tab','toggle'].includes(w.variant)&&typeof w.busy==='boolean'&&
   (w.selected===undefined||typeof w.selected==='boolean'))
   return {...base,kind:'action',...(short(w.symbol)&&/^[\p{S}\p{P}\uFE0F]{1,8}$/u.test(w.symbol)?{symbol:w.symbol}:{}),...(short(w.tooltip)&&w.tooltip?{tooltip:w.tooltip}:{}),variant:w.variant,busy:w.busy,...(w.selected!==undefined?{selected:w.selected}:{})};
  if(w.kind==='input'&&['text','textarea','number','password','search','email','url','tel','date','time','datetime-local','month','week'].includes(w.variant)&&
   inputValue(w.value)&&!(w.variant==='password'&&w.value!=='')&&short(w.placeholder)&&typeof w.required==='boolean'&&typeof w.invalid==='boolean'&&
   [w.min,w.max,w.step].every(v=>v===undefined||short(v)))
   return {...base,kind:'input',...(w.readOnly===true?{readOnly:true}:{}),variant:w.variant,value:w.value,placeholder:w.placeholder,required:w.required,invalid:w.invalid,
    ...(w.min!==undefined?{min:w.min}:{}),...(w.max!==undefined?{max:w.max}:{}),...(w.step!==undefined?{step:w.step}:{})};
 }catch{return;}
}
export function responseWidgetValue(w:ResponseWidget):string{
 if(w.kind==='action')return w.busy?'Loading':w.variant==='disclosure'?(w.selected?'Expanded':'Collapsed'):w.selected!==undefined?(w.selected?'Selected':'Not selected'):'Action';
 if(w.kind==='input')return w.placeholder||'Input';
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

/** Replace a uniquely matched, unedited source region only. The shared widget
 * identity distinguishes it from identical prose in another response. */
export function responseWidgetContentChange(source:string,before:string,after:string):{from:number;to:number;insert:string}|undefined{
 if(!before||before===after||before.length>160_000||after.length>160_000||!responseWidgetIds(before).length)return;
 const exact=source.indexOf(before);
 if(exact>=0)return source.indexOf(before,exact+1)<0?{from:exact,to:exact+before.length,insert:after}:undefined;
 // A control-only refresh can have advanced the marker values before
 // dependent text arrives. Require identical prose and the same ordered,
 // unique, valid widget IDs. Never fuzzy-match or overwrite edited prose.
 const marker=/\[(?:\\.|[^\]\\])*\]\(<(omnium-widget:widget-[a-z0-9-]+)> "(omnium-widget:[^"\r\n]+)"\)/g;
 const expected=[...before.matchAll(marker)];
 if(!expected.length)return;
 const first=expected[0],anchor='<'+first[1]+'>',at=source.indexOf(anchor);
 if(at<0||source.indexOf(anchor,at+1)>=0)return;
 const start=Array.from(source.matchAll(marker)).find(item=>item[1]===first[1]);
 if(!start)return;
 const from=start.index-first.index;
 if(from<0)return;
 let cursor=from,prior=0;
 for(const match of expected){
  const literal=before.slice(prior,match.index);
  if(!source.startsWith(literal,cursor))return;
  cursor+=literal.length;
  marker.lastIndex=cursor;
  const found=marker.exec(source);
  if(!found||found.index!==cursor||found[1]!==match[1])return;
  const old=parseResponseWidget(match[1],match[2]),current=parseResponseWidget(found[1],found[2]);
  if(!old||!current||old.kind!==current.kind)return;
  cursor=marker.lastIndex;prior=match.index+match[0].length;
 }
 const tail=before.slice(prior);
 if(!source.startsWith(tail,cursor))return;
 return {from,to:cursor+tail.length,insert:after};
}

// Browser-owned editors retain the caret, selection, masked secrets and localized date parts.
export function widgetDisplayText(field:HTMLInputElement|HTMLTextAreaElement){
 if(field.type==='button')return field.value;
 if(field.matches(':focus'))return '';
 if(field.type==='date'){
  const date=(field as HTMLInputElement).valueAsDate;
  return date?date.toLocaleDateString(undefined,{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'UTC'}):'';
 }
 if(['time','datetime-local','month','week'].includes(field.type))return '';
 if(field.type==='password')return field.value?'':field.placeholder;
 return field.value||field.placeholder;
}

// Keep unchanged controls and scroll anchors in the editor. An edit elsewhere
// in the reply must not stall every subsequent counter, panel or copy field.
export function responseWidgetContentChanges(source:string,before:string,after:string){
 const changes:{from:number;to:number;insert:string}[]=[];
 if(!before||!after||before===after||Math.max(before.length,after.length)>160_000)return changes;
 const markers=(text:string)=>{
  const map=new Map<string,RegExpMatchArray|null>();
  for(const m of text.matchAll(/\[(?:\\.|[^\]\\])*\]\(<(omnium-widget:widget-[a-z0-9-]+)> "(omnium-widget:[^"\r\n]+)"\)/g)){
   map.set(m[1],map.has(m[1])?null:m);
  }
  return map;
 };
 const original=markers(before),next=markers(after),local=markers(source);
 const end=(m:RegExpMatchArray)=>m.index!+m[0].length;
 const patch=(from:number,to:number,old:string,insert:string)=>{
  if(old===insert||from<0||source.slice(from,to)!==old)return;
  let left=0,right=0;
  while(left<old.length&&old[left]===insert[left])left++;
  while(right<Math.min(old.length,insert.length)-left&&old[old.length-1-right]===insert[insert.length-1-right])right++;
  changes.push({from:from+left,to:to-right,insert:insert.slice(left,insert.length-right)});
 };
 let a=0,b=0,c=0,skipGap=false;
 for(const [id,m] of original){
  if(!next.has(id))continue;
  const n=next.get(id),s=local.get(id);
  if(!m||!n||s===null)return [];
  // A transient field may already be gone. Neither adjacent gap is safe.
  if(!s){skipGap=true;continue;}
  if(s.index!<c||n.index!<b)return [];
  const kind=parseResponseWidget(id,m[2])?.kind;
  if(!kind||parseResponseWidget(id,s[2])?.kind!==kind||parseResponseWidget(id,n[2])?.kind!==kind)return [];
  const old=before.slice(a,m.index);
  if(!skipGap)patch(a?c:s.index!-old.length,s.index!,old,after.slice(b,n.index));
  if(m[0]!==n[0]&&s[0]!==n[0])changes.push({from:s.index!,to:end(s),insert:n[0]});
  skipGap=false;a=end(m);b=end(n);c=end(s);
 }
 if(a){if(!skipGap)patch(c,c+before.length-a,before.slice(a),after.slice(b));}
 else{
  const exact=responseWidgetContentChange(source,before,after);
  if(exact)changes.push(exact);
 }
 return changes;
}

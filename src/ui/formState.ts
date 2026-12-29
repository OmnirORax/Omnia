import {setDropdownValue} from './dropdown.ts';
import type {Value} from '../properties/pool.ts';
type Control=Pick<HTMLInputElement,'value'|'type'|'disabled'>&{checked?:boolean};
export type LiveField={input:Control;read:()=>Value|undefined;onSync?:(value:Value)=>void};
/** Non-text widgets are projections, not independent values. Preserve unfinished text on ordinary publishes. */
export function createFieldBinding(field:LiveField){
 let previous=field.read();const available=field.input.disabled;
 return (force=false)=>{
  const value=field.read(),control=field.input.type;
  if(Object.is(value,previous)&&!(force&&['range','select-one','select-multiple','checkbox','radio','color','button'].includes(control)))return;previous=value;
  field.input.disabled=value===undefined||available;if(value===undefined)return;
  if(field.input.type==='checkbox')field.input.checked=Boolean(value);
  else if(field.input.value!==String(value)&&!(typeof value==='number'&&field.input.value.trim()&&Number(field.input.value)===value)){
   if(control==='select-one')setDropdownValue(field.input,String(value));else field.input.value=String(value);
  }
  field.onSync?.(value);
 };
}
const forms=new Set<{form:HTMLFormElement;sync:(force?:boolean)=>void}>();let pending=false;
export function watchFields(form:HTMLFormElement,fields:readonly LiveField[]){
 const bindings=fields.map(createFieldBinding),entry={form,sync:(force=false)=>{for(const sync of bindings)sync(force);}};forms.add(entry);
 return()=>forms.delete(entry);
}
export function syncLiveForms(force=false){for(const entry of forms){if(!entry.form.isConnected)forms.delete(entry);else if(!entry.form.closest('[hidden]'))entry.sync(force);}}
/** Model publishes and history notifications share one check before browser paint. */
export function requestFormSync(){if(pending)return;pending=true;queueMicrotask(()=>{pending=false;syncLiveForms();});}

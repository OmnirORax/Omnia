import type {KeyBinding} from '@codemirror/view';
import {normalizeShortcut,shortcutBinding,type ShortcutDefinition} from '../ui/shortcuts.ts';
export function documentBindings(bindings:readonly KeyBinding[],mac=typeof navigator!=='undefined'&&/Mac/.test(navigator.platform)){
 const result:{definition:ShortcutDefinition;binding:KeyBinding}[]=[];
 for(const binding of bindings){
  // Keep every platform's declared chord available. This lets users move
  // between Windows/Linux/Mac without losing familiar document shortcuts.
  const sources:[[string|undefined,boolean],...[string|undefined,boolean][]]=[[binding.key,mac],[binding.mac,true],[binding.win,false],[binding.linux,false]];
  const seen=new Set<string>();
  const {mac:_mac,win:_win,linux:_linux,shift,key:_key,...rest}=binding;
  const add=(key:string,run:KeyBinding['run'])=>{if(run)result.push({definition:{category:'Document',id:key,label:run.name.replace(/([a-z])([A-Z])/g,'$1 $2')||key,defaultKey:key},binding:{...rest,run}});};
  for(const [source,sourceMac] of sources){if(!source)continue;const key=normalizeShortcut(source,sourceMac);if(!key||seen.has(key))continue;seen.add(key);add(key,binding.run);if(shift){const shifted=normalizeShortcut(`Shift+${key}`,sourceMac)!;if(!seen.has(shifted)){seen.add(shifted);add(shifted,shift);}}}
 }
 return result;
}
export function remapDocumentBindings(bindings:readonly KeyBinding[]){
 return documentBindings(bindings).flatMap(({definition,binding})=>{const key=shortcutBinding('Document',definition.id,definition.defaultKey);if(!key)return [];
  const parts=key.endsWith('+')?key.slice(0,-1).replace(/\+$/,'').split('+').filter(Boolean):key.split('+'),last=key.endsWith('+')?'+':parts.pop()!,name=last==='Esc'?'Escape':last==='Space'?'Space':last.length===1?last.toLowerCase():last;
  return [{...binding,key:[...parts.map(part=>part==='Cmd'?'Meta':part),name].join('-')}];
 });
}

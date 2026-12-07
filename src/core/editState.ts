import {sameValue} from './equality.ts';

/** Keep the existing mutable edit callback, but detach only top-level fields it
 * actually opens. The draft is an ordinary object (not a Proxy), so existing
 * structuredClone, array operations and helpers continue to work. Untouched
 * fields and read-only copies return to their original immutable references. */
export function editState<T extends object>(before:T,edit:(draft:T)=>void):T{
 const draft={} as T;
 const original=before as Record<string,unknown>,working=draft as Record<string,unknown>;
 const lazy=new Map<string,()=>unknown>();
 for(const key of Object.keys(original)){
  const value=original[key];
  const assign=(next:unknown)=>Object.defineProperty(working,key,{value:next,writable:true,enumerable:true,configurable:true});
  if(value!==null&&typeof value==='object'){
   const get=()=>{const copy=structuredClone(value);assign(copy);return copy;};
   lazy.set(key,get);
   Object.defineProperty(working,key,{get,set:assign,enumerable:true,configurable:true});
  }else assign(value);
 }
 edit(draft);
 const entries=Object.keys(working).map(key=>{
  const descriptor=Object.getOwnPropertyDescriptor(working,key)!;
  const value=descriptor.get===lazy.get(key)&&descriptor.get!==undefined?original[key]:working[key];
  return [key,Object.hasOwn(original,key)&&sameValue(original[key],value)?original[key]:value] as const;
 });
 const next=Object.fromEntries(entries) as T;
 return sameValue(before,next)?before:next;
}

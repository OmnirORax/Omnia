import {sameValue} from '../valueEquality.ts';

export type StatePatch={path:string[];before:unknown;after:unknown};
export function diff(before:any,after:any,path:string[]=[],out:StatePatch[]=[]):StatePatch[]{
 if(before===after)return out;
 if(before&&after&&typeof before==='object'&&typeof after==='object'&&!Array.isArray(before)&&!Array.isArray(after)){
  for(const key of new Set([...Object.keys(before),...Object.keys(after)]))diff(before[key],after[key],[...path,key],out);
 }else if(!sameValue(before,after))out.push({path,before,after});
 return out;
}
export const atPath=(value:any,path:readonly string[])=>path.reduce((node,key)=>node!=null&&Object.hasOwn(node,key)?node[key]:undefined,value);
export function put(value:any,path:readonly string[],next:unknown):any{
 if(!path.length)return next;
 const [key,...tail]=path,copy={...value};
 if(!tail.length&&next===undefined)delete copy[key];
 else Object.defineProperty(copy,key,{value:put(atPath(value,[key]),tail,next),enumerable:true,writable:true,configurable:true});
 return copy;
}
/** Branch patches must not recreate a removed ancestor or traverse an array. */
export function hasPatchParent(value:unknown,path:readonly string[]){
 for(const key of path.slice(0,-1)){
  if(!value||typeof value!=='object'||Array.isArray(value)||!Object.hasOwn(value,key))return false;
  value=atPath(value,[key]);
 }
 return path.length===0||!!value&&typeof value==='object'&&!Array.isArray(value);
}

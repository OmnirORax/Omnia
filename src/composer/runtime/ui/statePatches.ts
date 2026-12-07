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

/** Combine consecutive deltas without reconstructing or comparing their entire owner. */
export function composePatches(first:readonly StatePatch[],second:readonly StatePatch[]):StatePatch[]{
 const prefix=(a:readonly string[],b:readonly string[])=>a.length<=b.length&&a.every((key,i)=>key===b[i]);
 let result=[...first];
 for(const p of second){
  const ancestor=result.find(q=>prefix(q.path,p.path));
  if(ancestor){
   const tail=p.path.slice(ancestor.path.length),after=tail.length?put(ancestor.after,tail,p.after):p.after;
   result=result.filter(q=>q!==ancestor);
   if(!sameValue(ancestor.before,after))result.push({...ancestor,after});
  }else{
   const descendants=result.filter(q=>prefix(p.path,q.path));
   let before=p.before;
   for(const q of descendants)before=put(before,q.path.slice(p.path.length),q.before);
   result=result.filter(q=>!descendants.includes(q));
   if(!sameValue(before,p.after))result.push({...p,before});
  }
 }
 return result;
}

import type {ValueDragAdapter} from './valueDrag.ts';

/** A picked-up surface lends one numeric axis to the normal slider router. */
export type SpatialValueDrag={
 root:HTMLElement;
 adapter:ValueDragAdapter;
 readonly adjusting:boolean;
 beginAdjustment:()=>void;
 selectAxis:(axis:'x'|'y')=>boolean;
 finish:(cancel:boolean)=>void;
};
let current:SpatialValueDrag|undefined;
let changed:((previous?:SpatialValueDrag)=>void)|undefined;
export const getSpatialValueDrag=()=>current;
export function observeSpatialValueDrag(listener:(previous?:SpatialValueDrag)=>void){changed=listener;}
export function activateSpatialValueDrag(owner:SpatialValueDrag){
 current?.finish(false);
 current=owner;changed?.();
 return()=>{if(current===owner){current=undefined;changed?.(owner);}};
}

/** One numeric editing contract for window position and size. */
export function spatialAxisAdapter(actual:()=>number,bounds:()=>{min:number;max:number},write:(value:number)=>void):ValueDragAdapter{
 const read=()=>({value:actual(),...bounds()});
 const accept=(text:string)=>{const value=Number(text);if(!text.trim()||!Number.isFinite(value))return false;write(value);return true;};
 return {buttonStep:true,read,bounds,actual,input:write,subdivide:value=>{write(value);return true;},
  increment:delta=>{write(actual()+delta);return read();},
  scale:factor=>{write(actual()*factor);return read();},
  text:{input:text=>{accept(text);},accept},commit:()=>{},cancel:()=>{}};
}

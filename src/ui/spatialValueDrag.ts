import {selectionLatch} from './selectionLatch.ts';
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
export const getWindowGesture=()=>current;
export const getSpatialValueDrag=()=>current?.adjusting?current:undefined;
export function observeSpatialValueDrag(listener:(previous?:SpatialValueDrag)=>void){changed=listener;}
export function activateSpatialValueDrag(owner:SpatialValueDrag,activation:boolean|'selection'=false){
 current?.finish(false);
 current=owner;
 // Only the Shift that started adjustment owns confirmation. Ctrl sweeps
 // and Shift used to choose a shared corner's resize direction are independent.
 const release=(event:KeyboardEvent)=>{
  if(current===owner&&event.key==='Shift'&&!event.shiftKey)owner.finish(false);
 };
 const hold=()=>{
  selectionLatch.use();
  owner.beginAdjustment();
  window.addEventListener('keyup',release,true);
 };
 const enable=(event:KeyboardEvent)=>{
  if(event.key!=='Shift'||event.repeat||current!==owner||owner.adjusting)return;
  event.preventDefault();event.stopImmediatePropagation();
  hold();changed?.();
 };
 if(activation==='selection')owner.beginAdjustment();
 else if(activation)hold();
 window.addEventListener('keydown',enable,true);
 changed?.();
 return()=>{
  window.removeEventListener('keydown',enable,true);
  window.removeEventListener('keyup',release,true);
  if(current===owner){current=undefined;changed?.(owner.adjusting?owner:undefined);}
 };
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

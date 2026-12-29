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

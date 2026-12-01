import type {ResolvedPaint} from '../properties/visual.ts';
/** Cache the paint actually displayed, whether authored or previewed. */
export function createDocumentPaintSession(apply:(paint:ResolvedPaint)=>void){
 let displayed:string|undefined;
 return {render(paint:ResolvedPaint){const key=JSON.stringify(paint);if(key===displayed)return false;apply(paint);displayed=key;return true;}};
}

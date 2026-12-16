import type {ResolvedPaint} from '../properties/visual.ts';
import {sameValue} from '../core/equality.ts';
import {paintConsumerInputs} from '../scene/imageV2Settings.ts';
/** Cache the appearance a document actually consumes, not unrelated UI/graph profiles. */
export function documentPaintInputs(paint:ResolvedPaint){
 const {palette,fieldPalette,inactiveFieldPalette,fontSize:_uiFontSize,...native}=paint;
 return [native,...[palette,fieldPalette,inactiveFieldPalette].map(p=>paintConsumerInputs(p,['text','textContour'],['glyphGlow']))] as const;
}
export function createDocumentPaintSession(apply:(paint:ResolvedPaint)=>void){
 let displayed:ReturnType<typeof documentPaintInputs>|undefined;
 return {render(paint:ResolvedPaint){const next=documentPaintInputs(paint);if(sameValue(next,displayed))return false;apply(paint);displayed=next;return true;}};
}

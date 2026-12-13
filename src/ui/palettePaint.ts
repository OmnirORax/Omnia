import {screenSpatialPalette,useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import type {ResolvedPaint} from '../properties/visual.ts';
const gpuGlowPaints=new WeakMap<HTMLElement,ResolvedPaint>();
export function documentGpuGlowPaint(frameHost:HTMLElement){return gpuGlowPaints.get(frameHost);}
export function createPalettePaint(host:HTMLElement,inkEnabled=false,frameHost=host){
 let enabled=false,gpuPixelGlow:'field'|undefined;
 return {
  get enabled(){return enabled;},
  get gpuPixelGlow(){return gpuPixelGlow;},
  render(paint:ResolvedPaint){
   const p=paint.palette??paint.fieldPalette,pixels=inkEnabled&&!!p;
   const patternSource=!!(paint.patternSource||paint.patternContourSource||paint.patternGlowSource);
   const debug=pixels&&patternSource&&!!p?.debugPattern;
   const sourcePalette=p?(patternSource?p:screenSpatialPalette({...p,debugPattern:undefined})):undefined;
   const colorField=pixels&&!debug&&!!sourcePalette;
   const retained=inkEnabled&&!!gpuPixelGlow?paint.inactiveFieldPalette:undefined;
   gpuPixelGlow=colorField||retained?'field':undefined;
   if(colorField)gpuGlowPaints.set(frameHost,paint);else gpuGlowPaints.delete(frameHost);
   host.toggleAttribute('data-document-image-pixels',pixels);
   host.toggleAttribute('data-pattern-debug',debug);
   if(inkEnabled)useDocumentWallpaper(frameHost,debug?p:colorField?sourcePalette:undefined);
   const keepMarks=pixels||!!retained;
   const changed=keepMarks!==enabled;enabled=keepMarks;
   return changed;
  },
  dispose(){gpuGlowPaints.delete(frameHost);if(inkEnabled)useDocumentWallpaper(frameHost);},
 };
}

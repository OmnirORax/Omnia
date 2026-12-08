import {createSpatialCoverageMask} from './spatialCoverageMask.ts';
import type {MaskLayout} from './documentGpuGlow.ts';

// Reuse measured visual-row fragments, excluding native-fallback elements.
// Coordinates are relative to the existing glyph canvas, in CSS pixels.
export function* nearTextRectangles(layout:MaskLayout,drawn:readonly number[],padding:number){
 const accepted=new Set(drawn);
 let visible=false;
 for(const [index,run] of layout.runs.entries()){
  if(run.first)visible=accepted.has(index);
  if(!visible||run.width<=0||run.height<=0)continue;
  yield {x:run.x-layout.x-padding,y:run.y-layout.y-padding,width:run.width+2*padding,height:run.height+2*padding};
 }
}

// One rectangular coverage texture, generated only on layout/padding changes.
// Canvas source-over unions intersecting rectangles without accumulating dimming.
export function createNearTextMask(){
 const canvas=document.createElement('canvas'),coverage=createSpatialCoverageMask(canvas);
 return {
  get texture(){return coverage.texture;},
  bake(layout:MaskLayout,drawn:readonly number[],width:number,height:number,ratio:number,padding:number){
   canvas.width=width;canvas.height=height;
   const ctx=canvas.getContext('2d');
   if(!ctx)throw Error('Near-text rectangle coverage unavailable');
   ctx.scale(ratio,ratio);
   // An opaque black base keeps RGB coverage correct at antialiased edges.
   ctx.fillStyle='#000';ctx.fillRect(0,0,width/ratio,height/ratio);
   ctx.fillStyle='#fff';
   for(const rect of nearTextRectangles(layout,drawn,padding))ctx.fillRect(rect.x,rect.y,rect.width,rect.height);
   coverage.upload();
  },
  dispose(){coverage.dispose();}
 };
}

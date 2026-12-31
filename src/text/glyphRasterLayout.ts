/** Shared document/UI raster budget, independent of DOM measurement. */
export type GlyphBounds={x:number;y:number;width:number;height:number};
const MAX_PIXELS=4_194_304,MAX_EDGE=4096,SCROLL_MARGIN=128;

export function glyphRasterRatio(bounds:Pick<GlyphBounds,'width'|'height'>,deviceRatio:number,maxTextureSize=MAX_EDGE){
 return Math.min(deviceRatio,2,Math.sqrt(MAX_PIXELS/(bounds.width*bounds.height)),Math.min(MAX_EDGE,maxTextureSize)/Math.max(bounds.width,bounds.height));
}
export function glyphMaskCovers(mask:GlyphBounds,viewport:GlyphBounds,pad:number){
 return viewport.x-pad>=mask.x&&viewport.y-pad>=mask.y&&
  viewport.x+viewport.width+pad<=mask.x+mask.width&&viewport.y+viewport.height+pad<=mask.y+mask.height;
}
function glyphExpansionRoom(width:number,height:number,ratio:number,maxTextureSize:number){
 const areaRoom=(Math.sqrt((width-height)**2+4*MAX_PIXELS/(ratio*ratio))-width-height)/2;
 const edgeRoom=Math.min(MAX_EDGE,maxTextureSize)/ratio-Math.max(width,height);
 return Math.floor(Math.min(areaRoom,edgeRoom));
}

// Only the viewport is visible. Trim offscreen glow before sacrificing glyph
// resolution, reserving room for scrolling and the mask's alignment margin.
export function nativeGlyphPadding(view:GlyphBounds,pad:number,ratio:number,maxTextureSize=MAX_EDGE){
 if(ratio>2)return undefined;
 const room=glyphExpansionRoom(view.width,view.height,ratio,maxTextureSize);
 // glyphMaskWindow adds three margins of at least one CSS pixel.
 if(room<3)return undefined;
 if(room>=2*pad+3)return pad;
 const scrollMargin=16;
 return Math.max(0,Math.floor((room-3*scrollMargin)/2));
}
export function glyphMaskMargin(viewport:GlyphBounds,pad:number,deviceRatio:number,maxTextureSize=MAX_EDGE){
 const room=glyphExpansionRoom(viewport.width+2*pad,viewport.height+2*pad,Math.min(deviceRatio,2),maxTextureSize);
 return Math.max(1,Math.min(SCROLL_MARGIN,Math.floor(room/3)));
}
export function glyphMaskWindow(viewport:GlyphBounds,pad:number,deviceRatio:number,maxTextureSize=MAX_EDGE){
 const margin=glyphMaskMargin(viewport,pad,deviceRatio,maxTextureSize);
 return {x:Math.floor(viewport.x/margin)*margin-pad-margin,y:Math.floor(viewport.y/margin)*margin-pad-margin,
  width:viewport.width+2*pad+3*margin,height:viewport.height+2*pad+3*margin};
}
export function intersectGlyphBounds(a:GlyphBounds,b:GlyphBounds):GlyphBounds{
 const x=Math.max(a.x,b.x),y=Math.max(a.y,b.y);
 return {x,y,width:Math.max(0,Math.min(a.x+a.width,b.x+b.width)-x),height:Math.max(0,Math.min(a.y+a.height,b.y+b.height)-y)};
}
/** Retain a whole pane when it fits; otherwise only rasterize its overscanned viewport.
 * Returning the existing bounds object lets scrolling within the overscan reuse coverage. */
export function boundedGlyphMask(full:GlyphBounds,viewport:GlyphBounds,previous:GlyphBounds|undefined,pad:number,deviceRatio:number,maxTextureSize:number){
 if(glyphRasterRatio(full,deviceRatio,maxTextureSize)>=Math.min(deviceRatio,2))return full;
 const needed=intersectGlyphBounds(full,{x:viewport.x-pad,y:viewport.y-pad,width:viewport.width+2*pad,height:viewport.height+2*pad});
 const window=glyphMaskWindow(viewport,pad,deviceRatio,maxTextureSize);
 if(previous&&glyphMaskCovers(previous,needed,0)&&previous.width<=window.width&&previous.height<=window.height)return previous;
 return intersectGlyphBounds(full,window);
}
export function glyphIntersects(a:GlyphBounds,b:GlyphBounds){
 return a.x+a.width>=b.x&&a.x<=b.x+b.width&&a.y+a.height>=b.y&&a.y<=b.y+b.height;
}

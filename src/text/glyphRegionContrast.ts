import * as THREE from 'three';

/** Eight-connected selection of the existing nonzero glyph coverage.
 * Store only actual cardinal boundary contacts, never a thickness band.
 * The label is transient texture addressing, not a semantic letter ID. */
export function connectedGlyphRegions(occupied:Uint8Array,width:number,height:number){
 const labels=new Float32Array(occupied.length),queue=new Int32Array(occupied.length);
 const ranges:number[]=[],boundaries:number[]=[];
 for(let seed=0;seed<occupied.length;seed++){
  if(!occupied[seed]||labels[seed])continue;
  const label=ranges.length/2+1,start=boundaries.length/2;
  let head=0,tail=1;queue[0]=seed;labels[seed]=label;
  while(head<tail){
   const pixel=queue[head++],x=pixel%width,y=Math.floor(pixel/width);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    if((!dx&&!dy)||x+dx<0||x+dx>=width||y+dy<0||y+dy>=height)continue;
    const next=pixel+dx+dy*width;
    if(!occupied[next]){
     if(!dx||!dy)boundaries.push(pixel,next);
    }else if(!labels[next]){
     labels[next]=label;queue[tail++]=next;
    }
   }
  }
  ranges.push(start,boundaries.length/2-start);
 }
 return {labels,ranges,boundaries};
}

/** Cache the connected selection and boundary contacts until coverage changes.
 * CPU arrays use canvas top-left coordinates; the shader flips them once.
 * Only the small per-region correction target is updated during painting. */
export function createGlyphRegionContrast(canvas:HTMLCanvasElement,filled:HTMLCanvasElement|undefined,bold:boolean,limit:number){
 const {width,height}=canvas,source=filled??canvas;
 const pixels=source.getContext('2d')!.getImageData(0,0,width,height).data;
 const occupied=new Uint8Array(width*height);
 for(let i=0;i<occupied.length;i++){
  const p=i*4;
  occupied[i]=pixels[p+3]>0&&(!!filled||pixels[p]>0||(bold&&pixels[p+2]>0))?1:0;
 }
 const {labels,ranges,boundaries}=connectedGlyphRegions(occupied,width,height);
 function atlas(values:number[]){
  const count=values.length/2,w=Math.min(limit,Math.max(1,count)),h=Math.max(1,Math.ceil(count/w));
  if(h>limit)throw Error('Glyph region atlas exceeds texture limit');
  const data=new Float32Array(w*h*2);data.set(values);
  return new THREE.DataTexture(data,w,h,THREE.RGFormat,THREE.FloatType);
 }
 const labelTexture=new THREE.DataTexture(labels,width,height,THREE.RedFormat,THREE.FloatType);
 const rangeTexture=atlas(ranges),boundaryTexture=atlas(boundaries);
 for(const texture of [labelTexture,rangeTexture,boundaryTexture]){
  texture.minFilter=texture.magFilter=THREE.NearestFilter;texture.needsUpdate=true;
 }
 const target=new THREE.WebGLRenderTarget(rangeTexture.image.width,rangeTexture.image.height,{
  format:THREE.RGBAFormat,depthBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter
 });
 return {labels:labelTexture,ranges:rangeTexture,boundaries:boundaryTexture,target,count:ranges.length/2,
  dispose(){labelTexture.dispose();rangeTexture.dispose();boundaryTexture.dispose();target.dispose();}};
}

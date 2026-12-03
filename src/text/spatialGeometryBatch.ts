import * as THREE from 'three';
import {createGaussianTextGlow} from '../scene/gaussianTextGlow.ts';
import {textGlowLayers} from '../properties/textGlow.ts';
import {createSpatialCoverageMask} from './spatialCoverageMask.ts';
import {spatialCoverageCompositeGLSL} from './spatialCoverageComposite.ts';

export type BoxCoverage={width:number;height:number;radii:readonly number[];border:number};
export type DisplayInk=readonly [number,number,number,number];
export type GeometryPaint={
 shape:BoxCoverage;x:number;y:number;ink?:DisplayInk;glowInk?:DisplayInk;
 alpha:number;brightness:number;ring?:boolean;glow?:boolean;
 clip?:readonly [number,number,number,number];
};
const key=({width,height,radii,border}:BoxCoverage)=>[width,height,...radii,border].join(',');
const EDGE=2048;
const shapeContext=()=>{
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 if(!ctx)throw Error('Coverage canvas unavailable');
 return {canvas,ctx};
};
type Tile={x:number;y:number;w:number;h:number};
export function packSpatialGeometry(shapes:readonly BoxCoverage[],pad:number,limit=EDGE){
 const unique=new Map(shapes.map(shape=>[key(shape),shape]));
 let width=1;
 for(const {width:w} of unique.values())width=Math.max(width,Math.ceil(w)+pad*2);
 if(width>limit)return;
 width=Math.min(limit,Math.max(256,width));
 let x=0,y=0,row=0;
 const tiles=new Map<string,Tile>();
 for(const [id,shape] of unique){
  const w=Math.ceil(shape.width)+pad*2,h=Math.ceil(shape.height)+pad*2;
  if(x+w>width){y+=row;row=0;x=0;}
  if(y+h>limit)return;
  tiles.set(id,{x,y,w,h});x+=w;row=Math.max(row,h);
 }
 return {width,height:Math.max(1,y+row),tiles,unique};
}

/** The document-style coverage and glow bake, with stable local tiles and one instanced draw. */
export function createSpatialGeometryBatch(renderer:THREE.WebGLRenderer){
 const coverage=shapeContext(),inner=shapeContext();
 const coverageMask=createSpatialCoverageMask(coverage.canvas),innerMask=createSpatialCoverageMask(inner.canvas);
 const halo=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
 let blur:ReturnType<typeof createGaussianTextGlow>|undefined;
 const blank=new THREE.DataTexture(new Uint8Array([0,0,0,0]),1,1);blank.needsUpdate=true;
 const uniforms={
  mask:{value:blank as THREE.Texture},inner:{value:blank as THREE.Texture},halo:{value:blank as THREE.Texture},
  fillField:{value:blank as THREE.Texture},glowField:{value:blank as THREE.Texture},
  viewport:{value:new THREE.Vector2()},fieldSize:{value:new THREE.Vector2(1,1)},
  glowOpacity:{value:new THREE.Vector3()},hasHalo:{value:false},
 };
 const geometry=new THREE.InstancedBufferGeometry();
 geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array([0,0,1,0,0,1,1,1]),2));
 geometry.setIndex([0,2,1,2,3,1]);
 const material=new THREE.RawShaderMaterial({
  uniforms,glslVersion:THREE.GLSL3,transparent:true,premultipliedAlpha:true,depthTest:false,depthWrite:false,
  vertexShader:`
   precision highp float;
   in vec2 position;
   in vec4 box,region,fillColor,glowColor,options,clipRect;
   uniform vec2 viewport;
   out vec2 screen,uv;
   flat out vec4 fillInk,glowInk,settings,clip;
   void main(){
    screen=box.xy+position*box.zw;
    uv=region.xy+position*region.zw;
    fillInk=fillColor;glowInk=glowColor;settings=options;clip=clipRect;
    gl_Position=vec4(screen.x/viewport.x*2.0-1.0,1.0-screen.y/viewport.y*2.0,0.0,1.0);
   }`,
  fragmentShader:`
   precision highp float;
   uniform sampler2D mask,inner,halo,fillField,glowField;
   uniform vec2 fieldSize;
   uniform vec3 glowOpacity;
   uniform bool hasHalo;
   in vec2 screen,uv;
   flat in vec4 fillInk,glowInk,settings,clip;
   out vec4 color;
   ${spatialCoverageCompositeGLSL}
   void main(){
    if(any(lessThan(screen,clip.xy))||any(greaterThanEqual(screen,clip.zw)))discard;
    vec2 sampleUV=flip(uv);
    float shape=texture(mask,sampleUV).a;
    float fillCoverage=(settings.z>0.0?max(0.0,shape-texture(inner,sampleUV).a):shape)*settings.x;
    float haloCoverage=hasHalo&&settings.w>0.0?spatialHaloAlpha(texture(halo,sampleUV).rgb*glowOpacity)*(1.0-shape):0.0;
    if(max(fillCoverage,haloCoverage)<=0.0)discard;
    vec2 fieldUV=spatialFieldUV(screen,fieldSize);
    vec4 fill=fillInk.a<0.0?texture(fillField,fieldUV):fillInk;
    vec4 glow=glowInk.a<0.0?texture(glowField,fieldUV):glowInk;
    fill.rgb=clamp(fill.rgb*settings.y,0.0,1.0);
    glow.rgb=clamp(glow.rgb*settings.y,0.0,1.0);
    color=over(spatialInk(fill,fillCoverage),spatialInk(glow,haloCoverage));
   }`,
 });
 const scene=new THREE.Scene(),camera=new THREE.Camera();
 const mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=false;scene.add(mesh);
 const names=['box','region','fillColor','glowColor','options','clipRect'] as const;
 let capacity=0,atlas:ReturnType<typeof packSpatialGeometry>,atlasKey='',pad=1,bakes=0;
 let previousShapes:readonly BoxCoverage[]|undefined,previousSpread=-1,count=0;
 const changed=new Set<typeof names[number]>();
 const metrics={draws:0,get bakes(){return bakes;}};
 function attributes(size:number){
  if(size<=capacity)return;
  capacity=2**Math.ceil(Math.log2(size));
  for(const name of names)geometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(THREE.DynamicDrawUsage));
  for(const name of names)changed.add(name);
 }
 function trace(ctx:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,radii:readonly number[]){
  if(!(w>0&&h>0))return;
  ctx.beginPath();ctx.roundRect(x,y,w,h,[...radii]);ctx.fill();
 }
 function rebuild(shapes:readonly BoxCoverage[],spread:number){
  pad=spread>0?Math.ceil(spread*2.4)+2:2;
  atlas=packSpatialGeometry(shapes,pad);
  if(!atlas)return false;
  const {width,height,tiles,unique}=atlas;
  for(const {canvas,ctx} of [coverage,inner]){
   canvas.width=width;canvas.height=height;ctx.fillStyle='#fff';
  }
  for(const [id,{width:w,height:h,radii,border}] of unique){
   const tile=tiles.get(id)!,x=tile.x+pad,y=tile.y+pad;
   trace(coverage.ctx,x,y,w,h,radii);
   if(border>0)trace(inner.ctx,x+border,y+border,w-2*border,h-2*border,radii.map(r=>Math.max(0,r-border)));
  }
  const mask=coverageMask.upload();
  uniforms.mask.value=mask;uniforms.inner.value=innerMask.upload();
  uniforms.hasHalo.value=spread>0;
  if(spread>0){
   blur??=createGaussianTextGlow(renderer);
   blur.bake(mask,halo,spread,1);
   uniforms.halo.value=halo.texture;
  }
  bakes++;
  return true;
 }
 function set(name:typeof names[number],i:number,x:number,y:number,z:number,w:number){
  const attribute=geometry.getAttribute(name),a=attribute.array,o=i*4;
  if(a[o]===Math.fround(x)&&a[o+1]===Math.fround(y)&&a[o+2]===Math.fround(z)&&a[o+3]===Math.fround(w))return;
  attribute.setXYZW(i,x,y,z,w);changed.add(name);
 }
 return {
  metrics,
  setField(fill:THREE.Texture|undefined,glow:THREE.Texture|undefined,w:number,h:number){
   uniforms.fillField.value=fill??blank;uniforms.glowField.value=glow??blank;uniforms.fieldSize.value.set(w,h);
  },
  setGeometry(items:readonly GeometryPaint[],spread:number,strength:number,allShapes=items.map(i=>i.shape)){
   if(allShapes!==previousShapes||spread!==previousSpread||!atlas){
    const signature=[spread,...new Set(allShapes.map(key))].join(';');
    if(signature!==atlasKey){
     if(!rebuild(allShapes,spread)){geometry.instanceCount=0;count=0;atlasKey='';return false;}
     atlasKey=signature;
    }
    previousShapes=allShapes;previousSpread=spread;
   }
   count=items.length;geometry.instanceCount=count;
   if(!count||!atlas)return true;
   attributes(count);
   const layers=textGlowLayers(strength,spread);
   uniforms.glowOpacity.value.set(layers[0]?.opacity??0,layers[1]?.opacity??0,layers[2]?.opacity??0);
   const {width,height,tiles}=atlas;
   for(const [i,item] of items.entries()){
    const tile=tiles.get(key(item.shape))!;
    set('box',i,item.x-pad,item.y-pad,tile.w,tile.h);
    set('clipRect',i,...(item.clip??[-1e5,-1e5,1e5,1e5]));
    set('region',i,tile.x/width,tile.y/height,tile.w/width,tile.h/height);
    set('fillColor',i,...(item.ink??[0,0,0,-1]));
    set('glowColor',i,...(item.glowInk??[0,0,0,-1]));
    set('options',i,item.alpha,item.brightness,+!!item.ring,+!!item.glow);
   }
   for(const name of changed)geometry.getAttribute(name).needsUpdate=true;
   changed.clear();
   return true;
  },
  render(w:number,h:number){
   uniforms.viewport.value.set(w,h);
   renderer.clear();
   if(count){renderer.render(scene,camera);metrics.draws++;}
  },
  dispose(){
   geometry.dispose();material.dispose();coverageMask.dispose();innerMask.dispose();halo.dispose();blur?.dispose();blank.dispose();
  },
 };
}

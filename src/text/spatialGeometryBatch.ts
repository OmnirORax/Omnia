import {acSourceInkGLSL,acMaterialInkGLSL,acMaterialUniforms,acMaterialDisplayRGB,type ACInkMaterial,type ACSourceTuning} from '../properties/acSourceInk.ts';
import {uiEmissionMathGLSL} from '../properties/uiEmission.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import {acEdgeContrastGLSL} from '../properties/uiEdgeContrast.ts';
import * as THREE from 'three';
import {packWindowPaint} from '../ui/spatialPresentation.ts';
import {createSpatialCoverageMask} from './spatialCoverageMask.ts';
import {spatialCoverageCompositeGLSL} from './spatialCoverageComposite.ts';

export type BoxCoverage={width:number;height:number;radii:readonly number[];radiiY?:readonly number[];border:number;borders?:readonly [number,number,number,number]};
export type DisplayInk=readonly [number,number,number,number];
export type GeometryPaint={
 shape:BoxCoverage;x:number;y:number;ink?:DisplayInk;glowInk?:DisplayInk;
 alpha:number;brightness:number;ring?:boolean;glow?:boolean;materialSlot?:0|1;pattern?:boolean;
 offset?:readonly [number,number];
 clip?:readonly [number,number,number,number];
};
export const boxBorderInsets=(shape:BoxCoverage):readonly [number,number,number,number]=>shape.borders??[shape.border,shape.border,shape.border,shape.border];
const key=(shape:BoxCoverage)=>[shape.width,shape.height,...shape.radii,...(shape.radiiY??shape.radii),...boxBorderInsets(shape)].join(',');
/** Resolve computed CSS corner lengths once per geometry change, not per draw. */
export function resolveBoxRadii(width:number,height:number,values:readonly string[]){
 if(!(width>0&&height>0))return;
 const resolve=(value:string,size:number)=>{
  if(!/^(?:\d+(?:\.\d+)?|\.\d+)(?:px|%)$/.test(value))return NaN;
  return parseFloat(value)*(value.endsWith('%')?size/100:1);
 };
 const pairs=values.map(value=>{const [x,y=x]=value.trim().split(/\s+/);return [resolve(x,width),resolve(y,height)];});
 if(pairs.length!==4||pairs.some(pair=>pair.some(n=>!Number.isFinite(n))))return;
 const [a,b,c,d]=pairs;
 const scale=Math.min(1,width/(a[0]+b[0]),width/(d[0]+c[0]),height/(a[1]+d[1]),height/(b[1]+c[1]));
 const radii=pairs.map(p=>p[0]*scale),radiiY=pairs.map(p=>p[1]*scale);
 return {radii,radiiY};
}
export function insetBoxCoverage(shape:BoxCoverage,inset:number|readonly [number,number,number,number]):BoxCoverage{
 const [top,right,bottom,left]=typeof inset==='number'?[inset,inset,inset,inset]:inset;
 const x=[left,right,right,left],y=[top,top,bottom,bottom];
 const radii=shape.radii.map((r,i)=>Math.max(0,r-x[i]));
 const radiiY=(shape.radiiY??shape.radii).map((r,i)=>Math.max(0,r-y[i]));
 return {...shape,width:shape.width-left-right,height:shape.height-top-bottom,radii,
  radiiY:shape.radiiY||typeof inset!=='number'?radiiY:undefined};
}
/** A clipped inner ellipse must stay native rather than silently renormalizing it. */
export function compatibleBoxInset(shape:BoxCoverage,insets=boxBorderInsets(shape)){
 const inner=insetBoxCoverage(shape,insets);
 if(inner.width<=0||inner.height<=0)return true;
 const [a,b,c,d]=inner.radii,[e,f,g,h]=inner.radiiY??inner.radii;
 return a+b<=inner.width&&d+c<=inner.width&&e+h<=inner.height&&f+g<=inner.height;
}
export function fillBoxCoverage(ctx:CanvasRenderingContext2D,shape:BoxCoverage,x:number,y:number,ring=false){
  const corner=(s:BoxCoverage)=>s.radiiY?s.radii.map((r,i)=>({x:r,y:s.radiiY![i]})):[...s.radii];
  ctx.beginPath();ctx.roundRect(x,y,shape.width,shape.height,corner(shape));
  if(ring){
   const insets=boxBorderInsets(shape);
   if(!insets.some(n=>n>0))return;
   const inner=insetBoxCoverage(shape,insets);
   if(inner.width>0&&inner.height>0)ctx.roundRect(x+insets[3],y+insets[0],inner.width,inner.height,corner(inner));
  }
  ctx.fill('evenodd');
}
/** Rasterize the actual paint, not the box bounding silhouette. Red is the
 * same coverage channel used by the shared glyph mask. Transparent interiors
 * of borders remain transparent even when a sibling fill overlaps them. */
export function rasterBoxCoverage(ctx:CanvasRenderingContext2D,items:readonly GeometryPaint[],left:number,top:number,ratio:number,interiors:readonly GeometryPaint[]=[]){
 ctx.scale(ratio,ratio);
 ctx.translate(-left,-top);
 ctx.fillStyle='#f00';
 for(const item of items){
  if(!(item.alpha>0))continue;
  ctx.globalAlpha=item.alpha;
  fillBoxCoverage(ctx,item.shape,item.x,item.y,item.ring);
 }
 ctx.globalAlpha=1;
 // Pack the optional exclusion into green while preserving premultiplied red
 // emission coverage (additive blending instead of replacing existing ink).
 if(interiors.length){
  ctx.globalCompositeOperation='lighter';ctx.fillStyle='#0f0';
  for(const {shape,x,y} of interiors){
   const insets=boxBorderInsets(shape),inner=insetBoxCoverage(shape,insets);
   if(inner.width<=0||inner.height<=0)continue;
   const radii=inner.radiiY?inner.radii.map((r,i)=>({x:r,y:inner.radiiY![i]})):[...inner.radii];
   ctx.beginPath();ctx.roundRect(x+insets[3],y+insets[0],inner.width,inner.height,radii);ctx.fill();
  }
  ctx.globalCompositeOperation='source-over';
 }
}
/** The existing propagation domain, before padding. Shared emitters may not enlarge it. */
export function boxCoverageBounds(items:readonly GeometryPaint[]){
 if(!items.length)return;
 return [Math.floor(Math.min(...items.map(b=>b.x))),Math.floor(Math.min(...items.map(b=>b.y))),Math.ceil(Math.max(...items.map(b=>b.x+b.shape.width))),Math.ceil(Math.max(...items.map(b=>b.y+b.shape.height)))] as const;
}
export function containedBoxEmitter(bounds:ReturnType<typeof boxCoverageBounds>,inner:GeometryPaint){
 return !!bounds&&inner.x>=bounds[0]&&inner.y>=bounds[1]&&inner.x+inner.shape.width<=bounds[2]&&inner.y+inner.shape.height<=bounds[3];
}
export function boxCoverageKey(items:readonly GeometryPaint[],bounds:readonly number[],ratio:number){
 return JSON.stringify([bounds,ratio,items.map(item=>[key(item.shape),item.x,item.y,item.alpha,!!item.ring])]);
}
const EDGE=2048;
const shapeContext=()=>{
 const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
 if(!ctx)throw Error('Coverage canvas unavailable');
 return {canvas,ctx};
};
type Tile={x:number;y:number;w:number;h:number};
type Quad=readonly [number,number,number,number];
type PaintBounds={margin:number;w:number;h:number;region:Quad;hole:Quad};
const EMPTY_HOLE:Quad=[0,0,0,0];

export function spatialPaintBounds(shape:BoxCoverage,tile:Tile,pad:number,atlasWidth:number,atlasHeight:number,halo:boolean,edgeOnly:boolean):PaintBounds{
 const trim=halo?0:Math.max(0,pad-2);
 const w=tile.w-2*trim,h=tile.h-2*trim,margin=pad-trim;
 // Leave the entire rounded corner, border and interpolation margin in the ring.
 const inset=Math.max(...shape.radii,...(shape.radiiY??shape.radii))+Math.max(...boxBorderInsets(shape))+1;
 const core=margin+inset;
 const hole:Quad=edgeOnly&&shape.width>inset*2&&shape.height>inset*2?[core/w,core/h,(margin+shape.width-inset)/w,(margin+shape.height-inset)/h]:EMPTY_HOLE;
 return {margin,w,h,hole,region:[(tile.x+trim)/atlasWidth,(tile.y+trim)/atlasHeight,w/atlasWidth,h/atlasHeight]};
}
export function packSpatialGeometry(shapes:readonly BoxCoverage[],pad:number,limit=EDGE){
 const unique=new Map(shapes.map(shape=>[key(shape),shape]));
 // Tall windows must share rows with smaller masks instead of reserving a
 // full atlas-height strip at the width of the widest window.
 const ordered=[...unique].sort((a,b)=>b[1].height-a[1].height);
 const sizes=ordered.map(([,shape])=>({width:Math.ceil(shape.width)+pad*2,height:Math.ceil(shape.height)+pad*2}));
 const layout=packWindowPaint(sizes,limit);
 if(!layout)return;
 const tiles=new Map<string,Tile>();
 ordered.forEach(([id],index)=>{
  const {x,y,width:w,height:h}=layout.tiles[index];
  tiles.set(id,{x,y,w,h});
 });
 return {width:layout.width,height:layout.height,tiles,unique};
}

/** The document-style coverage and glow bake, with stable local tiles and one instanced draw. */
export function createSpatialGeometryBatch(renderer:THREE.WebGLRenderer){
 const coverage=shapeContext(),inner=shapeContext();
 const coverageMask=createSpatialCoverageMask(coverage.canvas),innerMask=createSpatialCoverageMask(inner.canvas);
 const blank=new THREE.DataTexture(new Uint8Array([0,0,0,0]),1,1);blank.needsUpdate=true;
 const uniforms={
  mask:{value:blank as THREE.Texture},inner:{value:blank as THREE.Texture},
  fillField:{value:blank as THREE.Texture},mappedField:{value:blank as THREE.Texture},patternField:{value:blank as THREE.Texture},
  viewport:{value:new THREE.Vector2()},fieldSize:{value:new THREE.Vector2(1,1)},
  sourceTuning:{value:[new THREE.Vector4(1,0,1,0),new THREE.Vector4(1,0,1,0)]},inkTuning:{value:[new THREE.Vector4(),new THREE.Vector4()]},
  materialColors:{value:[new THREE.Vector3(),new THREE.Vector3()]},materialHasColor:{value:[false,false]},
 };
 const geometry=new THREE.InstancedBufferGeometry();
 const vertices:number[]=[],indices:number[]=[];
 for(let side=0;side<4;side++){
  vertices.push(0,0,side,1,0,side,0,1,side,1,1,side);
  for(const index of [0,2,1,2,3,1])indices.push(side*4+index);
 }
 geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(vertices),3));
 geometry.setIndex(indices);
 const material=new THREE.RawShaderMaterial({
  uniforms,glslVersion:THREE.GLSL3,transparent:true,premultipliedAlpha:true,depthTest:false,depthWrite:false,
  vertexShader:`
   precision highp float;
   in vec3 position;
   in vec4 hole,placement;
   in vec4 box,region,fillColor,options,clipRect;
   uniform vec2 viewport;
   out vec2 screen,uv;
   flat out vec4 fillInk,settings,clip;
   void main(){
    vec2 point=position.xy;
    // Four nonoverlapping strips around a conservative, fully covered core.
    // For ordinary fills the first quad covers the box and the others degenerate.
    vec4 strip=vec4(0,0,1,1);
    if(hole.z>hole.x&&hole.w>hole.y){
     if(position.z==0.0)strip=vec4(0,0,1,hole.y);
     else if(position.z==1.0)strip=vec4(0,hole.w,1,1);
     else if(position.z==2.0)strip=vec4(0,hole.y,hole.x,hole.w);
     else strip=vec4(hole.z,hole.y,1,hole.w);
    }else if(position.z>0.0)strip=vec4(0);
    point=mix(strip.xy,strip.zw,point);
    screen=box.xy+point*box.zw;
    uv=region.xy+point*region.zw;
    fillInk=fillColor;settings=options;clip=clipRect;
    vec2 outputPoint=screen+placement.xy;
    gl_Position=vec4(outputPoint.x/viewport.x*2.0-1.0,1.0-outputPoint.y/viewport.y*2.0,0.0,1.0);
   }`,
  fragmentShader:`
   precision highp float;
   uniform sampler2D mask,inner,fillField,mappedField,patternField;
   uniform vec2 fieldSize;
   uniform vec4 sourceTuning[2],inkTuning[2];uniform vec3 materialColors[2];uniform bool materialHasColor[2];
   in vec2 screen,uv;
   flat in vec4 fillInk,settings,clip;
   out vec4 color;
   ${spatialCoverageCompositeGLSL}
   ${SCENE_COLOR_SPACE_GLSL}
   ${uiEmissionMathGLSL}
   ${acEdgeContrastGLSL}
   ${acSourceInkGLSL}
   ${acMaterialInkGLSL}
   void main(){
    if(any(lessThan(screen,clip.xy))||any(greaterThanEqual(screen,clip.zw)))discard;
    vec2 sampleUV=flip(uv);
    float shape=texture(mask,sampleUV).a;
    float fillCoverage=0.0;
    if(settings.x>0.0&&fillInk.a!=0.0&&shape>0.0)
     fillCoverage=(settings.z>0.0?max(0.0,shape-texture(inner,sampleUV).a):shape)*settings.x;
    if(fillCoverage<=0.0)discard;
    vec2 fieldUV=spatialFieldUV(screen,fieldSize);
    {
     // The field alpha describes emission, while geometry supplies surface coverage.
     vec4 fill=fillInk.a<0.0?vec4((fillInk.a<=-3.0?texture(patternField,fieldUV):fillInk.a== -2.0?texture(mappedField,fieldUV):texture(fillField,fieldUV)).rgb,1.0):fillInk;
     if(fillInk.a<0.0&&settings.w>0.0){int slot=int(settings.w)-1;fill.rgb=acMaterialInk(fill.rgb,sourceTuning[slot],inkTuning[slot],materialColors[slot],materialHasColor[slot],settings.y);}
     else fill.rgb=clamp(fill.rgb*settings.y,0.0,1.0);
     color=spatialInk(fill,fillCoverage);
    }
   }`,
 });
 const scene=new THREE.Scene(),camera=new THREE.Camera();
 const mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=false;scene.add(mesh);
 const names=['box','region','fillColor','options','clipRect','hole','placement'] as const;
 let capacity=0,atlas:ReturnType<typeof packSpatialGeometry>,atlasKey='',pad=1,bakes=0;
 let previousShapes:readonly BoxCoverage[]|undefined,count=0;
 const changed=new Set<typeof names[number]>();
 const cachedBounds=new Map<string,readonly PaintBounds[]>();
 const boundSlots:PaintBounds[]=[];
 const metrics={draws:0,get bakes(){return bakes;}};
 let materials:readonly (ACInkMaterial|undefined)[]=[];
 function attributes(size:number){
  if(size<=capacity)return;
  // Three caches the instance limit and buffer bindings on first draw.
  // Release those bindings before growing; keep the coverage atlas intact.
  if(capacity)geometry.dispose();
  capacity=2**Math.ceil(Math.log2(size));
  boundSlots.length=0;
  for(const name of names)geometry.setAttribute(name,new THREE.InstancedBufferAttribute(new Float32Array(capacity*4),4).setUsage(THREE.DynamicDrawUsage));
  for(const name of names)changed.add(name);
 }
 function trace(ctx:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,radii:readonly number[],radiiY?:readonly number[]){
  if(!(w>0&&h>0))return;
  ctx.beginPath();ctx.roundRect(x,y,w,h,radiiY?radii.map((r,i)=>({x:r,y:radiiY[i]})):[...radii]);ctx.fill();
 }
 function rebuild(shapes:readonly BoxCoverage[]){
  pad=2;
  atlas=packSpatialGeometry(shapes,pad);
  if(!atlas)return false;
  const {width,height,tiles,unique}=atlas;
  for(const {canvas,ctx} of [coverage,inner]){
   canvas.width=width;canvas.height=height;ctx.fillStyle='#fff';
  }
  cachedBounds.clear();
  for(const [id,shape] of unique){
   const {width:w,height:h,radii,radiiY}=shape;
   const insets=boxBorderInsets(shape);
   const tile=tiles.get(id)!,x=tile.x+pad,y=tile.y+pad;
   cachedBounds.set(id,[false,true].map(edge=>spatialPaintBounds(shape,tile,pad,width,height,false,edge)));
   trace(coverage.ctx,x,y,w,h,radii,radiiY);
   if(insets.some(n=>n>0)){const inset=insetBoxCoverage(shape,insets);trace(inner.ctx,x+insets[3],y+insets[0],inset.width,inset.height,inset.radii,inset.radiiY);}
  }
  const mask=coverageMask.upload();
  uniforms.mask.value=mask;uniforms.inner.value=innerMask.upload();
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
  setMaterials(legacy:ACSourceTuning,profiles:readonly [ACInkMaterial|undefined,ACInkMaterial|undefined]){
   materials=profiles;
   for(const slot of [0,1] as const){const p=profiles[slot],v=acMaterialUniforms(p??legacy,p);uniforms.sourceTuning.value[slot].set(...v.source);uniforms.inkTuning.value[slot].set(...v.ink);uniforms.materialColors.value[slot].set(...v.color);uniforms.materialHasColor.value[slot]=v.hasColor;}
  },
  setField(fill:THREE.Texture|undefined,mapped:THREE.Texture|undefined,pattern:THREE.Texture|undefined,w:number,h:number){
   uniforms.fillField.value=fill??blank;uniforms.mappedField.value=mapped??blank;uniforms.patternField.value=pattern??blank;uniforms.fieldSize.value.set(w,h);
  },
  setGeometry(items:readonly GeometryPaint[],allShapes=items.map(i=>i.shape)){
   if(allShapes!==previousShapes||!atlas){
    const signature=[...new Set(allShapes.map(key))].join(';');
    if(signature!==atlasKey){
     if(!rebuild(allShapes)){geometry.instanceCount=0;count=0;atlasKey='';return false;}
     atlasKey=signature;
    }
    previousShapes=allShapes;
   }
   count=items.length;geometry.instanceCount=count;
   if(!count||!atlas)return true;
   attributes(count);
   let i=0;
   for(const item of items){
    const fill=item.alpha>0&&item.ink?.[3]!==0;
    if(!fill)continue;
    const box=cachedBounds.get(key(item.shape))![item.ring?1:0];
    set('box',i,item.x-box.margin,item.y-box.margin,box.w,box.h);
    if(boundSlots[i]!==box){
     boundSlots[i]=box;
     set('hole',i,...box.hole);
     set('region',i,...box.region);
    }
    set('placement',i,item.offset?.[0]??0,item.offset?.[1]??0,0,0);
    set('clipRect',i,...(item.clip??[-1e5,-1e5,1e5,1e5]));
    let ink=item.ink??[0,0,0,-1] as const,brightness=item.brightness;
    const profile=item.materialSlot===undefined?undefined:materials[item.materialSlot];
    if(item.pattern)ink=[0,0,0,-3];
    if(ink[3]>0&&profile){const rgb=acMaterialDisplayRGB(ink.slice(0,3),profile,brightness);ink=[rgb[0],rgb[1],rgb[2],ink[3]];brightness=1;}
    set('fillColor',i,...ink);
    set('options',i,item.alpha,brightness,+!!item.ring,item.materialSlot===undefined?0:item.materialSlot+1);
    i++;
   }
   count=i;geometry.instanceCount=count;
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
   geometry.dispose();material.dispose();coverageMask.dispose();innerMask.dispose();blank.dispose();
  },
 };
}

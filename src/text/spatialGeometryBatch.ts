import * as THREE from 'three';
import {createGaussianTextGlow} from '../scene/gaussianTextGlow.ts';
import {textGlowLayers} from '../properties/textGlow.ts';
import {createSpatialCoverageMask} from './spatialCoverageMask.ts';
import {spatialCoverageCompositeGLSL} from './spatialCoverageComposite.ts';
import {uiEmissionMathGLSL,activeV3Glow,v3CoreRadiance,v3TextEmissionEnabled,v3TextureGlowEnabled,v3ActiveSpread,v3BWThreshold,type ActiveUiEmission,type V3GlowSettings} from '../properties/uiEmission.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';
import {v3EmissionCompositeGLSL} from './uiEmissionV3Composite.ts';
import {createV3GlyphPropagation,type V3PropagationInput} from './uiEmissionPropagation.ts';
import {v3TextAccumulationScale} from '../scene/uiEmissionPropagationMath.mjs';
import {sameValue} from '../core/equality.ts';

export type BoxCoverage={width:number;height:number;radii:readonly number[];radiiY?:readonly number[];border:number;borders?:readonly [number,number,number,number]};
export type DisplayInk=readonly [number,number,number,number];
export type GeometryPaint={
 shape:BoxCoverage;x:number;y:number;ink?:DisplayInk;glowInk?:DisplayInk;
 alpha:number;brightness:number;ring?:boolean;glow?:boolean;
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
const EDGE=2048;
export function boxGlowSettings(emission?:ActiveUiEmission){
 const g=activeV3Glow(emission);
 if(!g||v3TextEmissionEnabled(g)&&g.propagation==='joint'||!v3ActiveSpread(g))return;
 return g;
}
export function spatialGeometryPadding(spread:number,canonical=false){
 return spread>0?canonical?Math.ceil(spread+Math.SQRT1_2)+2:Math.ceil(spread*2.4)+2:2;
}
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
export function createSpatialGeometryBatch(renderer:THREE.WebGLRenderer,onEmissionReady:()=>void=()=>{}){
 const coverage=shapeContext(),inner=shapeContext();
 const coverageMask=createSpatialCoverageMask(coverage.canvas),innerMask=createSpatialCoverageMask(inner.canvas);
 const halo=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
 let blur:ReturnType<typeof createGaussianTextGlow>|undefined;
 let propagation:ReturnType<typeof createV3GlyphPropagation>|undefined,propagationInput:V3PropagationInput|undefined;
 let v3:V3GlowSettings|undefined,canonical=false,canonicalAtlas=false,haloReady=true,fieldRevision=0;
 let haloReason='';
 const blank=new THREE.DataTexture(new Uint8Array([0,0,0,0]),1,1);blank.needsUpdate=true;
 const uniforms={
  mask:{value:blank as THREE.Texture},inner:{value:blank as THREE.Texture},halo:{value:blank as THREE.Texture},
  fillField:{value:blank as THREE.Texture},glowField:{value:blank as THREE.Texture},
  viewport:{value:new THREE.Vector2()},fieldSize:{value:new THREE.Vector2(1,1)},
  glowOpacity:{value:new THREE.Vector3()},hasHalo:{value:false},
  coreEnabled:{value:false},coreLocked:{value:true},coreCap:{value:false},coreTuning:{value:new THREE.Vector4(1,0,0,0)},
  v3HaloEnabled:{value:false},v3Text:{value:false},v3Texture:{value:false},
  v3Coverage:{value:blank as THREE.Texture},v3Color:{value:blank as THREE.Texture},v3Unit:{value:blank as THREE.Texture},
  v3Anchor:{value:blank as THREE.Texture},v3Backdrop:{value:blank as THREE.Texture},
  v3Gain:{value:1},v3Uniform:{value:0},v3Highlight:{value:0},v3TextLimit:{value:-1},v3Scale:{value:1},
  v3PatternLimit:{value:-1},v3PatternCoupled:{value:false},v3VisibleThreshold:{value:0},v3Background:{value:new THREE.Vector3(1,0,0)},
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
   in vec4 box,region,fillColor,glowColor,options,clipRect;
   uniform vec2 viewport;
   out vec2 screen,uv;
   flat out vec4 fillInk,glowInk,settings,clip;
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
    fillInk=fillColor;glowInk=glowColor;settings=options;clip=clipRect;
    vec2 outputPoint=screen+placement.xy;
    gl_Position=vec4(outputPoint.x/viewport.x*2.0-1.0,1.0-outputPoint.y/viewport.y*2.0,0.0,1.0);
   }`,
  fragmentShader:`
   precision highp float;
   uniform sampler2D mask,inner,halo,fillField,glowField;
   uniform vec2 fieldSize;
   uniform vec3 glowOpacity;
   uniform bool hasHalo,coreEnabled,coreLocked,coreCap;
   uniform vec4 coreTuning;
   uniform bool v3HaloEnabled,v3Text,v3Texture,v3PatternCoupled;
   uniform sampler2D v3Coverage,v3Color,v3Unit,v3Anchor,v3Backdrop;
   uniform float v3Gain,v3Uniform,v3Highlight,v3TextLimit,v3Scale,v3PatternLimit,v3VisibleThreshold;
   uniform vec3 v3Background;
   in vec2 screen,uv;
   flat in vec4 fillInk,glowInk,settings,clip;
   out vec4 color;
   ${spatialCoverageCompositeGLSL}
   ${SCENE_COLOR_SPACE_GLSL}
   ${uiEmissionMathGLSL}
   ${v3EmissionCompositeGLSL}
   void main(){
    if(any(lessThan(screen,clip.xy))||any(greaterThanEqual(screen,clip.zw)))discard;
    vec2 sampleUV=flip(uv);
    float shape=texture(mask,sampleUV).a;
    float fillCoverage=0.0,haloCoverage=0.0;
    if(settings.x>0.0&&fillInk.a!=0.0&&shape>0.0)
     fillCoverage=(settings.z>0.0?max(0.0,shape-texture(inner,sampleUV).a):shape)*settings.x;
    if(hasHalo&&!v3HaloEnabled&&settings.w>0.0&&glowInk.a!=0.0&&shape<1.0)
     haloCoverage=spatialHaloAlpha(texture(halo,sampleUV).rgb*glowOpacity)*(1.0-shape);
    bool canonicalHalo=v3HaloEnabled&&settings.w>0.0&&shape<1.0;
    if(max(fillCoverage,haloCoverage)<=0.0&&!canonicalHalo)discard;
    vec2 fieldUV=spatialFieldUV(screen,fieldSize);
    color=vec4(0.0);
    if(canonicalHalo){
     float exterior=1.0-shape;
     // Managed box shadows are exterior paint. Preserve their native silhouette,
     // while sourcing light and texture with the same V3 math as glyphs.
     if(v3Texture){
      float weight=texture(v3Anchor,sampleUV).r;
      if(v3PatternLimit>=0.0)weight=min(weight,v3PatternLimit);
      if(weight>0.0){
       vec3 original=linearColour(texture(v3Backdrop,fieldUV).rgb);
       vec3 base=v3Background.z>1.5?original:uiBackground(original,v3Background);
       vec3 source=v3VisibleThreshold>0.0?linearColour(uiVisibleColorSource(displayColour(original),v3VisibleThreshold)):original;
       vec3 pattern=v3PatternTarget(source,base,weight,v3PatternCoupled?v3Gain:1.0,v3PatternCoupled?v3Uniform:0.0);
       color=v3Overlay(displayColour(base),displayColour(mix(base,pattern,exterior)),0.0);
      }
     }
     if(v3Text){
      float weight=texture(v3Coverage,sampleUV).r*v3Scale;
      if(v3TextLimit>=0.0)weight=min(weight,v3TextLimit);
      if(weight>0.0){
       vec3 light=texture(v3Color,fieldUV).rgb*v3Gain;
       if(v3Uniform>0.0)light+=texture(v3Unit,fieldUV).rgb*v3Uniform;
       vec3 rgb=displayColour(v3Response(weight*light,v3Highlight));
       color=over(v3EmissionLayer(rgb,0.0)*exterior,color);
      }
     }
    }
    if(haloCoverage>0.0){
     vec4 glow=glowInk.a<0.0?texture(glowField,fieldUV):glowInk;
     glow.rgb=clamp(glow.rgb*settings.y,0.0,1.0);
     color=spatialInk(glow,haloCoverage);
    }
    if(fillCoverage>0.0){
     // The field alpha describes emission, while geometry supplies surface coverage.
     vec4 fill=fillInk.a<0.0?vec4(texture(fillField,fieldUV).rgb,1.0):fillInk;
     fill.rgb=clamp(fill.rgb*settings.y,0.0,1.0);
     if(coreEnabled&&(!coreLocked||coreTuning.w>0.0))
      fill.rgb=displayColour(v3CoreInk(fill.rgb,coreLocked,coreTuning.x,coreTuning.y,coreCap,coreTuning.z,fillInk.a<0.0?coreTuning.w:0.0));
     color=over(spatialInk(fill,fillCoverage),color);
    }
   }`,
 });
 const scene=new THREE.Scene(),camera=new THREE.Camera();
 const mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=false;scene.add(mesh);
 const names=['box','region','fillColor','glowColor','options','clipRect','hole','placement'] as const;
 let capacity=0,atlas:ReturnType<typeof packSpatialGeometry>,atlasKey='',pad=1,bakes=0;
 let previousShapes:readonly BoxCoverage[]|undefined,previousSpread=-1,previousCanonical=false,count=0;
 const changed=new Set<typeof names[number]>();
 const cachedBounds=new Map<string,readonly PaintBounds[]>();
 const boundSlots:PaintBounds[]=[];
 const metrics={draws:0,get bakes(){return bakes;}};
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
 function rebuild(shapes:readonly BoxCoverage[],spread:number,useV3=false){
  pad=spatialGeometryPadding(spread,useV3);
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
   cachedBounds.set(id,[false,true].flatMap(glow=>[false,true].map(edge=>
    spatialPaintBounds(shape,tile,pad,width,height,glow,edge))));
   trace(coverage.ctx,x,y,w,h,radii,radiiY);
   if(insets.some(n=>n>0)){const inset=insetBoxCoverage(shape,insets);trace(inner.ctx,x+insets[3],y+insets[0],inset.width,inset.height,inset.radii,inset.radiiY);}
  }
  const mask=coverageMask.upload();
  uniforms.mask.value=mask;uniforms.inner.value=innerMask.upload();
  uniforms.hasHalo.value=spread>0&&!useV3;
  if(spread>0&&!useV3){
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
  get haloReady(){return haloReady;},
  get haloReason(){return haloReason;},
  setEmissionGlow(emission?:ActiveUiEmission,automatic=true){
   const next=automatic?boxGlowSettings(emission):undefined,nextCanonical=!!activeV3Glow(emission);
   const u=uniforms;
   const background=[emission?.backgroundBrightness??1,emission?.backgroundOffset??0,emission?.backgroundMode==='local'?2:Number(emission?.backgroundMode==='highlights')] as const;
   const threshold=v3BWThreshold(emission);
   const changed=canonical!==nextCanonical||!sameValue(v3,next)||
    !!next&&(u.v3VisibleThreshold.value!==threshold||!sameValue(u.v3Background.value.toArray(),background));
   if(!changed)return false;
   canonical=nextCanonical;v3=next;
   u.v3Text.value=!!next&&v3TextEmissionEnabled(next);u.v3Texture.value=!!next&&v3TextureGlowEnabled(next);
   u.v3Gain.value=2**(next?.stops??0);u.v3Uniform.value=next?.uniform??0;u.v3Highlight.value=next?.highlight??0;
   u.v3TextLimit.value=next?.textAccumulationLimit??-1;u.v3PatternLimit.value=next?.patternAccumulationLimit??-1;
   u.v3Scale.value=next&&u.v3Text.value?v3TextAccumulationScale(next.spread,next.distribution,next.textAccumulationLimit):1;
   u.v3PatternCoupled.value=next?.patternIntensityCoupled===true;u.v3VisibleThreshold.value=threshold;u.v3Background.value.set(...background);
   if(!next){propagation?.clear();u.v3HaloEnabled.value=false;}
   return true;
  },
  setEmissionCore(emission?:ActiveUiEmission){
   const g=activeV3Glow(emission),core=g?v3CoreRadiance(g):{gain:1,uniform:0};
   const enabled=!!g,locked=g?.coreLock??true,cap=g?.cap??false;
   // Protected cores do not need a repaint when unrelated intensity changes.
   const tuning=[locked?1:core.gain,locked?0:core.uniform,locked?0:g?.highlight??0,g?emission?.paleAmount??0:0] as const;
   const u=uniforms;
   const changed=u.coreEnabled.value!==enabled||u.coreLocked.value!==locked||u.coreCap.value!==cap||
    u.coreTuning.value.x!==tuning[0]||u.coreTuning.value.y!==tuning[1]||u.coreTuning.value.z!==tuning[2]||u.coreTuning.value.w!==tuning[3];
   if(changed){
    u.coreEnabled.value=enabled;u.coreLocked.value=locked;u.coreCap.value=cap;u.coreTuning.value.set(...tuning);
   }
   return changed;
  },
  setField(fill:THREE.Texture|undefined,glow:THREE.Texture|undefined,w:number,h:number,backdrop?:THREE.Texture,revision=0){
   uniforms.fillField.value=fill??blank;uniforms.glowField.value=glow??blank;uniforms.fieldSize.value.set(w,h);
   uniforms.v3Backdrop.value=backdrop??blank;fieldRevision=revision;
  },
  setGeometry(items:readonly GeometryPaint[],spread:number,strength:number,allShapes=items.map(i=>i.shape)){
   const useV3=canonical&&!!v3&&spread>0&&strength>0;
   if(allShapes!==previousShapes||spread!==previousSpread||useV3!==previousCanonical||!atlas){
    const signature=[spread,useV3,...new Set(allShapes.map(key))].join(';');
    if(signature!==atlasKey){
     canonicalAtlas=useV3;
     if(!rebuild(allShapes,spread,useV3)){
      canonicalAtlas=false;
      // Do not discard existing fills just because the larger V3 halo cannot fit.
      if(!useV3||!rebuild(allShapes,0)){geometry.instanceCount=0;count=0;atlasKey='';return false;}
     }
     atlasKey=signature;
    }
    previousShapes=allShapes;previousSpread=spread;previousCanonical=useV3;
   }
   haloReady=!canonical;haloReason='';
   uniforms.v3HaloEnabled.value=false;
   if(useV3&&v3&&canonicalAtlas&&items.some(item=>item.glow)){
    const mask=coverageMask.texture,u=uniforms;
    propagation??=createV3GlyphPropagation(renderer,onEmissionReady);
    propagationInput??={
     mask:{value:mask},baseFill:{value:u.fillField.value},baseContour:{value:u.v3Backdrop.value},
     filledMask:{value:mask},hasFilledMask:{value:true},fixedGlow:{value:false},fixedColor:{value:new THREE.Vector3()},
     surface:{value:new THREE.Vector4()},maskBounds:{value:new THREE.Vector4()},backdropSize:{value:u.fieldSize.value},
     core:{value:blank},v3TextEffect:{value:0},v3NeutralEdges:{value:false},v3NeutralThreshold:{value:.5},
     v3ContourRevision:{value:0},documentBoldStroke:{value:false},
    };
    const input=propagationInput;
    input.mask.value=mask;input.filledMask.value=mask;input.baseFill.value=u.fillField.value;input.baseContour.value=u.v3Backdrop.value;
    input.maskBounds.value.set(0,0,mask.image.width,mask.image.height);
    // Atlas tiles have a full kernel radius of separation. Their positions on
    // the screen are irrelevant to scalar coverage; the color field is leased
    // from the same renderer-wide cache as text's separate propagation.
    const fields=propagation.update(v3,1,fieldRevision,input,false);
    haloReady=!!fields&&(!u.v3Texture.value||!!fields.anchor)&&(!u.v3Text.value||!!fields.color);
    if(haloReady&&fields){
     u.v3HaloEnabled.value=true;u.v3Coverage.value=fields.halo;u.v3Color.value=fields.color??blank;
     u.v3Unit.value=fields.colorUniform??blank;u.v3Anchor.value=fields.anchor??blank;
    }else haloReason='The canonical V3 box coverage field is pending.';
   }else if(useV3&&!canonicalAtlas)haloReason='The V3 box halo atlas exceeds the existing coverage budget.';
   else if(canonical)haloReason='This geometry has no supported canonical halo mode.';
   count=items.length;geometry.instanceCount=count;
   if(!count||!atlas)return true;
   attributes(count);
   const layers=textGlowLayers(strength,spread);
   uniforms.glowOpacity.value.set(layers[0]?.opacity??0,layers[1]?.opacity??0,layers[2]?.opacity??0);
   let i=0;
   for(const item of items){
    const fill=item.alpha>0&&item.ink?.[3]!==0;
    const glow=haloReady&&spread>0&&strength>0&&item.glow&&item.glowInk?.[3]!==0;
    if(!fill&&!glow)continue;
    const box=cachedBounds.get(key(item.shape))![(glow?2:0)+(!fill||item.ring?1:0)];
    set('box',i,item.x-box.margin,item.y-box.margin,box.w,box.h);
    if(boundSlots[i]!==box){
     boundSlots[i]=box;
     set('hole',i,...box.hole);
     set('region',i,...box.region);
    }
    set('placement',i,item.offset?.[0]??0,item.offset?.[1]??0,0,0);
    set('clipRect',i,...(item.clip??[-1e5,-1e5,1e5,1e5]));
    set('fillColor',i,...(item.ink??[0,0,0,-1]));
    set('glowColor',i,...(item.glowInk??[0,0,0,-1]));
    set('options',i,item.alpha,item.brightness,+!!item.ring,+!!glow);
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
   geometry.dispose();material.dispose();coverageMask.dispose();innerMask.dispose();halo.dispose();blur?.dispose();propagation?.dispose();blank.dispose();
  },
 };
}

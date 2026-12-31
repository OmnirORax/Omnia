import * as T from 'three';
import {createNodeGlowBounds} from './nodeGlowBounds.ts';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {worldSpatialGlowSource} from './spatialMaterialPaint.ts';
import {acSourceInkGLSL} from '../properties/acSourceInk.ts';
import {createACGpuPropagation,type ACGpuField} from '../text/uiEmissionGpuPropagation.ts';
import {acTextAccumulationScale} from '../scene/uiEmissionPropagationMath.mjs';
import {frameUniforms,worldACCompositionGLSL} from './acGlow.ts';
import {uiEmissionMathGLSL,acHueShift,acHueSourceGLSL,acRawHueStrength,acTextEmissionEnabled,type ACGlowSettings} from '../properties/uiEmission.ts';
import {acSourceGLSL,acEmissionCompositeGLSL} from '../text/uiEmissionACComposite.ts';
import {SCENE_COLOR_SPACE_GLSL} from '../scene/pulse.ts';

// Keep the source in half-float range even at 22 stops. Undo this common
// scale after filtering. An explicit AC source cap still applies before blur.
export function nodeSpreadRadiance(g:ACGlowSettings){
 const gain=2**g.stops,scale=g.cap?1:Math.max(1,gain,g.uniform);
 return [gain/scale,g.uniform/scale,g.highlight,scale] as const;
}

export function activeSpread(g?:ACGlowSettings){
 return g&&acTextEmissionEnabled(g)&&g.spread>0?g:undefined;
}

// Plan at settings changes, never during scene traversal. The caller owns
// target identity (category today, individual material/instance in future).
// Core paint and local RGB do not affect the propagation identity.
export function planGeometrySpread<K>(targets:readonly {id:K;profile?:ACGlowSettings;wallpaper:number}[]){
 const slots=new Map<string,number>(),routes=new Map<K,number>(),profiles:ACGlowSettings[]=[];
 for(const target of targets){
  const g=activeSpread(target.profile);if(!g)continue;
  const key=JSON.stringify([g.propagation,g.propagation==='separate'?target.wallpaper:null,
   g.spread,g.distribution,g.highlight,g.sharp,g.stops,g.uniform,g.cap,acRawHueStrength(g),
   acHueShift(g),g.textAccumulationLimit??-1,g.colorLimit?.enabled?g.colorLimit.saturation:-1,g.colorLimit?.brightness??1]);
  let slot=slots.get(key);
  if(slot===undefined){slot=profiles.length;slots.set(key,slot);profiles.push(g);}
  routes.set(target.id,slot);
 }
 return {profiles,routes};
}

// Fields run sequentially at the same pixel ratio. Both packed modes use
// the joint kernel. Keep one warm FFT per distinct kernel and one temporary
// wallpaper input, while each field owns its persistent output and coverage.
export class GeometrySpreadScratch {
 readonly packed=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false});
 private drivers:ReturnType<typeof createACGpuPropagation>[]=[];
 configure(profiles:readonly ACGlowSettings[]){
  const kernels:ACGlowSettings[]=[];
  const slots=profiles.map(g=>{
   const index=kernels.findIndex(k=>k.spread===g.spread&&k.distribution===g.distribution);
   return index<0?kernels.push(g)-1:index;
  });
  this.trim(kernels.length);
  if(!profiles.some(g=>g.propagation==='separate'))this.packed.setSize(1,1);
  return slots;
 }
 driver(renderer:T.WebGLRenderer,slot:number){
  return this.drivers[slot]??=createACGpuPropagation(renderer);
 }
 private trim(count:number){
  while(this.drivers.length>count)this.drivers.pop()?.dispose();
 }
 dispose(){this.trim(0);this.packed.dispose();}
}

export function createNodeSpread(scratch:GeometrySpreadScratch){
 const tuning={value:new T.Vector4()},hue={value:new T.Vector2()},cap={value:false};
 const bounds=createNodeGlowBounds(),coverageOnly={value:false};
 const maskHeight={value:1},frame=frameUniforms(),internal={value:false};
 frame.worldACNode.value=true;frame.worldACPreview.value=false;
 let kernelSlot=0,field:ACGpuField|undefined;
 // Separate AC convolves wallpaper light independently of silhouette coverage.
 // Pack both into the document FFT's four real channels and normalize RGB only.
 let source:ReturnType<typeof worldSpatialGlowSource>;
 const {packed}=scratch;
 const pack=new T.ShaderMaterial({depthTest:false,depthWrite:false,blending:T.NoBlending,
  uniforms:{coverage:{value:null},wallpaper:{value:null},tuning,hue,cap,materialTuning:{value:new T.Vector4()},blackOnly:{value:false},fixedInk:{value:false},colorInk:{value:new T.Vector3()}},
  vertexShader:'varying vec2 coord;void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader:`${SCENE_COLOR_SPACE_GLSL}${uiEmissionMathGLSL}${acSourceInkGLSL}${acHueSourceGLSL}${acSourceGLSL}
   varying vec2 coord;uniform sampler2D coverage,wallpaper;
   uniform vec4 tuning,materialTuning;uniform vec2 hue;uniform bool cap,blackOnly,fixedInk;uniform vec3 colorInk;
   void main(){
    vec3 raw=fixedInk?colorInk:texture2D(wallpaper,coord).rgb;
    vec3 ink=linearColour(acHueSource(acSourceInk(raw,materialTuning,blackOnly),hue.x,hue.y));
    gl_FragColor=vec4(acSource(ink,tuning.x,tuning.y,cap),texture2D(coverage,coord).a);
   }`});
 const quad=new FullScreenQuad(pack);
 let profile:ACGlowSettings|undefined,external=false,ready=false;
 return {
  get active(){return !!profile;},
  uniforms:frame,
  get ready(){return ready;},
  get frame(){return ready&&external?frame:undefined;},
  configure(g:ACGlowSettings|undefined,wallpaper:boolean,slot:number){
   kernelSlot=slot;
   external=wallpaper;ready=false;internal.value=false;
   profile=activeSpread(g);
   if(!g||!profile)return;
   tuning.value.set(...nodeSpreadRadiance(g));
   hue.value.set(acRawHueStrength(g),acHueShift(g));cap.value=g.cap;
   frame.worldACRadianceScale.value=tuning.value.w;
   frame.worldACSharp.value=g.sharp;frame.worldACHighlight.value=g.highlight;
   frame.worldACAccumulation.value.set(acTextAccumulationScale(g.spread,g.distribution,g.textAccumulationLimit),g.textAccumulationLimit??-1);
   frame.worldACColorLimit.value.set(g.colorLimit?.enabled?g.colorLimit.saturation:-1,g.colorLimit?.brightness??1);
  },
  include(material:T.Material,object:T.Object3D){
   source??=worldSpatialGlowSource(material);
   coverageOnly.value=profile?.propagation==='separate'&&!!source?.ready.value;
   bounds.include(object);
   return coverageOnly.value;
  },
  begin(camera:T.Camera,width:number,height:number){bounds.begin(camera,width,height);source=undefined;maskHeight.value=height;ready=false;internal.value=false;},
  propagate(renderer:T.WebGLRenderer,target:T.WebGLRenderTarget,ratio:number,attachment=1){
   if(!profile||!source||!bounds.intersects(0,0,target.width,target.height,0))return;
   const gpu=scratch.driver(renderer,kernelSlot);
   const mask=target.textures[attachment];
   const separate=coverageOnly.value;
   if(separate){
    const u=pack.uniforms,m=source.source;
    u.wallpaper.value=source.field.value;u.coverage.value=mask;
    u.materialTuning.value=m.worldSourceMaterial.value;u.blackOnly.value=m.worldSourceBlackOnly.value;
    u.fixedInk.value=m.worldSourceHasColor.value;u.colorInk.value=m.worldSourceColor.value;
    packed.setSize(target.width,target.height);renderer.setRenderTarget(packed);quad.render(renderer);
   }
   const next=gpu.convolve(separate?packed.texture:mask,target.width,target.height,separate?'separate-radiance':'premultiplied',ratio,profile,field,bounds.intersects);
   frame.worldACSeparate.value=separate;
   frame.worldACRadianceScale.value=tuning.value.w/(separate&&gpu.kernelMass>0?gpu.kernelMass:1);
   if(next!==field)field?.dispose();
   field=next;frame.worldACHalo.value=next.field;frame.worldACCoverage.value=mask;
   ready=true;internal.value=!external;
  },
  dispose(){quad.dispose();pack.dispose();field?.dispose();},
  setCompositeReady(value:boolean){internal.value=value&&!external;},
  bindMix(mix:T.ShaderMaterial){
   Object.assign(mix.uniforms,frame,{nodeInternal:internal});
   mix.fragmentShader=SCENE_COLOR_SPACE_GLSL+'float uiPeak(vec3 c){return max(c.r,max(c.g,c.b));}'+acEmissionCompositeGLSL+
    worldACCompositionGLSL+'uniform bool nodeInternal;\n'+mix.fragmentShader.replace(/}\s*$/,`
     if(nodeInternal)gl_FragColor.rgb=worldACComposite(gl_FragColor.rgb,uv0);
    }`);
   mix.needsUpdate=true;
  },
  bindMask(mask:T.Material,geometry:boolean,slot:number,split:boolean){
   const outputs='layout(location=1) out vec4 nodeEmission;'+(split?'layout(location=2) out vec4 extraEmission;':'');
   const clear='nodeEmission=vec4(0.0);'+(split?'extraEmission=vec4(0.0);':'');
   mask.userData.spreadSlot=slot;
   const before=mask.onBeforeCompile,key=mask.customProgramCacheKey(),weight={value:-1};
   if(geometry)mask.userData.nodeSpreadWeight=weight;
   mask.onBeforeCompile=(shader,renderer)=>{
    before.call(mask,shader,renderer);
    const end=shader.fragmentShader.lastIndexOf('}');
    if(!geometry){
     shader.fragmentShader=`${outputs}
      ${shader.fragmentShader.slice(0,end)}
      ${clear}
      ${shader.fragmentShader.slice(end)}`;
     return;
    }
    Object.assign(shader.uniforms,{nodeCoverageOnly:coverageOnly,nodeMaskHeight:maskHeight,nodeWeight:weight,nodeTuning:tuning,nodeHue:hue,nodeCap:cap});
    // Namespace the shared AC functions because a spatial mask also binds
    // wallpaper color conversion. A negative weight selects the original mask.
    const math=(SCENE_COLOR_SPACE_GLSL+acHueSourceGLSL+acSourceGLSL)
     .replaceAll('displayColour','nodeDisplay').replaceAll('linearColour','nodeLinear');
    shader.fragmentShader=`${outputs}
     uniform float nodeWeight;uniform vec4 nodeTuning;uniform vec2 nodeHue;uniform bool nodeCap,nodeCoverageOnly;
     ${math}
     ${shader.fragmentShader.slice(0,end)}
     ${clear}
     if(nodeWeight>=0.0){
      nodeEmission.a=gl_FragColor.a*nodeWeight;
      if(!nodeCoverageOnly){
       vec3 ink=nodeLinear(acHueSource(nodeDisplay(max(gl_FragColor.rgb,vec3(0.0))),nodeHue.x,nodeHue.y));
       nodeEmission.rgb=acSource(ink,nodeTuning.x,nodeTuning.y,nodeCap);
      }
      ${slot===1?'extraEmission=nodeEmission;nodeEmission=vec4(0.0);':''}
      gl_FragColor.rgb=vec3(0.0);
     }
     ${shader.fragmentShader.slice(end)}`;
   };
   mask.customProgramCacheKey=()=>key+'|node-spread:'+geometry+':'+slot+':'+split;
  }
 };
}

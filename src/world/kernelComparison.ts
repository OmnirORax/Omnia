import * as T from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {LuminosityHighPassShader} from 'three/addons/shaders/LuminosityHighPassShader.js';
import {createACGpuPropagation,supportsACGpu,type ACGpuField} from '../text/uiEmissionGpuPropagation.ts';
import {DEFAULT_AC_GLOW,activeACGlow,activeUiEmission,type ACGlowSettings} from '../properties/uiEmission.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import {effectiveMotifGlow} from '../scene/imageV2Settings.ts';
import {acTextEmissionEnabled} from '../properties/uiEmission.ts';
import {acKernel} from '../scene/uiEmissionPropagationMath.mjs';

export type WorldKernelMode={spread?:number;response:boolean;controls?:true;sources?:true;haloOnly?:true};
export function worldKernelMode(search=typeof location==='undefined'?'':location.search):WorldKernelMode|undefined{
 const query=new URLSearchParams(search),mode=query.get('worldac');
 if(mode!=='kernel'&&mode!=='response'&&mode!=='controls'&&mode!=='sources')return;
 const raw=query.get('kernelspread'),spread=raw===null?undefined:Number(raw);
 return {spread:spread!==undefined&&Number.isFinite(spread)&&spread>=0?spread:undefined,response:mode!=='kernel',...((mode==='controls'||mode==='sources')?{controls:true as const}:{}),...(mode==='sources'?{sources:true as const}:{}),...(query.get('worldachalo')==='only'?{haloOnly:true as const}:{})};
}
/** Match the mass and approximate per-axis variance of the retained two
 * legacy blur levels. Their continuous Gaussian reference is documented
 * in bloomLabDot.mjs. The bright buffer is half the source mask resolution.
 * This is a starting calibration, not a claim of pixel-exact parity. */
export function legacyEquivalentKernelSpread(legacySpread:number){
 const second=legacySpread*.12;
 const variance=(4+(4+(20/3)**2)*second)/(1+second);
 const moment=(spread:number)=>{
  const {radius,values}=acKernel(spread,-1,1,'color'),side=radius*2+1;
  let m=0;for(let i=0;i<values.length;i++)m+=(i%side-radius)**2*values[i];
  return m;
 };
 let low=0,high=1;
 while(moment(high)<variance)high*=2;
 // Resolve radius to the precision of the existing source raster.
 while(high-low>1){const mid=(low+high)/2;if(moment(mid)<variance)low=mid;else high=mid;}
 return Math.abs(moment(low)-variance)<Math.abs(moment(high)-variance)?low:high;
}
/** Keep the accepted normalized kernel and legacy gain. Convert CSS spread
 * to the actual bright-buffer raster, not graph DPR or device pixels. */
export function worldKernelControlTuning(ac:ACGlowSettings,brightWidth:number,brightHeight:number,cssWidth:number,cssHeight:number){
 const ratio=Math.min(brightWidth/Math.max(1,cssWidth),brightHeight/Math.max(1,cssHeight));
 return {spread:ac.spread*ratio,distribution:ac.distribution,gain:2**ac.stops};
}
export type WorldSourceChannel='nodeGlow'|'binderGlow'|undefined;
export type WorldSourcePlan={groups:ACGlowSettings[];gain:number;tuning:(channel:WorldSourceChannel)=>{group:number;gain:number;uniform:number}};
/** Only unequal kernels require separate propagation. Intensity differences
 * commute with linear convolution once each source has been scaled. */
export function worldSourcePlan(palette:TextPalette|undefined,channels:readonly WorldSourceChannel[]):WorldSourcePlan|undefined{
 const ordinary=activeACGlow(activeUiEmission(palette));
 if(!ordinary)return;
 const setting=(channel:WorldSourceChannel)=>channel?effectiveMotifGlow(palette,channel)??ordinary:ordinary;
 const used=[...new Set(channels)],groups:ACGlowSettings[]=[];
 const assignments=new Map<WorldSourceChannel,number>();
 let gain=0;
 for(const channel of used){
  const ac=setting(channel);if(!acTextEmissionEnabled(ac))continue;
  let group=groups.findIndex(g=>g.spread===ac.spread&&g.distribution===ac.distribution);
  if(group<0){group=groups.length;groups.push(ac);}
  assignments.set(channel,group);gain=Math.max(gain,2**ac.stops+ac.uniform);
 }
 gain=gain||1;
 if(!groups.length)groups.push(ordinary);
 return {groups,gain,tuning(channel){
  const group=assignments.get(channel),ac=setting(channel);
  return group===undefined?{group:0,gain:0,uniform:0}:{group,gain:2**ac.stops/gain,uniform:ac.uniform/gain};
 }};
}
export type WorldKernelComparison={
 readonly response?:boolean;
 readonly controlsActive?:boolean;
 readonly sourceControls?:boolean;
 prepareSources?:(channels:readonly WorldSourceChannel[])=>number;
 sourceTuning?:(channel:WorldSourceChannel)=>{group:number;gain:number;uniform:number};
 readonly secondHalo?:T.Texture;
 readonly thirdHalo?:T.Texture;
 readonly haloOnly?:boolean;
 readonly diagnostics?:{spread:number;distribution:number;gain:number;cssSpread:number;bufferWidth:number;bufferHeight:number};
 configure?:(palette:TextPalette|undefined,cssWidth:number,cssHeight:number)=>void;
 gain?:()=>number;
 propagate:(renderer:T.WebGLRenderer,source:T.WebGLRenderTarget,legacySpread:number)=>T.Texture;
 dispose:()=>void;
};
/** Diagnostic only: original world mask, original bright extraction, old
 * additive composition; substitute AC's normalized radial convolution.
 * No AC source-response, motif intensity or label changes are involved. */
export function createWorldKernelComparison(renderer:T.WebGLRenderer,mode:WorldKernelMode):WorldKernelComparison|undefined{
 if(!supportsACGpu(renderer)){console.warn('World kernel comparison unavailable; using legacy bloom');return;}
 const bright=new T.WebGLRenderTarget(1,1,{type:T.HalfFloatType,depthBuffer:false});
 const uniforms=T.UniformsUtils.clone(LuminosityHighPassShader.uniforms);
 uniforms.luminosityThreshold.value=0;uniforms.smoothWidth.value=.01;
 const extract=new T.ShaderMaterial({uniforms,vertexShader:LuminosityHighPassShader.vertexShader,fragmentShader:LuminosityHighPassShader.fragmentShader,depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false});
 const quad=new FullScreenQuad(extract),propagation=createACGpuPropagation(renderer);
 let field:ACGpuField|undefined,previousSpread=-1,spread=0;
 let ac:ACGlowSettings|undefined,cssWidth=1,cssHeight=1,referenceMass=1;
 let diagnostics:WorldKernelComparison['diagnostics'],palette:TextPalette|undefined,plan:WorldSourcePlan|undefined;
 const extra:{driver:ReturnType<typeof createACGpuPropagation>;field?:ACGpuField}[]=[];
 let groupCount=1;
 function releaseExtra(count:number){while(extra.length>count){const item=extra.pop()!;item.field?.dispose();item.driver.dispose();}}
 return {
  response:mode.response,haloOnly:mode.haloOnly,sourceControls:mode.sources,
  get secondHalo(){return extra[0]?.field?.field;},
  get thirdHalo(){return extra[1]?.field?.field;},
  prepareSources(channels){
   plan=mode.sources?worldSourcePlan(palette,channels):undefined;
   groupCount=plan?.groups.length??1;releaseExtra(groupCount-1);
   return groupCount;
  },
  sourceTuning:channel=>plan?.tuning(channel)??{group:0,gain:1,uniform:0},
  get diagnostics(){return diagnostics;},
  get controlsActive(){return !!ac;},
  configure(value,w,h){if(!mode.controls)return;palette=value;ac=activeACGlow(activeUiEmission(palette));cssWidth=w;cssHeight=h;},
  gain:()=>ac?(plan?.gain??2**ac.stops)/referenceMass:1,
  propagate(r,source,legacySpread){
   const w=Math.max(1,Math.round(source.width/2)),h=Math.max(1,Math.round(source.height/2));
   bright.setSize(w,h);
   const extractSource=(index:number)=>{uniforms.tDiffuse.value=source.textures[index];r.setRenderTarget(bright);quad.render(r);};
   extractSource(0);
   if(previousSpread!==legacySpread){
    previousSpread=legacySpread;spread=legacyEquivalentKernelSpread(legacySpread);
    // Match the accepted reference's energy at its calibrated radius, not
    // at every slider position. Changing spread then extends radiance
    // without continuously renormalizing it away.
    referenceMass=acKernel(spread,-1,1,'joint').values.reduce((sum,v)=>sum+v,0)||1;
   }
   const tuning=ac?worldKernelControlTuning(plan?.groups[0]??ac,w,h,cssWidth,cssHeight):undefined;
   const radius=mode.spread??tuning?.spread??spread,distribution=tuning?.distribution??DEFAULT_AC_GLOW.distribution;
   diagnostics={spread:radius,distribution,gain:ac?(plan?.gain??2**ac.stops)/referenceMass:1,cssSpread:plan?.groups[0]?.spread??ac?.spread??radius*Math.max(cssWidth/w,cssHeight/h),bufferWidth:w,bufferHeight:h};
   field=propagation.convolve(bright.texture,w,h,ac?'radiance-emission':'radiance',1,{...DEFAULT_AC_GLOW,spread:radius,distribution},field);
   if(plan)for(let i=1;i<groupCount;i++){
    const settings=worldKernelControlTuning(plan.groups[i],w,h,cssWidth,cssHeight);
    extractSource(i);const item=extra[i-1]??(extra[i-1]={driver:createACGpuPropagation(renderer)});
    item.field=item.driver.convolve(bright.texture,w,h,'radiance-emission',1,{...DEFAULT_AC_GLOW,spread:mode.spread??settings.spread,distribution:settings.distribution},item.field);
   }
   return field.field;
  },
  dispose(){field?.dispose();releaseExtra(0);propagation.dispose();bright.dispose();extract.dispose();quad.dispose();},
 };
}

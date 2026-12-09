import * as T from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {LuminosityHighPassShader} from 'three/addons/shaders/LuminosityHighPassShader.js';
import {createACGpuPropagation,supportsACGpu,type ACGpuField} from '../text/uiEmissionGpuPropagation.ts';
import {DEFAULT_AC_GLOW} from '../properties/uiEmission.ts';
import {acKernel} from '../scene/uiEmissionPropagationMath.mjs';

export type WorldKernelMode={spread?:number;response:boolean};
export function worldKernelMode(search=typeof location==='undefined'?'':location.search):WorldKernelMode|undefined{
 const query=new URLSearchParams(search),mode=query.get('worldac');
 if(mode!=='kernel'&&mode!=='response')return;
 const raw=query.get('kernelspread'),spread=raw===null?undefined:Number(raw);
 return {spread:spread!==undefined&&Number.isFinite(spread)&&spread>=0?spread:undefined,response:mode==='response'};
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
export type WorldKernelComparison={
 readonly response?:boolean;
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
 return {
  response:mode.response,
  propagate(r,source,legacySpread){
   const w=Math.max(1,Math.round(source.width/2)),h=Math.max(1,Math.round(source.height/2));
   bright.setSize(w,h);uniforms.tDiffuse.value=source.texture;
   r.setRenderTarget(bright);quad.render(r);
   if(previousSpread!==legacySpread){previousSpread=legacySpread;spread=mode.spread??legacyEquivalentKernelSpread(legacySpread);}
   field=propagation.convolve(bright.texture,w,h,'radiance',1,{...DEFAULT_AC_GLOW,spread},field);
   return field.field;
  },
  dispose(){field?.dispose();propagation.dispose();bright.dispose();extract.dispose();quad.dispose();},
 };
}

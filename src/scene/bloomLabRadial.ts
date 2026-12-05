import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {radialMathGLSL,radialKernel} from './bloomLabRadialMath.ts';

/** Direct emitter-space model. No dependency on previous glow algorithms.
 * Source radiance is linear RGB multiplied by the actual ink coverage.
 * A normalized Gaussian is isotropic before its negligible finite truncation.
 * Its two separable passes are one convolution, not two glow layers.
 */
export function createBloomLabRadial(renderer:THREE.WebGLRenderer,wallpaper:THREE.Texture,mask:THREE.Texture,width:number,height:number){
 const quad=new FullScreenQuad();
 const targets=Array.from({length:4},()=>new THREE.WebGLRenderTarget(width,height,{
  depthBuffer:false,type:THREE.HalfFloatType,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter
 }));
 const [input,scratch,rawHalo,uniformHalo]=targets;
 const vertexShader='in vec3 position;in vec2 uv;out vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}';
 function shader(fragment:string,uniforms:Record<string,THREE.IUniform>){
  return new THREE.RawShaderMaterial({glslVersion:THREE.GLSL3,vertexShader,
   fragmentShader:'precision highp float;precision highp sampler2D;in vec2 vUv;\n'+fragment,
   uniforms,depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false});
 }
 function draw(mat:THREE.RawShaderMaterial,target:THREE.WebGLRenderTarget|null){
  quad.material=mat;renderer.setRenderTarget(target);quad.render(renderer);
 }
 const source=shader(radialMathGLSL+`
  uniform sampler2D wallpaper,mask;uniform bool uniformPower;out vec4 outColor;
  void main(){
   ivec2 px=ivec2(gl_FragCoord.xy);
   vec3 c=linearRGB(texelFetch(wallpaper,px,0).rgb);
   float coverage=texelFetch(mask,px,0).r;
   outColor=vec4((uniformPower?equalPeak(c):c)*coverage,1.0);
  }`,{wallpaper:{value:wallpaper},mask:{value:mask},uniformPower:{value:false}});
 // The buffer length follows the existing lab slider's maximum spread.
 // Only the active radius is sampled. Weights are computed once on CPU.
 const maxSpread=80;
 const weights=new Float32Array(maxSpread+1);
 const convolution=shader(`
  uniform sampler2D source;uniform ivec2 axis;uniform int radius;
  uniform float weights[${maxSpread+1}];out vec4 outColor;
  void main(){
   ivec2 p=ivec2(gl_FragCoord.xy),size=textureSize(source,0);
   vec3 sum=texelFetch(source,p,0).rgb*weights[0];
   for(int i=1;i<=radius;i++){
    ivec2 a=p-axis*i,b=p+axis*i;
    if(all(greaterThanEqual(a,ivec2(0)))&&all(lessThan(a,size)))sum+=texelFetch(source,a,0).rgb*weights[i];
    if(all(greaterThanEqual(b,ivec2(0)))&&all(lessThan(b,size)))sum+=texelFetch(source,b,0).rgb*weights[i];
   }
   outColor=vec4(sum,1.0);
  }`,{source:{value:input.texture},axis:{value:new THREE.Vector2(1,0)},radius:{value:0},weights:{value:weights}});
 const composite=shader(radialMathGLSL+`
  uniform sampler2D wallpaper,mask,halo;uniform float intensity,background;uniform bool enabled;
  out vec4 outColor;
  void main(){
   ivec2 px=ivec2(gl_FragCoord.xy);
   vec3 core=linearRGB(texelFetch(wallpaper,px,0).rgb);
   float coverage=texelFetch(mask,px,0).r;
   vec3 base=core*background;
   vec3 light=enabled?texelFetch(halo,px,0).rgb*intensity:vec3(0.0);
   // One proportional mapping after all contributions have been summed.
   // Preserve the background and use a common scalar headroom for light.
   vec3 lit=base+limitRadiance(light)*(1.0-peak(base));
   // Sharp source-over, including fractional antialias coverage.
   outColor=vec4(displayRGB(mix(lit,core,coverage)),1.0);
  }`,{wallpaper:{value:wallpaper},mask:{value:mask},halo:{value:rawHalo.texture},intensity:{value:2},background:{value:0},enabled:{value:true}});
 let key='',bakes=0;
 function bake(spread:number){
  const kernel=radialKernel(spread);
  weights.fill(0);weights.set(kernel);
  const u=convolution.uniforms;u.radius.value=kernel.length-1;
  for(const [uniformPower,target] of [[false,rawHalo],[true,uniformHalo]] as const){
   source.uniforms.uniformPower.value=uniformPower;draw(source,input);
   u.source.value=input.texture;u.axis.value.set(1,0);draw(convolution,scratch);
   u.source.value=scratch.texture;u.axis.value.set(0,1);draw(convolution,target);
  }
  bakes++;
 }
 function render(sourceKey:string,settings:{intensity:number;spread:number;background:number},uniformPower:boolean){
  const spread=Math.min(maxSpread,Math.max(0,settings.spread));
  const enabled=spread>0&&settings.intensity>0;
  if(enabled){
   const next=sourceKey+':'+spread;
   if(key!==next){bake(spread);key=next;}
  }
  const u=composite.uniforms;
  u.halo.value=(uniformPower?uniformHalo:rawHalo).texture;u.intensity.value=settings.intensity;
  u.background.value=settings.background;u.enabled.value=enabled;
  draw(composite,null);
 }
 return {render,stats:()=>({bakes}),dispose(){
  source.dispose();convolution.dispose();composite.dispose();quad.dispose();for(const t of targets)t.dispose();
 }};
}

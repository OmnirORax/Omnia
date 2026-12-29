import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {reworkMathGLSL} from './bloomLabReworkMath.ts';

export type ReworkSettings={intensity:number;spread:number;protection:number;background:number};

/** Independent lab renderer. Only the raster source, mask and geometry
 * coordinates are shared with the historical comparisons.
 */
export function createBloomLabRework(renderer:THREE.WebGLRenderer,wallpaper:THREE.Texture,mask:THREE.Texture,nearest:THREE.Texture,width:number,height:number){
 const quad=new FullScreenQuad();
 const targets=Array.from({length:3},()=>new THREE.WebGLRenderTarget(width,height,{
  depthBuffer:false,type:THREE.HalfFloatType,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter
 }));
 const [input,scratch,filtered]=targets;
 const vertexShader='in vec3 position;in vec2 uv;out vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.0,1.0);}';
 function shader(fragment:string,uniforms:Record<string,THREE.IUniform>){
  return new THREE.RawShaderMaterial({glslVersion:THREE.GLSL3,vertexShader,
   fragmentShader:'precision highp float;precision highp sampler2D;in vec2 vUv;\n'+fragment,
   uniforms,depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false});
 }
 function draw(mat:THREE.RawShaderMaterial,target:THREE.WebGLRenderTarget|null){
  quad.material=mat;renderer.setRenderTarget(target);quad.render(renderer);
 }
 const pack=shader(reworkMathGLSL+`
  uniform sampler2D wallpaper,mask;out vec4 outColor;
  void main(){
   ivec2 px=ivec2(gl_FragCoord.xy);
   outColor=sourceVote(texelFetch(wallpaper,px,0).rgb)*texelFetch(mask,px,0).r;
  }`,{wallpaper:{value:wallpaper},mask:{value:mask}});
 const filter=shader(`
  uniform sampler2D source;uniform ivec2 axis;uniform int radius;
  uniform float spread;out vec4 outColor;
  void main(){
   ivec2 pos=ivec2(gl_FragCoord.xy),size=textureSize(source,0);
   vec4 sum=texelFetch(source,pos,0);float mass=1.0;
   // Gaussian is separable and radially symmetric before truncation.
   // At the requested reach its weight is one 8-bit code step.
   for(int i=1;i<=radius;i++){
    float q=float(i)/spread;
    if(q>1.0)break;
    float w=exp(-log(255.0)*q*q);
    ivec2 a=pos-axis*i,b=pos+axis*i;
    if(all(greaterThanEqual(a,ivec2(0)))&&all(lessThan(a,size)))sum+=w*texelFetch(source,a,0);
    if(all(greaterThanEqual(b,ivec2(0)))&&all(lessThan(b,size)))sum+=w*texelFetch(source,b,0);
    mass+=2.0*w;
   }
   outColor=sum/mass;
  }`,{source:{value:input.texture},axis:{value:new THREE.Vector2(1,0)},radius:{value:1},spread:{value:1}});
 const display=shader(reworkMathGLSL+`
  uniform sampler2D wallpaper,mask,nearestMap,votes;
  uniform float intensity,spread,protection,background;
  uniform bool recover;uniform int response;out vec4 outColor;
  void main(){
   ivec2 px=ivec2(gl_FragCoord.xy);
   vec3 raw=texelFetch(wallpaper,px,0).rgb;
   vec3 base=raw*background;
   float coverage=texelFetch(mask,px,0).r;
   float gain=emissionGain(intensity);
   // Original ink coverage, including antialias pixels, is never lit
   // by its own halo. Intensity can only lift the sharp source's peak.
   if(coverage>0.0){
    vec3 core=sourceDirection(raw)*mix(peak(raw),1.0,gain);
    // Diagnostic: neutral lift only within sharp ink, never the halo.
    if(response==2)core=mix(core,vec3(1.0),emissionGain(max(0.0,intensity-1.0)));
    outColor=vec4(mix(base,core,coverage),1.0);return;
   }
   vec4 site=texelFetch(nearestMap,px,0);
   float power=emissionPower(intensity,site.b,spread,response>0)*site.a;
   if(power<=0.0){outColor=vec4(base,1.0);return;}
   vec3 anchor=sourceDirection(texture(wallpaper,site.rg).rgb);
   vec3 tint=anchor;
   float t=emissionBlendWeight(site.b,spread,protection);
   if(t>0.0){
    vec4 farVote=texelFetch(votes,px,0);
    float fm=voteMass(farVote);
    if(fm>0.0){
     vec4 own=sourceVote(anchor);
     float am=voteMass(own);
     if(am>0.0){
      // Blend contributions, not chosen hue numbers; a single color
      // round-trips exactly and no chart seam can bias the mixture.
      vec4 combined=mix(own/am,farVote/fm,t);
      tint=resolveVote(combined,anchor,recover);
     }else{
      // A genuine neutral emitter keeps its protected neighborhood.
      // Its transition into chromatic surroundings is continuous.
      tint=sourceDirection(mix(anchor,resolveVote(farVote,anchor,recover),t));
     }
    }
   }
   // Add light using common display headroom, not a channel-specific
   // suppression or a clipping-driven whitening operation.
   vec3 lit=base+tint*power*(1.0-peak(base));
   outColor=vec4(lit,1.0);
  }`,{wallpaper:{value:wallpaper},mask:{value:mask},nearestMap:{value:nearest},votes:{value:filtered.texture},
   intensity:{value:2},spread:{value:40},protection:{value:2},background:{value:0},recover:{value:false},response:{value:0}});
 let sourceKey='',filterKey='',sourceBakes=0,filterBakes=0;
 function render(key:string,settings:ReworkSettings,recover:boolean,response=0){
  if(settings.intensity>0&&settings.spread>settings.protection){
   if(key!==sourceKey){
    draw(pack,input);sourceKey=key;filterKey='';sourceBakes++;
   }
   const next=key+':'+settings.spread;
   if(next!==filterKey){
    const u=filter.uniforms;
    u.radius.value=Math.floor(settings.spread);u.spread.value=settings.spread;
    u.source.value=input.texture;u.axis.value.set(1,0);draw(filter,scratch);
    u.source.value=scratch.texture;u.axis.value.set(0,1);draw(filter,filtered);
    filterKey=next;filterBakes++;
   }
  }
  const u=display.uniforms;
  u.intensity.value=settings.intensity;u.spread.value=settings.spread;
  u.protection.value=settings.protection;u.background.value=settings.background;u.recover.value=recover;u.response.value=response;
  draw(display,null);
 }
 return {render,stats:()=>({sourceBakes,filterBakes}),dispose(){
  pack.dispose();filter.dispose();display.dispose();quad.dispose();for(const t of targets)t.dispose();
 }};
}

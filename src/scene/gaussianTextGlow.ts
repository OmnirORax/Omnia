import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {TEXT_GLOW_SPREAD,textGlowLayers} from '../properties/textGlow.ts';
import {mipmapGlowVertex} from './mipmapTextGlow.ts';

const radiusLimit=Math.ceil(1.5*textGlowLayers(1,TEXT_GLOW_SPREAD.max).at(-1)!.blur);

/** Bake the SVG profile's three Gaussian coverage layers into the halo's RGB channels. */
export function createGaussianTextGlow(renderer:THREE.WebGLRenderer){
 const scratch=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
 const weights=Array.from({length:radiusLimit+1},()=>new THREE.Vector3());
 const uniforms={source:{value:scratch.texture},stepUV:{value:new THREE.Vector2()},
  weights:{value:weights},radius:{value:0},horizontal:{value:true},sourceLod:{value:0}};
 const material=new THREE.RawShaderMaterial({
  uniforms,glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,depthTest:false,depthWrite:false,blending:THREE.NoBlending,
  fragmentShader:`
   precision highp float;
   uniform sampler2D source;
   uniform vec2 stepUV;
   uniform vec3 weights[${radiusLimit+1}];
   uniform int radius;
   uniform bool horizontal;
   uniform float sourceLod;
   in vec2 vUv;
   out vec4 outColor;
   vec3 readCoverage(vec2 uv){
    vec4 coverage=textureLod(source,uv,sourceLod);
    return horizontal?vec3(coverage.a):coverage.rgb;
   }
   void main(){
    vec3 coverage=readCoverage(vUv)*weights[0];
    for(int i=1;i<=${radiusLimit};i++){
     if(i>radius)break;
     vec2 offset=float(i)*stepUV;
     coverage+=(readCoverage(vUv-offset)+readCoverage(vUv+offset))*weights[i];
    }
    outColor=vec4(coverage,1.0);
   }`,
 });
 const quad=new FullScreenQuad(material);
 return {bake(mask:THREE.CanvasTexture,target:THREE.WebGLRenderTarget,spread:number,pixelRatio:number,scale=1){
  const width=Math.ceil(mask.image.width*scale),height=Math.ceil(mask.image.height*scale);
  const sigma=textGlowLayers(1,spread).map(layer=>layer.blur*.5*pixelRatio*scale);
  const radii=sigma.map(n=>Math.min(radiusLimit,Math.ceil(3*n)));
  const radius=Math.max(...radii);
  const normalization=new THREE.Vector3();
  for(let offset=0;offset<=radius;offset++){
   for(const [channel,deviation] of sigma.entries()){
    weights[offset].setComponent(channel,offset===0?1:offset<=radii[channel]?Math.exp(-.5*(offset/deviation)**2):0);
   }
   normalization.addScaledVector(weights[offset],offset===0?1:2);
  }
  for(let offset=0;offset<=radius;offset++)weights[offset].divide(normalization);
  uniforms.radius.value=radius;
  scratch.setSize(width,height);target.setSize(width,height);
  const previous=renderer.getRenderTarget();
  try{
   uniforms.source.value=mask;uniforms.stepUV.value.set(1/width,0);uniforms.horizontal.value=true;uniforms.sourceLod.value=Math.log2(1/scale);
   renderer.setRenderTarget(scratch);quad.render(renderer);
   uniforms.source.value=scratch.texture;uniforms.stepUV.value.set(0,1/height);uniforms.horizontal.value=false;uniforms.sourceLod.value=0;
   renderer.setRenderTarget(target);quad.render(renderer);
  }finally{renderer.setRenderTarget(previous);}
 },dispose(){scratch.dispose();material.dispose();quad.dispose();}};
}

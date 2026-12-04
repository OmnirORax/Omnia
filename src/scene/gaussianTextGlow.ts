import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {TEXT_GLOW_SPREAD,textGlowLayers} from '../properties/textGlow.ts';
import {mipmapGlowVertex} from './mipmapTextGlow.ts';

const radiusLimit=Math.ceil(1.5*textGlowLayers(1,TEXT_GLOW_SPREAD.max).at(-1)!.blur);

type MotifEmission={ink:THREE.Texture;coverage:THREE.Texture};

/** Separable Gaussian for either the three coverage layers or the premultiplied color field. */
export function createGaussianTextGlow(renderer:THREE.WebGLRenderer){
 const scratch=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
 const weights=Array.from({length:radiusLimit+1},()=>new THREE.Vector4());
 const uniforms={source:{value:scratch.texture},stepUV:{value:new THREE.Vector2()},
  weights:{value:weights},radius:{value:0},horizontal:{value:true},sourceLod:{value:0},
  colorField:{value:false},repeatField:{value:false},layered:{value:false},linearEmission:{value:false},
  motifInk:{value:null as THREE.Texture|null},motifCoverage:{value:null as THREE.Texture|null}};
 const material=new THREE.RawShaderMaterial({
  uniforms,glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,depthTest:false,depthWrite:false,blending:THREE.NoBlending,
  fragmentShader:`
   precision highp float;
   precision highp sampler2D;
   uniform sampler2D source,motifInk,motifCoverage;
   uniform vec2 stepUV;
   uniform vec4 weights[${radiusLimit+1}];
   uniform int radius;
   uniform bool horizontal,colorField,repeatField,layered,linearEmission;
   uniform float sourceLod;
   in vec2 vUv;
   out vec4 outColor;
   vec4 readSource(vec2 uv){
    if(repeatField)uv=fract(uv);
    if(colorField&&horizontal){
     vec4 ink=layered&&textureLod(motifCoverage,uv,0.0).a>0.0
      ?textureLod(motifInk,uv,0.0):textureLod(source,uv,0.0);
     if(linearEmission)return vec4(ink.rgb*ink.a,ink.a);
     // Remove the achromatic component, then normalize chroma before averaging.
     // Exact neutrals have no hue: retain neutral white emission.
     float peak=max(ink.r,max(ink.g,ink.b));
     float floorValue=min(ink.r,min(ink.g,ink.b));
     float chroma=peak-floorValue;
     vec3 emission=chroma>0.0?(ink.rgb-vec3(floorValue))/chroma:vec3(1.0);
     return vec4(emission*ink.a,ink.a);
    }
    vec4 sampleValue=textureLod(source,uv,sourceLod);
    return !colorField&&horizontal?vec4(sampleValue.rrr,1.0):sampleValue;
   }
   void main(){
    vec4 value=readSource(vUv)*weights[0];
    for(int i=1;i<=${radiusLimit};i++){
     if(i>radius)break;
     vec2 offset=float(i)*stepUV;
     value+=(readSource(vUv-offset)+readSource(vUv+offset))*weights[i];
    }
    outColor=colorField?value:vec4(value.rgb,1.0);
   }`,
 });
 const quad=new FullScreenQuad(material);
 function kernel(sigma:readonly number[]){
  const radii=sigma.map(n=>Math.min(radiusLimit,Math.ceil(3*n)));
  const radius=Math.max(...radii);
  const normalization=new THREE.Vector4(0,0,0,0);
  for(let offset=0;offset<=radius;offset++){
   for(const [channel,deviation] of sigma.entries()){
    weights[offset].setComponent(channel,offset===0?1:offset<=radii[channel]?Math.exp(-.5*(offset/deviation)**2):0);
   }
   normalization.addScaledVector(weights[offset],offset===0?1:2);
  }
  for(let offset=0;offset<=radius;offset++)weights[offset].divide(normalization);
  uniforms.radius.value=radius;
 }
 function blur(source:THREE.Texture,target:THREE.WebGLRenderTarget,width:number,height:number,lod:number,verticalKernel?:readonly number[]){
  scratch.setSize(width,height);target.setSize(width,height);
  const previous=renderer.getRenderTarget();
  try{
   uniforms.source.value=source;uniforms.stepUV.value.set(1/width,0);uniforms.horizontal.value=true;uniforms.sourceLod.value=lod;
   renderer.setRenderTarget(scratch);quad.render(renderer);
   if(verticalKernel)kernel(verticalKernel);
   uniforms.source.value=scratch.texture;uniforms.stepUV.value.set(0,1/height);uniforms.horizontal.value=false;uniforms.sourceLod.value=0;
   renderer.setRenderTarget(target);quad.render(renderer);
  }finally{renderer.setRenderTarget(previous);}
 }
 return {
  /** Blur the native glyph coverage stored in the document mask's red channel. */
  bake(mask:THREE.CanvasTexture,target:THREE.WebGLRenderTarget,spread:number,pixelRatio:number,scale=1){
   const width=Math.ceil(mask.image.width*scale),height=Math.ceil(mask.image.height*scale);
   const sigma=textGlowLayers(1,spread).map(layer=>layer.blur*.5*pixelRatio*scale);
   kernel([...sigma,0]);
   uniforms.colorField.value=uniforms.repeatField.value=uniforms.layered.value=false;
   blur(mask,target,width,height,Math.log2(1/scale));
  },
  bakeColor(source:THREE.WebGLRenderTarget,target:THREE.WebGLRenderTarget,spread:number,frameWidth:number,frameHeight:number,
   repeat:boolean,motif?:MotifEmission,linearEmission=false){
   const {width,height}=source;
   const layers=textGlowLayers(1,spread);
   // One color blur serves all three coverage layers. Use the profile's weighted variance.
   const deviation=Math.sqrt(layers.reduce((sum,layer)=>sum+layer.opacity*(layer.blur/2)**2,0)/
    layers.reduce((sum,layer)=>sum+layer.opacity,0));
   const horizontal=deviation*width/frameWidth,vertical=deviation*height/frameHeight;
   kernel([horizontal,horizontal,horizontal,horizontal]);
   uniforms.colorField.value=true;uniforms.repeatField.value=repeat;uniforms.layered.value=!!motif;
   uniforms.linearEmission.value=linearEmission;
   uniforms.motifInk.value=motif?.ink??null;uniforms.motifCoverage.value=motif?.coverage??null;
   blur(source.textures[2],target,width,height,0,[vertical,vertical,vertical,vertical]);
   uniforms.motifInk.value=uniforms.motifCoverage.value=null;
  },
  dispose(){scratch.dispose();material.dispose();quad.dispose();},
 };
}

import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {mipmapGlowVertex} from '../scene/mipmapTextGlow.ts';
import {AC_NEAR_TEXT_RADIUS} from '../properties/uiEmission.ts';
import {MAX_DOCUMENT_BOLD_STROKE_OPACITY,MAX_EMBOLDEN_STROKE_OPACITY} from '../properties/embolden.ts';

// Bounded separable Euclidean distance to the glyph. The horizontal pass
// stores distance in RG8 (16-bit), the vertical pass finishes the circular
// neighborhood with one antialiased pixel of falloff. Only rebaked when
// glyph coverage, radius or physical pixel ratio changes.
const maxPixels=Math.ceil(AC_NEAR_TEXT_RADIUS.max*2)+1;
const fragment=`
precision highp float;
uniform sampler2D glyphs,filled,interior,horizontal;
uniform bool hasFilled,hollow,bold,vertical;
uniform float radius;
in vec2 vUv;
out vec4 outColor;
const int LIMIT=${maxPixels};
float glyphAt(ivec2 p){
 ivec2 size=textureSize(glyphs,0);
 if(any(lessThan(p,ivec2(0)))||any(greaterThanEqual(p,size)))return 0.0;
 vec4 m=texelFetch(glyphs,p,0);
 float extra=(1.0-m.r)*min(m.b,${MAX_EMBOLDEN_STROKE_OPACITY});
 if(hollow)return clamp(m.r-texelFetch(interior,p,0).r+extra*(bold?.5:1.0),0.0,1.0);
 if(hasFilled)return texelFetch(filled,p,0).a;
 return clamp(m.r+(bold?extra*${MAX_DOCUMENT_BOLD_STROKE_OPACITY/MAX_EMBOLDEN_STROKE_OPACITY}:0.0),0.0,1.0);
}
vec2 packDistance(float d){
 float n=floor(clamp(d/(float(LIMIT)+2.0),0.0,1.0)*65535.0+.5);
 return vec2(floor(n/256.0),mod(n,256.0))/255.0;
}
float unpackDistance(vec2 c){return dot(round(c*255.0),vec2(256.0,1.0))*(float(LIMIT)+2.0)/65535.0;}
void main(){
 ivec2 size=textureSize(glyphs,0),p=clamp(ivec2(vUv*vec2(size)),ivec2(0),size-1);
 int n=min(LIMIT,int(ceil(radius+1.0)));
 float nearest=float(LIMIT)+2.0;
 if(!vertical){
  for(int i=-LIMIT;i<=LIMIT;i++){
   if(abs(i)>n)continue;
   float a=glyphAt(p+ivec2(i,0));
   if(a>0.0)nearest=min(nearest,float(abs(i))+1.0-a);
  }
  outColor=vec4(packDistance(nearest),0.0,1.0);
 }else{
  for(int i=-LIMIT;i<=LIMIT;i++){
   if(abs(i)>n||p.y+i<0||p.y+i>=size.y)continue;
   float dx=unpackDistance(texelFetch(horizontal,p+ivec2(0,i),0).rg);
   nearest=min(nearest,length(vec2(dx,float(i))));
  }
  outColor=vec4(clamp(radius+1.0-nearest,0.0,1.0));
 }
}
`;
export function createNearTextMask(renderer:THREE.WebGLRenderer){
 const targets=[0,1].map(()=>new THREE.WebGLRenderTarget(1,1,{format:THREE.RGBAFormat,depthBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter}));
 targets[1].texture.minFilter=THREE.LinearFilter;targets[1].texture.magFilter=THREE.LinearFilter;
 const uniforms={glyphs:{value:null as THREE.Texture|null},filled:{value:null as THREE.Texture|null},interior:{value:null as THREE.Texture|null},horizontal:{value:null as THREE.Texture|null},hasFilled:{value:false},hollow:{value:false},bold:{value:false},vertical:{value:false},radius:{value:0}};
 const material=new THREE.RawShaderMaterial({glslVersion:THREE.GLSL3,vertexShader:mipmapGlowVertex,fragmentShader:fragment,uniforms,depthTest:false,depthWrite:false,blending:THREE.NoBlending,toneMapped:false});
 const quad=new FullScreenQuad(material);
 return {texture:targets[1].texture,bake(mask:THREE.CanvasTexture,filled:THREE.Texture|null,interior:THREE.Texture|null,bold:boolean,radius:number){
  const previous=renderer.getRenderTarget(),{width,height}=mask.image;
  try{
   uniforms.glyphs.value=mask;uniforms.filled.value=filled;uniforms.interior.value=interior;
   uniforms.hasFilled.value=!!filled;uniforms.hollow.value=!!interior;uniforms.bold.value=bold;uniforms.radius.value=radius;
   for(let i=0;i<2;i++){
    targets[i].setSize(width,height);uniforms.vertical.value=i===1;
    uniforms.horizontal.value=i===1?targets[0].texture:null;
    renderer.setRenderTarget(targets[i]);quad.render(renderer);
   }
  }finally{renderer.setRenderTarget(previous);}
 },dispose(){for(const target of targets)target.dispose();material.dispose();quad.dispose();}};
}

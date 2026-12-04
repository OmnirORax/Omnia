import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {wallpaperSampleGLSL,type WallpaperSampleUniforms} from './wallpaperSample.ts';
import {uiEmissionMathGLSL,type UiEmissionSettings} from '../properties/uiEmission.ts';

/** Independent raw-image V3 field. Resolve emission before convolution, once per source texel. */
export function createUiEmissionField(renderer:THREE.WebGLRenderer,source:WallpaperSampleUniforms){
 const tuning={value:new THREE.Vector4(1,0,0,1)},emissionTuning={value:new THREE.Vector2()};
 const material=new THREE.ShaderMaterial({
  uniforms:{...source,time:{value:0},bounce:{value:1},light:{value:0},waves:{value:0},feedbackStrength:{value:0},tuning,emissionTuning},
  glslVersion:THREE.GLSL3,depthTest:false,depthWrite:false,toneMapped:false,
  vertexShader:'out vec2 screenUV;void main(){screenUV=uv;gl_Position=vec4(position.xy,1.0,1.0);}',
  fragmentShader:`${wallpaperSampleGLSL}${uiEmissionMathGLSL}
   uniform vec4 tuning;
   uniform vec2 emissionTuning;
   in vec2 screenUV;
   layout(location=0) out vec4 fillField;
   layout(location=1) out vec4 backdropField;
   layout(location=2) out vec4 emissionField;
   void main(){
    vec3 original=sampleWallpaper(screenUV);
    vec3 rgb=displayColour(original);
    float hi=uiPeak(rgb),lo=min(rgb.r,min(rgb.g,rgb.b));
    if(tuning.w<=1.0)rgb=mix(vec3(hi),rgb,tuning.w);
    else if(hi>lo)rgb=mix(rgb,(rgb-vec3(lo))*(hi/(hi-lo)),tuning.w-1.0);
    rgb=mix(rgb,vec3(1.0),tuning.z);
    vec3 ink=linearColour(rgb);
    vec3 fill=uiSetPeak(ink,clamp(uiPeak(ink)*tuning.x+tuning.y,0.0,1.0));
    fillField=vec4(displayColour(fill),1.0);
    backdropField=vec4(displayColour(original),0.0);
    emissionField=vec4(uiEmissionSource(fill,emissionTuning),1.0);
   }`,
 });
 const quad=new FullScreenQuad(material);
 return {render(target:THREE.WebGLRenderTarget,p:UiEmissionSettings){
  tuning.value.set(p.fillGain,p.fillOffset,p.paleAmount,p.saturation);
  emissionTuning.value.set(p.emissionFloor,p.brightnessInheritance);
  const old=renderer.getRenderTarget();
  try{renderer.setRenderTarget(target);quad.render(renderer);}
  finally{renderer.setRenderTarget(old);}
 },dispose(){quad.dispose();material.dispose();}};
}

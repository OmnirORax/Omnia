import {uiEmissionV4MathGLSL,V4_RADIANCE_SCALE} from '../properties/uiEmissionV4.ts';
import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {wallpaperSampleGLSL,type WallpaperSampleUniforms} from './wallpaperSample.ts';
import {uiEmissionMathGLSL,v3BWThreshold,type ActiveUiEmission} from '../properties/uiEmission.ts';

/** Independent raw-image V3 field. Resolve emission before convolution, once per source texel. */
export function createUiEmissionField(renderer:THREE.WebGLRenderer,source:WallpaperSampleUniforms){
 const tuning={value:new THREE.Vector4(1,0,0,1)},emissionTuning={value:new THREE.Vector2()},v4Tuning={value:new THREE.Vector2()},visibleColorOnly={value:0};
 const material=new THREE.ShaderMaterial({
  uniforms:{...source,time:{value:0},bounce:{value:1},light:{value:0},waves:{value:0},feedbackStrength:{value:0},tuning,emissionTuning,v4Tuning,visibleColorOnly},
  glslVersion:THREE.GLSL3,depthTest:false,depthWrite:false,toneMapped:false,
  vertexShader:'out vec2 screenUV;void main(){screenUV=uv;gl_Position=vec4(position.xy,1.0,1.0);}',
  fragmentShader:`${wallpaperSampleGLSL}${uiEmissionMathGLSL}${uiEmissionV4MathGLSL}
   uniform vec4 tuning;
   uniform vec2 emissionTuning,v4Tuning;
   uniform float visibleColorOnly;
   in vec2 screenUV;
   layout(location=0) out vec4 fillField;
   layout(location=1) out vec4 backdropField;
   layout(location=2) out vec4 emissionField;
   void main(){
    vec3 original=sampleWallpaper(screenUV);
    vec3 rgb=uiVisibleColorSource(displayColour(original),visibleColorOnly);
    float hi=uiPeak(rgb),lo=min(rgb.r,min(rgb.g,rgb.b));
    if(tuning.w<=1.0)rgb=mix(vec3(hi),rgb,tuning.w);
    else if(hi>lo)rgb=mix(rgb,(rgb-vec3(lo))*(hi/(hi-lo)),tuning.w-1.0);
    // Pale is applied to displayed glyph fill, never to emission ink.
    vec3 ink=linearColour(rgb);
    if(v4Tuning.x>0.0){
     vec3 radiance=v4Source(ink,v4Tuning.y);
     fillField=vec4(displayColour(v4Output(radiance,v4Tuning.x>1.0)),1.0);
     backdropField=vec4(displayColour(original),0.0);
     emissionField=vec4(radiance/${V4_RADIANCE_SCALE}.0,1.0);
     return;
    }
    vec3 fill=uiSetPeak(ink,clamp(uiPeak(ink)*tuning.x+tuning.y,0.0,1.0));
    fillField=vec4(displayColour(fill),1.0);
    backdropField=vec4(displayColour(original),0.0);
    emissionField=vec4(uiEmissionSource(fill,emissionTuning),1.0);
   }`,
 });
 const quad=new FullScreenQuad(material);
 return {render(target:THREE.WebGLRenderTarget,p:ActiveUiEmission){
  visibleColorOnly.value=p.v4?0:v3BWThreshold(p);
  tuning.value.set(p.fillGain,p.fillOffset,p.paleAmount,p.saturation);
  emissionTuning.value.set(p.emissionFloor,p.brightnessInheritance);
  v4Tuning.value.set(p.v4?(p.v4.outputMode==='compress'?2:1):0,p.v4?.intensity??0);
  const old=renderer.getRenderTarget();
  try{renderer.setRenderTarget(target);quad.render(renderer);}
  finally{renderer.setRenderTarget(old);}
 },dispose(){quad.dispose();material.dispose();}};
}

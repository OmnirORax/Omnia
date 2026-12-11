import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {wallpaperSampleGLSL,type WallpaperSampleUniforms} from './wallpaperSample.ts';
import {uiEmissionMathGLSL,acBWThreshold,acBlackOnly,type UiEmissionSettings} from '../properties/uiEmission.ts';
import {createMotifSourceField,motifSourceGLSL,type MotifSourceFrame} from './motifSourceField.ts';
import type {ScreenTextBounds} from '../text/visibleTextCenter.ts';

export const colorFieldTextures=(width:number,height:number)=>new THREE.WebGLRenderTarget(width,height,{
 count:3,depthBuffer:false,magFilter:THREE.LinearFilter,minFilter:THREE.LinearFilter,
});

/** One canonical field pass. Raw and mapped ink share the existing attachments. */
export function createUiEmissionField(renderer:THREE.WebGLRenderer,source:WallpaperSampleUniforms){
 const tuning={value:new THREE.Vector4(1,0,0,1)},visibleColorOnly={value:0},blackOnly={value:false};
 let motif:ReturnType<typeof createMotifSourceField>|undefined;
 let usesMotifs=false;
 const material=new THREE.ShaderMaterial({
  uniforms:{...source,time:{value:0},bounce:{value:1},light:{value:0},waves:{value:0},feedbackStrength:{value:0},tuning,visibleColorOnly,blackOnly},
  glslVersion:THREE.GLSL3,depthTest:false,depthWrite:false,toneMapped:false,
  vertexShader:'out vec2 screenUV;void main(){screenUV=uv;gl_Position=vec4(position.xy,1.0,1.0);}',
  fragmentShader:`${wallpaperSampleGLSL}${uiEmissionMathGLSL}
   #ifdef MOTIF_SOURCE
   ${motifSourceGLSL}
   #endif
   uniform vec4 tuning;
   uniform float visibleColorOnly;
   uniform bool blackOnly;
   in vec2 screenUV;
   layout(location=0) out vec4 fillField;
   layout(location=1) out vec4 backdropField;
   layout(location=2) out vec4 mappedField;
   vec3 resolveACInk(vec3 source){
    vec3 rgb=uiVisibleColorSource(source,visibleColorOnly,blackOnly);
    float hi=uiPeak(rgb),lo=min(rgb.r,min(rgb.g,rgb.b));
    if(tuning.w<=1.0)rgb=mix(vec3(hi),rgb,tuning.w);
    else if(hi>lo)rgb=mix(rgb,(rgb-vec3(lo))*(hi/(hi-lo)),tuning.w-1.0);
    vec3 ink=linearColour(rgb);
    return displayColour(uiSetPeak(ink,clamp(uiPeak(ink)*tuning.x+tuning.y,0.0,1.0)));
   }
   void main(){
    vec3 original=displayColour(sampleWallpaper(screenUV));
    backdropField=vec4(original,0.0);
    #ifdef MOTIF_SOURCE
    MotifSource ink=selectMotifSource(screenUV,original);
    if(motifDebug){
     fillField=vec4(ink.raw,ink.coverage);
     mappedField=motifMapped?vec4(ink.mapped,ink.coverage):fillField;
    }else{
     fillField=vec4(resolveACInk(ink.raw),1.0);
     mappedField=motifMapped?vec4(resolveACInk(ink.mapped),1.0):fillField;
    }
    #else
    fillField=vec4(resolveACInk(original),1.0);
    mappedField=fillField;
    #endif
   }`,
 });
 const quad=new FullScreenQuad(material);
 return {render(target:THREE.WebGLRenderTarget,p:UiEmissionSettings,frame:MotifSourceFrame,sourceImage:string|undefined,aspect:number,bounds:ScreenTextBounds,textCarrier:Uint8Array|undefined,geometryChanged:boolean){
  const mapped=frame.mapped||frame.pattern||frame.debug;
  if(mapped!==usesMotifs){
   usesMotifs=mapped;
   material.defines=mapped?{MOTIF_SOURCE:1}:{};
   material.needsUpdate=true;
  }
  if(mapped){
   if(!motif){motif=createMotifSourceField();Object.assign(material.uniforms,motif.uniforms);}
   motif.configure(frame,sourceImage,aspect,bounds,textCarrier,geometryChanged);
  }
  visibleColorOnly.value=acBWThreshold(p);blackOnly.value=acBlackOnly(p);
  tuning.value.set(p.fillGain,p.fillOffset,p.paleAmount,p.saturation);
  const old=renderer.getRenderTarget();
  try{renderer.setRenderTarget(target);quad.render(renderer);}
  finally{renderer.setRenderTarget(old);}
 },dispose(){motif?.dispose();quad.dispose();material.dispose();}};
}

import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {decodeImagePixelFillGLSL,imagePixelContrastGLSL} from '../properties/imagePixelContrast.ts';
import {imagePixelContourGLSL,pixelContourUnpackGLSL} from '../properties/imagePixelContour.ts';
import {TEXT_EMISSION_THRESHOLD} from '../properties/textGlow.ts';
import {wallpaperSampleGLSL,type WallpaperSampleUniforms} from './wallpaperSample.ts';

// A marked region reveals the original background inside the glyph boundary.
export const imagePixelFieldContourGLSL=`
 bool imagePixelFieldHasContour(vec4 region){return region.a>0.0;}
 float imagePixelFieldFill(vec4 region,float coverage){return imagePixelFieldHasContour(region)?0.0:coverage;}
 float imagePixelFieldHalo(vec4 region,float coverage){return imagePixelFieldHasContour(region)?1.0-coverage:1.0;}
`;

export const colorFieldTextures=(width:number,height:number)=>new THREE.WebGLRenderTarget(width,height,{
 count:3,depthBuffer:false,magFilter:THREE.NearestFilter,minFilter:THREE.NearestFilter,
});

/** Resolve the packed palette, background contrast and separate glow ink once per image field. */
export function createImagePixelColorField(uniforms:WallpaperSampleUniforms){
 const settings={
  ink:{value:null as THREE.Texture|null},strength:{value:1},contrast:{value:1},v2:{value:false},
  whiteContrast:{value:true},thresholds:{value:new THREE.Vector3()},outlineTuning:{value:new THREE.Vector2()},
  bounds:{value:new THREE.Vector4()},footprint:{value:new THREE.Vector2()},
 };
 const material=new THREE.ShaderMaterial({
  uniforms:{...uniforms,...settings,time:{value:0},bounce:{value:1},light:{value:0},waves:{value:0},feedbackStrength:{value:0}},
  glslVersion:THREE.GLSL3,depthTest:false,depthWrite:false,toneMapped:false,
  vertexShader:'out vec2 screenUV;void main(){screenUV=uv;gl_Position=vec4(position.xy,1.0,1.0);}',
  fragmentShader:`
   ${wallpaperSampleGLSL}${imagePixelContrastGLSL}${imagePixelContourGLSL}
   ${decodeImagePixelFillGLSL}${pixelContourUnpackGLSL}
   uniform sampler2D ink;
   uniform float strength,contrast;
   uniform bool v2,whiteContrast;
   uniform vec3 thresholds;
   uniform vec2 outlineTuning,footprint;
   uniform vec4 bounds;
   in vec2 screenUV;
   layout(location=0) out vec4 fillField;
   layout(location=1) out vec4 contourField;
   layout(location=2) out vec4 glowField;
   void main(){
    vec4 packedInk=texelFetch(ink,ivec2(gl_FragCoord.xy),0);
    if(packedInk.a<=0.0){fillField=contourField=glowField=vec4(0.0);return;}
    bool endpoint=v2&&imagePixelContourMask(packedInk.r)>.5;
    vec3 encoded=v2?unpackImagePixelContour(packedInk.rgb,strength):packedInk.rgb;
    vec3 adjacent=endpoint?unpackImagePixelOutline(packedInk.rgb):encoded;
    vec3 fill=imagePixelFill(encoded,strength);
    vec3 outline=imagePixelFill(adjacent,strength);
    vec3 glow=imagePixelGlow(adjacent,strength);
    bool outlined=endpoint;
    if(contrast>0.0){
     vec2 uv=mix(bounds.xy,bounds.zw,screenUV);
     vec3 background=footprint.x>0.0?sampleStaticWallpaperDisplay(uv,footprint):displayColour(sampleWallpaper(uv));
     float light=contourLight(background);
     float ratio=imagePixelContrastRatio(contourLight(fill),light);
     bool white=whiteContrast&&imageWhiteWeight(background)>.5&&imageWhiteWeight(glow)>.5;
     if(!endpoint&&(ratio<thresholds.x||white))
      fill=readableContourColour(fill,light,thresholds.x,contrast);
     if(endpoint)
      outline=readableContourColour(outline,light,outlineTuning.x,outlineTuning.y);
     // Keep the corrected fill when it already meets the contrast target.
     else if(v2&&imagePixelContrastRatio(contourLight(fill),light)<thresholds.x-.01&&
             needsColoredImagePixelContour(glow,background,strength,thresholds)){
      outlined=true;
      outline=readableContourColour(fill,light,outlineTuning.x,outlineTuning.y);
     }
    }
    fillField=vec4(fill,packedInk.a);
    contourField=vec4(outline,endpoint?.5:float(outlined));
    glowField=vec4(glow,step(${TEXT_EMISSION_THRESHOLD},max(glow.r,max(glow.g,glow.b))));
   }`,
 });
 const quad=new FullScreenQuad(material);
 return {settings,render(renderer:THREE.WebGLRenderer,target:THREE.WebGLRenderTarget){
  const previous=renderer.getRenderTarget();
  try{renderer.setRenderTarget(target);quad.render(renderer);}
  finally{renderer.setRenderTarget(previous);}
 },dispose(){quad.dispose();material.dispose();}};
}

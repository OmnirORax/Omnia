import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {decodeImagePixelFillGLSL,imagePixelContrastGLSL,SELECTIVE_CONTRAST,selectiveImagePixelContrastGLSL} from '../properties/imagePixelContrast.ts';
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
export function createImagePixelColorField(uniforms:WallpaperSampleUniforms,emissiveGlyphs=false){
 // The glyph blur needs true source coverage even for pure black. Other consumers retain their original raw field semantics.
 const glowCoverage=emissiveGlyphs?'packedInk.a':`step(${TEXT_EMISSION_THRESHOLD},max(glow.r,max(glow.g,glow.b)))`;
 const settings={
  ink:{value:null as THREE.Texture|null},strength:{value:1},
  rawInk:{value:false},whiteContrast:{value:true},contrast:{value:true},contour:{value:true},thresholds:{value:new THREE.Vector3()},outlineTuning:{value:new THREE.Vector2()},
  bounds:{value:new THREE.Vector4()},selectiveRatio:{value:0},selectiveStrength:{value:1},viewportSize:{value:new THREE.Vector2(1,1)},
 };
 const material=new THREE.ShaderMaterial({
  uniforms:{...uniforms,...settings,time:{value:0},bounce:{value:1},light:{value:0},waves:{value:0},feedbackStrength:{value:0}},
  glslVersion:THREE.GLSL3,depthTest:false,depthWrite:false,toneMapped:false,
  vertexShader:'out vec2 screenUV;void main(){screenUV=uv;gl_Position=vec4(position.xy,1.0,1.0);}',
  fragmentShader:`
   ${wallpaperSampleGLSL}${imagePixelContrastGLSL}${imagePixelContourGLSL}
   ${decodeImagePixelFillGLSL}${pixelContourUnpackGLSL}${selectiveImagePixelContrastGLSL}
   uniform sampler2D ink;
   uniform float strength,selectiveRatio,selectiveStrength;
   uniform vec2 viewportSize;
   uniform bool rawInk,whiteContrast,contrast,contour;
   uniform vec3 thresholds;
   uniform vec2 outlineTuning;
   uniform vec4 bounds;
   in vec2 screenUV;
   layout(location=0) out vec4 fillField;
   layout(location=1) out vec4 contourField;
   layout(location=2) out vec4 glowField;
   void main(){
    vec4 packedInk=texelFetch(ink,ivec2(gl_FragCoord.xy),0);
    if(packedInk.a<=0.0){fillField=contourField=glowField=vec4(0.0);return;}
    bool endpoint=!rawInk&&imagePixelContourMask(packedInk.r)>.5;
    vec3 fill,glow;
    if(rawInk){
     // No endpoint tags or palette encoding: preserve all three RGB channels.
     glow=packedInk.rgb;
     fill=mix(vec3(1.0),glow,strength);
    }else{
     vec3 encoded=unpackImagePixelContour(packedInk.rgb,strength);
     fill=imagePixelFill(encoded,strength);
     // Both borrowed endpoint ink and decoded glow retain the color before Pale.
     glow=endpoint?unpackImagePixelOutline(packedInk.rgb):imagePixelGlow(encoded,strength);
    }
    if(selectiveRatio>0.0){
     vec2 uv=mix(bounds.xy,bounds.zw,screenUV);
     // Existing image mip sampling approximates the prototype's local Gaussian
     // luminance estimate without another full-screen blur or render target.
     float localLight=contourLight(sampleStaticWallpaperDisplay(uv,vec2(${SELECTIVE_CONTRAST.referenceFootprint})/viewportSize));
     vec3 lifted,halo;
     float shadowNeed;
     selectiveImagePixelColours(glow,localLight,selectiveRatio,selectiveStrength,lifted,halo,shadowNeed);
     fillField=vec4(lifted,packedInk.a);
     // Reuse the otherwise idle contour RGB for the inner readability shadow.
     // In selective mode alpha represents shadow need, never a hollow contour.
     contourField=vec4(halo,shadowNeed);
     // Preserve the actual inherited luminous ink for the existing color blur.
     glowField=vec4(glow,${glowCoverage});
     return;
    }
    vec3 outline=glow;
    bool outlined=endpoint;
    {
     vec2 uv=mix(bounds.xy,bounds.zw,screenUV);
     vec3 background=displayColour(sampleWallpaper(uv));
     float light=contourLight(background);
     float ratio=imagePixelContrastRatio(contourLight(fill),light);
     bool white=whiteContrast&&imageWhiteWeight(background)>.5&&imageWhiteWeight(glow)>.5;
     if(contrast&&!endpoint&&(ratio<thresholds.x||white))
      fill=readableContourColour(fill,light,thresholds.x,1.0);
     if(contrast&&endpoint)
      outline=readableContourColour(outline,light,outlineTuning.x,outlineTuning.y);
     // Keep the corrected fill when it already meets the contrast target.
     else if(contour&&!endpoint&&imagePixelContrastRatio(contourLight(fill),light)<thresholds.x-.01&&
             needsColoredImagePixelContour(glow,background,strength,thresholds)){
      outlined=true;
      if(contrast)outline=readableContourColour(outline,light,outlineTuning.x,outlineTuning.y);
     }
    }
    fillField=vec4(fill,packedInk.a);
    contourField=vec4(outline,contour?(endpoint?.5:float(outlined)):0.0);
    glowField=vec4(glow,${glowCoverage});
   }`,
 });
 const quad=new FullScreenQuad(material);
 return {settings,render(renderer:THREE.WebGLRenderer,target:THREE.WebGLRenderTarget){
  const previous=renderer.getRenderTarget();
  try{renderer.setRenderTarget(target);quad.render(renderer);}
  finally{renderer.setRenderTarget(previous);}
 },dispose(){quad.dispose();material.dispose();}};
}

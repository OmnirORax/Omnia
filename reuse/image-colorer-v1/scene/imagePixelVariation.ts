import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {decodeImagePixelFillGLSL,imagePixelContrastGLSL} from '../properties/imagePixelContrast.ts';
import {imagePixelContourGLSL,pixelContourPackGLSL,pixelContourUnpackGLSL} from '../properties/imagePixelContour.ts';
import {SCENE_COLOR_SPACE_GLSL} from './pulse.ts';

export function createImagePixelVariation(){
 const source=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
 let neighborhood:THREE.WebGLRenderTarget|undefined;
 let neighborhoodReady=false;
 const uniforms={
  textColors:{value:source.texture},meanColors:{value:source.texture},
  densitySuppression:{value:0},densityLevels:{value:new THREE.Vector2()},flatInk:{value:new THREE.Vector3()},
  inkStrength:{value:1},contour:{value:false},classifyOnly:{value:false},
 };
 const vertexShader='void main(){gl_Position=vec4(position.xy,1.0,1.0);}';
 const decode=new THREE.ShaderMaterial({
  uniforms,depthTest:false,depthWrite:false,toneMapped:false,vertexShader,
  fragmentShader:`${decodeImagePixelFillGLSL}${pixelContourUnpackGLSL}
   uniform sampler2D textColors;
   uniform float inkStrength;
   uniform bool contour;
   void main(){
    vec4 ink=texelFetch(textColors,ivec2(gl_FragCoord.xy),0);
    vec3 encoded=ink.rgb;
    if(contour)encoded=imagePixelContourMask(ink.r)>.5?unpackImagePixelOutline(encoded):unpackImagePixelContour(encoded,inkStrength);
    vec3 fill=imagePixelFill(encoded,inkStrength);
    // Mipmap averages divide by occupied area so transparent motif edges
    // neither darken the fill nor contribute another color.
    gl_FragColor=vec4(fill*ink.a,ink.a);
   }`,
 });
 const blend=new THREE.ShaderMaterial({
  uniforms,depthTest:false,depthWrite:false,toneMapped:false,vertexShader,
  fragmentShader:`${SCENE_COLOR_SPACE_GLSL}${imagePixelContrastGLSL}${imagePixelContourGLSL}${pixelContourPackGLSL}${pixelContourUnpackGLSL}
   uniform sampler2D textColors,meanColors;
   uniform float densitySuppression,inkStrength;
   uniform vec2 densityLevels;
   uniform vec3 flatInk;
   uniform bool contour,classifyOnly;
   void main(){
    ivec2 point=ivec2(gl_FragCoord.xy);
    vec4 original=texelFetch(textColors,point,0);
    if(densitySuppression<=0.0||original.a==0.0){gl_FragColor=original;return;}
    vec3 fill=mix(vec3(1.0),flatInk,inkStrength);
    if(densitySuppression<1.0){
     vec2 uv=gl_FragCoord.xy/vec2(textureSize(textColors,0));
     vec4 area=textureLod(meanColors,uv,densityLevels.x)+textureLod(meanColors,uv,densityLevels.y);
     vec4 local=texelFetch(meanColors,point,0);
     vec3 average=area.a>0.0?area.rgb/area.a:local.rgb/local.a;
     // Keep the large-scale image colors until suppression approaches its
     // flat endpoint. Radius changes select area averages, never point taps.
     float square=densitySuppression*densitySuppression;
     float flatWeight=square*square;
     fill=fill*flatWeight+average*(densitySuppression-flatWeight)+local.rgb/local.a*(1.0-densitySuppression);
    }
    vec3 ink=encodeVisibleImagePixelFill(fill,inkStrength);
    if(contour){
     // Keep the contour class separate from the filtered color. At the flat
     // endpoint the prepass supplies the class directly, without a seed search.
     bool colored=classifyOnly?imagePixelHasColoredContour(original):imagePixelColoredContourMask(original.r)>.5;
     bool marked=classifyOnly?colored||needsImagePixelContour(original.rgb):imagePixelContourMask(original.r)>.5;
     bool white=classifyOnly?original.r>.5:imagePixelHasWhiteContour(original.r);
     ink=packImagePixelContour(ink,ink,marked,white,colored);
    }
    gl_FragColor=vec4(ink,classifyOnly?1.0:original.a);
   }`,
 });
 const quad=new FullScreenQuad(blend);
 return {
  source,
  render(renderer:THREE.WebGLRenderer,target:THREE.WebGLRenderTarget,suppression:number,radius:readonly [number,number],
   flatInk:readonly [number,number,number],strength:number,contour:boolean,classifyOnly:boolean,reuseInput=false){
   uniforms.densitySuppression.value=suppression;uniforms.inkStrength.value=strength;
   uniforms.flatInk.value.set(...flatInk);
   uniforms.contour.value=contour;uniforms.classifyOnly.value=classifyOnly;
   if(!reuseInput)neighborhoodReady=false;
   if(suppression<1){
    if(!neighborhoodReady){
     neighborhood??=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false,generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter});
     neighborhood.setSize(target.width,target.height);
     uniforms.meanColors.value=neighborhood.texture;
     quad.material=decode;renderer.setRenderTarget(neighborhood);quad.render(renderer);
     neighborhoodReady=true;
    }
    const maxLevel=Math.floor(Math.log2(Math.max(target.width,target.height)));
    uniforms.densityLevels.value.set(Math.min(maxLevel,1+Math.log2(radius[0])),Math.min(maxLevel,1+Math.log2(radius[1])));
   }
   quad.material=blend;renderer.setRenderTarget(target);quad.render(renderer);
  },
  dispose(){source.dispose();neighborhood?.dispose();decode.dispose();blend.dispose();quad.dispose();},
 };
}

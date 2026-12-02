import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {decodeImagePixelFillGLSL,imagePixelContrastGLSL} from '../properties/imagePixelContrast.ts';
import {pixelContourPackGLSL,pixelContourUnpackGLSL} from '../properties/imagePixelContour.ts';
import {PIXEL_DENSITY_RADIUS_DEFAULT,PIXEL_DENSITY_SUPPRESSION_DEFAULT} from '../properties/textPalette.ts';
import {SCENE_COLOR_SPACE_GLSL} from './pulse.ts';

export const imagePixelVariationGLSL=`
 // A single edge or monotonic gradient contributes zero.
 float colorReversal(vec4 a,vec4 b,vec4 c,float threshold){
  vec3 excess=abs(a.rgb-b.rgb)+abs(b.rgb-c.rgb)-abs(a.rgb-c.rgb);
  return min(a.a,min(b.a,c.a))*step(threshold,max(excess.r,max(excess.g,excess.b)));
 }
 vec4 occupiedColor(vec4 color){return vec4(color.rgb*color.a,color.a);}
`;

export function createImagePixelVariation(){
 const source=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
 const uniforms={
  textColors:{value:source.texture},densitySuppression:{value:0},densityRadius:{value:new THREE.Vector2(...PIXEL_DENSITY_RADIUS_DEFAULT)},inkStrength:{value:1},
  contour:{value:false},contourStrength:{value:0},
 };
 const material=new THREE.ShaderMaterial({
  uniforms,depthTest:false,depthWrite:false,toneMapped:false,
  vertexShader:'void main(){gl_Position=vec4(position.xy,1.0,1.0);}',
  fragmentShader:`${SCENE_COLOR_SPACE_GLSL}${imagePixelContrastGLSL}${decodeImagePixelFillGLSL}${pixelContourPackGLSL}${pixelContourUnpackGLSL}${imagePixelVariationGLSL}
   uniform sampler2D textColors;
   uniform float densitySuppression,inkStrength,contourStrength;
   uniform ivec2 densityRadius;
   uniform bool contour;
   vec4 visibleColor(vec4 encoded){
    vec3 fill=encoded.rgb;
    if(contour)fill=unpackImagePixelContour(fill,inkStrength);
    fill=imagePixelFill(fill,inkStrength);
    if(contour&&imagePixelContourMask(encoded.r)>.5)
     fill=mix(fill,imagePixelFill(unpackImagePixelOutline(encoded.rgb),inkStrength),contourStrength);
    return vec4(fill,encoded.a);
   }
   vec4 neighbor(ivec2 point,ivec2 offset,ivec2 last){
    ivec2 at=point+offset;
    ivec2 inside=clamp(at,ivec2(0),last);
    vec4 color=visibleColor(texelFetch(textColors,inside,0));
    if(any(notEqual(at,inside)))color.a=0.0;
    return color;
   }
   void main(){
    ivec2 p=ivec2(gl_FragCoord.xy),last=textureSize(textColors,0)-1;
    vec4 original=texelFetch(textColors,p,0);
    gl_FragColor=original;
    if(original.a==0.0)return;
    int lo=densityRadius.x,hi=densityRadius.y;
    vec4 a=neighbor(p,ivec2(-lo,-lo),last),b=neighbor(p,ivec2(0,-lo),last),c=neighbor(p,ivec2(lo,-lo),last);
    vec4 d=neighbor(p,ivec2(-lo,0),last),e=visibleColor(original),f=neighbor(p,ivec2(lo,0),last);
    vec4 g=neighbor(p,ivec2(-lo,lo),last),h=neighbor(p,ivec2(0,lo),last),i=neighbor(p,ivec2(lo,lo),last);
    float wider=clamp((densitySuppression-${PIXEL_DENSITY_SUPPRESSION_DEFAULT})/(1.0-${PIXEL_DENSITY_SUPPRESSION_DEFAULT}),0.0,1.0);
    bool customRadius=lo!=${PIXEL_DENSITY_RADIUS_DEFAULT[0]}||hi!=${PIXEL_DENSITY_RADIUS_DEFAULT[1]};
    float reach=customRadius?1.0:wider;
    // At higher suppression, count smaller reversals.
    float threshold=mix(48.0/255.0,16.0/255.0,wider);
    float density=(colorReversal(a,b,c,threshold)+colorReversal(d,e,f,threshold)+colorReversal(g,h,i,threshold)
     +colorReversal(a,d,g,threshold)+colorReversal(b,e,h,threshold)+colorReversal(c,f,i,threshold)
     +colorReversal(a,e,i,threshold)+colorReversal(c,e,g,threshold))*.125;
    vec4 far=vec4(0.0);
    if(reach>0.0){
     vec4 left=neighbor(p,ivec2(-hi,0),last),right=neighbor(p,ivec2(hi,0),last);
     vec4 top=neighbor(p,ivec2(0,-hi),last),bottom=neighbor(p,ivec2(0,hi),last);
     // An authored outer radius measures its own two directions.
     float outerWeight=customRadius?.5:reach*.125;
     density=max(density,outerWeight*(colorReversal(left,e,right,threshold)+colorReversal(top,e,bottom,threshold)));
     far=occupiedColor(left)+occupiedColor(right)+occupiedColor(top)+occupiedColor(bottom);
    }
    if(density<=1.0-densitySuppression)return;
    // Give distant samples more weight as the two radii move farther apart.
    vec4 center=occupiedColor(e);
    vec4 axial=occupiedColor(b)+occupiedColor(d)+occupiedColor(f)+occupiedColor(h);
    vec4 diagonal=occupiedColor(a)+occupiedColor(c)+occupiedColor(g)+occupiedColor(i);
    float farWeight=max(.5,.25*float(hi)/float(lo));
    vec4 sum=mix(center+axial+diagonal,(2.0*(center+axial)+diagonal+farWeight*far)*(9.0/(14.0+4.0*farWeight)),reach);
    vec3 ink=encodeVisibleImagePixelFill(sum.rgb/sum.a,inkStrength);
    if(contour)ink=packImagePixelContour(ink,vec3(0.0),false,false,false);
    gl_FragColor=vec4(ink,original.a);
   }`,
 });
 const quad=new FullScreenQuad(material);
 return {
  source,
  render(renderer:THREE.WebGLRenderer,target:THREE.WebGLRenderTarget,suppression:number,radius:readonly [number,number],strength:number,contour:boolean,contourStrength:number){
   uniforms.densitySuppression.value=suppression;uniforms.inkStrength.value=strength;
   const limit=Math.max(target.width,target.height);
   uniforms.densityRadius.value.set(Math.min(limit,radius[0]),Math.min(limit,radius[1]));
   uniforms.contour.value=contour;uniforms.contourStrength.value=contourStrength;
   renderer.setRenderTarget(target);quad.render(renderer);
  },
  dispose(){source.dispose();material.dispose();quad.dispose();},
 };
}

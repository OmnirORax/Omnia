import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {decodeImagePixelFillGLSL,imagePixelContrastGLSL} from '../properties/imagePixelContrast.ts';
import {pixelContourPackGLSL,pixelContourUnpackGLSL} from '../properties/imagePixelContour.ts';
import {PIXEL_DENSITY_SUPPRESSION_DEFAULT} from '../properties/textPalette.ts';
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
  textColors:{value:source.texture},densitySuppression:{value:0},inkStrength:{value:1},
  contour:{value:false},contourStrength:{value:0},
 };
 const material=new THREE.ShaderMaterial({
  uniforms,depthTest:false,depthWrite:false,toneMapped:false,
  vertexShader:'void main(){gl_Position=vec4(position.xy,1.0,1.0);}',
  fragmentShader:`${SCENE_COLOR_SPACE_GLSL}${imagePixelContrastGLSL}${decodeImagePixelFillGLSL}${pixelContourPackGLSL}${pixelContourUnpackGLSL}${imagePixelVariationGLSL}
   uniform sampler2D textColors;
   uniform float densitySuppression,inkStrength,contourStrength;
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
    vec4 a=neighbor(p,ivec2(-1,-1),last),b=neighbor(p,ivec2(0,-1),last),c=neighbor(p,ivec2(1,-1),last);
    vec4 d=neighbor(p,ivec2(-1,0),last),e=visibleColor(original),f=neighbor(p,ivec2(1,0),last);
    vec4 g=neighbor(p,ivec2(-1,1),last),h=neighbor(p,ivec2(0,1),last),i=neighbor(p,ivec2(1,1),last);
    float wider=clamp((densitySuppression-${PIXEL_DENSITY_SUPPRESSION_DEFAULT})/(1.0-${PIXEL_DENSITY_SUPPRESSION_DEFAULT}),0.0,1.0);
    // At higher suppression, count smaller reversals and look two pixels out.
    float threshold=mix(48.0/255.0,16.0/255.0,wider);
    float density=(colorReversal(a,b,c,threshold)+colorReversal(d,e,f,threshold)+colorReversal(g,h,i,threshold)
     +colorReversal(a,d,g,threshold)+colorReversal(b,e,h,threshold)+colorReversal(c,f,i,threshold)
     +colorReversal(a,e,i,threshold)+colorReversal(c,e,g,threshold))*.125;
    vec4 far=vec4(0.0);
    if(wider>0.0){
     vec4 left=neighbor(p,ivec2(-2,0),last),right=neighbor(p,ivec2(2,0),last);
     vec4 top=neighbor(p,ivec2(0,-2),last),bottom=neighbor(p,ivec2(0,2),last);
     density=max(density,wider*.125*(colorReversal(left,e,right,threshold)+colorReversal(top,e,bottom,threshold)));
     far=occupiedColor(left)+occupiedColor(right)+occupiedColor(top)+occupiedColor(bottom);
    }
    if(density<=1.0-densitySuppression)return;
    // Covered samples retain their spatial weights. The wider kernel balances
    // odd and even positions to cancel one-pixel stripes and checkerboards.
    vec4 center=occupiedColor(e);
    vec4 axial=occupiedColor(b)+occupiedColor(d)+occupiedColor(f)+occupiedColor(h);
    vec4 diagonal=occupiedColor(a)+occupiedColor(c)+occupiedColor(g)+occupiedColor(i);
    vec4 sum=mix(center+axial+diagonal,(2.0*(center+axial)+diagonal+.5*far)*(9.0/16.0),wider);
    vec3 ink=encodeVisibleImagePixelFill(sum.rgb/sum.a,inkStrength);
    if(contour)ink=packImagePixelContour(ink,vec3(0.0),false,false,false);
    gl_FragColor=vec4(ink,original.a);
   }`,
 });
 const quad=new FullScreenQuad(material);
 return {
  source,
  render(renderer:THREE.WebGLRenderer,target:THREE.WebGLRenderTarget,suppression:number,strength:number,contour:boolean,contourStrength:number){
   uniforms.densitySuppression.value=suppression;uniforms.inkStrength.value=strength;
   uniforms.contour.value=contour;uniforms.contourStrength.value=contourStrength;
   renderer.setRenderTarget(target);quad.render(renderer);
  },
  dispose(){source.dispose();material.dispose();quad.dispose();},
 };
}

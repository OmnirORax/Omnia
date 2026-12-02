import * as THREE from 'three';
import {FullScreenQuad} from 'three/addons/postprocessing/Pass.js';
import {decodeImagePixelFillGLSL,imagePixelContrastGLSL} from '../properties/imagePixelContrast.ts';
import {pixelContourPackGLSL,pixelContourUnpackGLSL} from '../properties/imagePixelContour.ts';
import {SCENE_COLOR_SPACE_GLSL} from './pulse.ts';

export const imagePixelVariationGLSL=`
 // Count a significant reversal when a channel changes by at least 24/255
 // in both directions. A single edge or monotonic gradient contributes zero.
 float colorReversal(vec4 a,vec4 b,vec4 c){
  vec3 excess=abs(a.rgb-b.rgb)+abs(b.rgb-c.rgb)-abs(a.rgb-c.rgb);
  return min(a.a,min(b.a,c.a))*step(48.0/255.0,max(excess.r,max(excess.g,excess.b)));
 }
`;

export function createImagePixelVariation(){
 const source=new THREE.WebGLRenderTarget(1,1,{depthBuffer:false});
 const uniforms={
  textColors:{value:source.texture},densityTolerance:{value:1},inkStrength:{value:1},
  contour:{value:false},contourStrength:{value:0},
 };
 const material=new THREE.ShaderMaterial({
  uniforms,depthTest:false,depthWrite:false,toneMapped:false,
  vertexShader:'void main(){gl_Position=vec4(position.xy,1.0,1.0);}',
  fragmentShader:`${SCENE_COLOR_SPACE_GLSL}${imagePixelContrastGLSL}${decodeImagePixelFillGLSL}${pixelContourPackGLSL}${pixelContourUnpackGLSL}${imagePixelVariationGLSL}
   uniform sampler2D textColors;
   uniform float densityTolerance,inkStrength,contourStrength;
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
    float density=(colorReversal(a,b,c)+colorReversal(d,e,f)+colorReversal(g,h,i)
     +colorReversal(a,d,g)+colorReversal(b,e,h)+colorReversal(c,f,i)
     +colorReversal(a,e,i)+colorReversal(c,e,g))/8.0;
    if(density<=densityTolerance)return;
    // Each tap represents the same area. Transparent or out-of-frame taps
    // contribute neither a reversal nor color to the spatial average.
    vec3 sum=a.rgb*a.a+b.rgb*b.a+c.rgb*c.a+d.rgb*d.a+e.rgb*e.a+f.rgb*f.a+g.rgb*g.a+h.rgb*h.a+i.rgb*i.a;
    vec3 ink=encodeVisibleImagePixelFill(sum/(a.a+b.a+c.a+d.a+e.a+f.a+g.a+h.a+i.a),inkStrength);
    if(contour)ink=packImagePixelContour(ink,vec3(0.0),false,false,false);
    gl_FragColor=vec4(ink,original.a);
   }`,
 });
 const quad=new FullScreenQuad(material);
 return {
  source,
  render(renderer:THREE.WebGLRenderer,target:THREE.WebGLRenderTarget,tolerance:number,strength:number,contour:boolean,contourStrength:number){
   uniforms.densityTolerance.value=tolerance;uniforms.inkStrength.value=strength;
   uniforms.contour.value=contour;uniforms.contourStrength.value=contourStrength;
   renderer.setRenderTarget(target);quad.render(renderer);
  },
  dispose(){source.dispose();material.dispose();quad.dispose();},
 };
}

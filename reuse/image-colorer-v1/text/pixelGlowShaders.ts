import {decodeImagePixelFillGLSL} from '../properties/imagePixelContrast.ts';
import {pixelContourUnpackGLSL} from '../properties/imagePixelContour.ts';
import {TEXT_EMISSION_THRESHOLD} from '../properties/textGlow.ts';
const glowInkGLSL=`
precision highp float;
precision highp sampler2D;
uniform sampler2D backdrop, motif;
uniform vec4 surface, maskBounds, motifBounds;
uniform vec2 backdropSize,padding;
uniform vec3 fixedColor,flatColor;
uniform float strength,contrast,suppression;
uniform bool fixedGlow,contour,layered;
in vec2 vUv;
out vec4 outColor;
${decodeImagePixelFillGLSL}
${pixelContourUnpackGLSL}
vec2 textureUV(vec2 p){return vec2(p.x,1.0-p.y);}
vec2 panelPosition(){return textureUV(vUv)*(surface.zw+2.0*padding)-padding;}
vec2 glyphUV(vec2 panel){return textureUV((panel-maskBounds.xy)/maskBounds.zw);}
vec4 applyGlowInk(vec2 panel,float coverage){
 if(coverage<=0.0)return vec4(0.0);
 vec3 ink=fixedColor;
 if(!fixedGlow){
  vec2 screen=panel+surface.xy;
  vec3 encoded=texture(backdrop,textureUV(fract(screen/backdropSize))).rgb;
  vec2 motifUV=(screen-motifBounds.xy)/motifBounds.zw;
  if(layered&&all(greaterThanEqual(motifUV,vec2(0.0)))&&all(lessThan(motifUV,vec2(1.0)))){
   vec4 layer=texture(motif,textureUV(motifUV));
   encoded=mix(encoded,layer.rgb,layer.a);
  }
  vec3 raw=encoded;
  if(contour)raw=suppression==1.0?flatColor:unpackFilteredImagePixelContour(encoded,strength,suppression);
  ink=imagePixelGlow(raw,strength);
  if(contour&&contrast>0.0&&imagePixelContourMask(encoded.r)>.5){
   vec3 adjacent=suppression==1.0?flatColor:unpackImagePixelOutline(encoded);
   ink=mix(ink,imagePixelFill(adjacent,strength),contrast);
  }
  coverage*=step(${TEXT_EMISSION_THRESHOLD},max(ink.r,max(ink.g,ink.b)));
 }
 return vec4(ink*coverage,coverage);
}
`;

export const emissionFragment=`
${glowInkGLSL}
uniform sampler2D mask;
void main(){
 vec2 panel=panelPosition();
 vec2 glyph=(panel-maskBounds.xy)/maskBounds.zw;
 outColor=vec4(0.0);
 if(any(lessThan(glyph,vec2(0.0)))||any(greaterThanEqual(glyph,vec2(1.0))))return;
 outColor=applyGlowInk(panel,texture(mask,textureUV(glyph)).a);
}
`;

export const cachedFragment=`
${glowInkGLSL}
uniform sampler2D halo;
void main(){
 vec2 panel=panelPosition();
 outColor=applyGlowInk(panel,texture(halo,glyphUV(panel)).r);
}
`;


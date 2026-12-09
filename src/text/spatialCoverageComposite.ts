import {Vector2,Vector4} from 'three';
import {mipmapGlowVertex} from '../scene/mipmapTextGlow.ts';

/** Map normalized mask coordinates to screen coordinates, independently of
 * where the mask is presented or cropped. Matrix columns include its extent. */
export function maskScreenPlacement(surface:Vector4,bounds:Vector4,basis:Vector4){
 const {x:a,y:b,z:c,w:d}=basis;
 const origin=new Vector2(surface.x+a*bounds.x+c*bounds.y,surface.y+b*bounds.x+d*bounds.y);
 const axes=new Vector4(a*bounds.z,b*bounds.z,c*bounds.w,d*bounds.w);
 return {origin,axes};
}

// Both the exact source sampler and the motion preview interpolate this same
// affine map across their existing fullscreen primitive.
export const spatialSourceVertex=mipmapGlowVertex
 .replace('out vec2 vUv;', 'out vec2 vUv; out vec2 vScreen; uniform vec2 origin; uniform vec4 axes;')
 .replace('vUv = uv;', 'vUv = uv; vScreen=origin+mat2(axes.xy,axes.zw)*vec2(uv.x,1.0-uv.y);');

/** Shared display-space paint math for glyph coverage and UI coverage. */
export const spatialCoverageCompositeGLSL=`
 vec2 flip(vec2 uv){return vec2(uv.x,1.0-uv.y);}
 vec2 spatialFieldUV(vec2 screen,vec2 size){return flip(fract(screen/size));}
 vec4 over(vec4 top,vec4 bottom){return top+(1.0-top.a)*bottom;}
 float spatialHaloAlpha(vec3 coverage){
  return 1.0-(1.0-coverage.r)*(1.0-coverage.g)*(1.0-coverage.b);
 }
 vec4 spatialInk(vec4 ink,float coverage){return vec4(ink.rgb*ink.a,ink.a)*coverage;}
`;

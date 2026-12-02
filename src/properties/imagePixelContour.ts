import {IMAGE_PIXEL_FILL_SPLIT} from './imagePixelContrast.ts';

// Image Pixels resolves automatic black and white swatches to RGB endpoints.
// Allow one 8-bit step for rounding without including gray or colored ink.
export const imagePixelContourGLSL=`
 bool needsImagePixelContour(vec3 ink){
  float low=min(ink.r,min(ink.g,ink.b));
  float high=max(ink.r,max(ink.g,ink.b));
  return high<=1.0/255.0||low>=254.0/255.0;
 }
`;

// Red carries the mask and original endpoint. Marked texels store the
// visible outline RGB, and their original fill can be recovered from Pale.
const inkScale=3/8,outlineScale=1/8,blackOffset=10/16,whiteOffset=14/16;
const maskSplit=1/2,whiteSplit=13/16;
export const pixelContourRedTable='0 0.3333333333 0.6666666667 1 1 1 1 1 1';
export const pixelContourOutlineTable=Array.from({length:17},(_,i)=>
 Math.max(0,Math.min(1,(i/16-(i/16<whiteSplit?blackOffset:whiteOffset))/outlineScale))).join(' ');
export const pixelContourEndpointTable=(strength:number)=>
 Array.from({length:16},(_,i)=>i>=whiteSplit*16?1:strength===1?0:IMAGE_PIXEL_FILL_SPLIT).join(' ');

export const pixelContourPackGLSL=`
 vec3 packImagePixelContour(vec3 ink,vec3 outline,bool outlined,bool white){
  if(!outlined)return vec3(ink.r*${inkScale},ink.gb);
  return vec3(outline.r*${outlineScale}+(white?${whiteOffset}:${blackOffset}),outline.gb);
 }
`;
export const pixelContourUnpackGLSL=`
 float imagePixelContourMask(float red){
  return step(${maskSplit},red);
 }
 vec3 unpackImagePixelOutline(vec3 colour){
  float offset=colour.r<${whiteSplit}?${blackOffset}:${whiteOffset};
  return vec3(clamp((colour.r-offset)/${outlineScale},0.0,1.0),colour.gb);
 }
 vec3 unpackImagePixelContour(vec3 colour,float strength){
  if(imagePixelContourMask(colour.r)<.5)return vec3(min(1.0,colour.r/${inkScale}),colour.gb);
  return vec3(colour.r>=${whiteSplit}?1.0:strength==1.0?0.0:${IMAGE_PIXEL_FILL_SPLIT});
 }
`;

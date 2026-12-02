import {IMAGE_PIXEL_FILL_SPLIT} from './imagePixelContrast.ts';

export const imagePixelContourGLSL=`
 // Keep the existing endpoint treatment, including 8-bit rounding.
 bool needsImagePixelContour(vec3 ink){
  float low=min(ink.r,min(ink.g,ink.b));
  float high=max(ink.r,max(ink.g,ink.b));
  return high<=1.0/255.0||low>=254.0/255.0;
 }
 float contourLight(vec3 colour){
  return dot(linearColour(colour),vec3(.2126,.7152,.0722));
 }
 bool needsColoredImagePixelContour(vec3 ink,vec3 backdrop,float strength){
  vec3 fill=mix(vec3(1.0),ink,strength);
  float chroma=max(backdrop.r,max(backdrop.g,backdrop.b))-min(backdrop.r,min(backdrop.g,backdrop.b));
  return chroma>.08&&imagePixelContrastRatio(contourLight(fill),contourLight(backdrop))<1.6
   &&imagePixelHueContrast(ink,backdrop)<.45;
 }
 vec3 readableContourColour(vec3 colour,float backdropLight){
  const float ratio=1.6;
  float light=contourLight(colour);
  if(imagePixelContrastRatio(light,backdropLight)>=ratio)return colour;
  float dark=(backdropLight+.05)/ratio-.05;
  float bright=(backdropLight+.05)*ratio-.05;
  vec3 linear=linearColour(colour);
  if(dark>=0.0&&(bright>1.0||light-dark<=bright-light))
   return displayColour(linear*(dark/max(light,.00001)));
  return displayColour(mix(linear,vec3(1.0),clamp((bright-light)/max(1.0-light,.00001),0.0,1.0)));
 }
`;

// Red carries the contour mask and identifies endpoint and colored regions.
// Marked texels carry the encoded adjacent ink. For colored contours that
// ink also provides the translucent interior at partial contour strengths.
const inkScale=3/8,maskSplit=1/2;
const blackOffset=36/64,coloredOffset=46/64,whiteOffset=56/64,endpointScale=8/64,coloredScale=6/64;
const coloredSplit=45/64,whiteSplit=54/64;
const colored=(red:number)=>red>=coloredSplit&&red<whiteSplit;
export const pixelContourRedTable='0 0.3333333333 0.6666666667 1 1 1 1 1 1';
export const pixelContourOutlineTable=Array.from({length:65},(_,i)=>{
 const red=i/64;
 const [offset,scale]=red<coloredSplit?[blackOffset,endpointScale]:red<whiteSplit?[coloredOffset,coloredScale]:[whiteOffset,endpointScale];
 return Math.max(0,Math.min(1,(red-offset)/scale));
}).join(' ');
export const pixelColoredContourMaskTable=Array.from({length:64},(_,i)=>Number(colored(i/64))).join(' ');
export const pixelContourEndpointTable=(strength:number)=>
 Array.from({length:64},(_,i)=>i>=whiteSplit*64?1:strength===1?0:IMAGE_PIXEL_FILL_SPLIT).join(' ');

export const pixelContourPackGLSL=`
 vec3 packImagePixelContour(vec3 ink,vec3 outline,bool outlined,bool white,bool colored){
  if(!outlined)return vec3(ink.r*${inkScale},ink.gb);
  if(colored)return vec3(outline.r*${coloredScale}+${coloredOffset},outline.gb);
  return vec3(outline.r*${endpointScale}+(white?${whiteOffset}:${blackOffset}),outline.gb);
 }
`;
export const pixelContourUnpackGLSL=`
 float imagePixelContourMask(float red){
  return step(${maskSplit},red);
 }
 vec3 unpackImagePixelOutline(vec3 colour){
  float offset=colour.r<${coloredSplit}?${blackOffset}:colour.r<${whiteSplit}?${coloredOffset}:${whiteOffset};
  float scale=colour.r>=${coloredSplit}&&colour.r<${whiteSplit}?${coloredScale}:${endpointScale};
  return vec3(clamp((colour.r-offset)/scale,0.0,1.0),colour.gb);
 }
 vec3 unpackImagePixelContour(vec3 colour,float strength){
  if(imagePixelContourMask(colour.r)<.5)return vec3(min(1.0,colour.r/${inkScale}),colour.gb);
  if(colour.r>=${coloredSplit}&&colour.r<${whiteSplit})return unpackImagePixelOutline(colour);
  return vec3(colour.r>=${whiteSplit}?1.0:strength==1.0?0.0:${IMAGE_PIXEL_FILL_SPLIT});
 }
`;

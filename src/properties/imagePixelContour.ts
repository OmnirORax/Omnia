import {IMAGE_PIXEL_FILL_SPLIT} from './imagePixelContrast.ts';


// Authored V2 controls share their limits and defaults with the renderers.
export const PIXEL_CONTOUR_TUNING={
 gain:{label:'Contour gain %',min:0,max:2,initial:1,scale:100,step:1},
 triggerRatio:{label:'Trigger contrast ratio',min:1,max:4.5,initial:1.6,scale:1,step:.01},
 hueTolerance:{label:'Hue tolerance %',min:0,max:1,initial:.45,scale:100,step:1},
 minimumChroma:{label:'Backdrop chroma minimum %',min:0,max:1,initial:.08,scale:100,step:1},
 targetRatio:{label:'Outline contrast ratio',min:1,max:4.5,initial:1.6,scale:1,step:.01},
 width:{label:'Contour width ×',min:.5,max:3,initial:1,scale:1,step:.05},
} as const;
type PixelContourParameter=keyof typeof PIXEL_CONTOUR_TUNING;
export type PixelContourTuning=Partial<Record<PixelContourParameter,number>>;
export const pixelContourParameters=Object.keys(PIXEL_CONTOUR_TUNING) as PixelContourParameter[];

export function pixelContourValue(key:PixelContourParameter,tuning?:PixelContourTuning){
 return tuning?.[key]??PIXEL_CONTOUR_TUNING[key].initial;
}
export function validPixelContourTuning(value:unknown){
 if(value===undefined)return true;
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 return Object.entries(value).every(([key,amount])=>{
  if(!Object.hasOwn(PIXEL_CONTOUR_TUNING,key))return false;
  const {min,max}=PIXEL_CONTOUR_TUNING[key as PixelContourParameter];
  return typeof amount==='number'&&Number.isFinite(amount)&&amount>=min&&amount<=max;
 });
}

export const imagePixelInnerEdgeGLSL=`
 float imagePixelInnerEdge(float coverage,float core){
  return max(0.0,coverage-core);
 }
`;

export const imagePixelContourGLSL=`
 bool imagePixelHasColoredContour(vec4 sampleInk){
  return sampleInk.a<.9;
 }
 // Keep the existing endpoint treatment, including 8-bit rounding.
 bool needsImagePixelContour(vec3 ink){
  float low=min(ink.r,min(ink.g,ink.b));
  float high=max(ink.r,max(ink.g,ink.b));
  return high<=1.0/255.0||low>=254.0/255.0;
 }
 float contourLight(vec3 colour){
  return dot(linearColour(colour),vec3(.2126,.7152,.0722));
 }
 bool needsColoredImagePixelContour(vec3 ink,vec3 backdrop,float strength,vec3 thresholds){
  vec3 fill=mix(vec3(1.0),ink,strength);
  float chroma=max(backdrop.r,max(backdrop.g,backdrop.b))-min(backdrop.r,min(backdrop.g,backdrop.b));
  return chroma>thresholds.z&&imagePixelContrastRatio(contourLight(fill),contourLight(backdrop))<thresholds.x
   &&imagePixelHueContrast(ink,backdrop)<thresholds.y;
 }
 vec3 readableContourColour(vec3 colour,float backdropLight,float ratio,float gain){
  float light=contourLight(colour);
  if(gain<=0.0||imagePixelContrastRatio(light,backdropLight)>=ratio)return colour;
  float dark=(backdropLight+.05)/ratio-.05;
  float bright=(backdropLight+.05)*ratio-.05;
  vec3 linear=linearColour(colour);
  vec3 adjusted;
  if(dark>=0.0&&(bright>1.0||light-dark<=bright-light))
   adjusted=displayColour(linear*(dark/max(light,.00001)));
  else adjusted=displayColour(mix(linear,vec3(1.0),clamp((bright-light)/max(1.0-light,.00001),0.0,1.0)));
  return clamp(mix(colour,adjusted,gain),0.0,1.0);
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
const contourOutlineRed=(red:number)=>{
 const [offset,scale]=red<coloredSplit?[blackOffset,endpointScale]:red<whiteSplit?[coloredOffset,coloredScale]:[whiteOffset,endpointScale];
 return Math.max(0,Math.min(1,(red-offset)/scale));
};
export const pixelContourOutlineTable=Array.from({length:65},(_,i)=>contourOutlineRed(i/64)).join(' ');
const pendingRed=(red:number)=>red<maskSplit?Math.min(1,red/inkScale):contourOutlineRed(red);
export const pixelContourPendingRedTable=Array.from({length:65},(_,i)=>pendingRed(i/64)).join(' ');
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
 float imagePixelColoredContourMask(float red){
  return step(${coloredSplit},red)*(1.0-step(${whiteSplit},red));
 }
 bool imagePixelHasWhiteContour(float red){
  return red>=${whiteSplit};
 }
 vec3 unpackImagePixelOutline(vec3 colour){
  float offset=colour.r<${coloredSplit}?${blackOffset}:colour.r<${whiteSplit}?${coloredOffset}:${whiteOffset};
  float scale=colour.r>=${coloredSplit}&&colour.r<${whiteSplit}?${coloredScale}:${endpointScale};
  return vec3(clamp((colour.r-offset)/scale,0.0,1.0),colour.gb);
 }
 vec3 unpackImagePixelContour(vec3 colour,float strength){
  if(imagePixelContourMask(colour.r)<.5)return vec3(min(1.0,colour.r/${inkScale}),colour.gb);
  if(imagePixelColoredContourMask(colour.r)>.5)return unpackImagePixelOutline(colour);
  return vec3(colour.r>=${whiteSplit}?1.0:strength==1.0?0.0:${IMAGE_PIXEL_FILL_SPLIT});
 }
 vec3 unpackFilteredImagePixelContour(vec3 colour,float strength,float suppression){
  vec3 fill=unpackImagePixelContour(colour,strength);
  if(suppression>0.0&&imagePixelContourMask(colour.r)>.5&&imagePixelColoredContourMask(colour.r)<.5)
   fill=mix(fill,unpackImagePixelOutline(colour),suppression);
  return fill;
 }
`;

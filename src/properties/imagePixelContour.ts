// Image Pixels resolves automatic black and white swatches to RGB endpoints.
// Allow one 8-bit step for rounding without including gray or colored ink.
export const imagePixelContourGLSL=`
 bool needsImagePixelContour(vec3 ink){
  float low=min(ink.r,min(ink.g,ink.b));
  float high=max(ink.r,max(ink.g,ink.b));
  return high<=1.0/255.0||low>=254.0/255.0;
 }
`;

// A guarded range on red carries the static outline mask. Green, blue and
// motif coverage retain their original precision.
const pixelContourRedScale=.375;
const pixelContourRedOffset=.625;
// Even with Pale encoding, marked black falls below this split and marked
// white falls above it. The polarity is read before unpacking the red channel.
const contourPolaritySteps=5,contourWhiteIndex=4;
const contourWhiteSplit=contourWhiteIndex/contourPolaritySteps;
export const pixelContourInvertTable=Array.from({length:contourPolaritySteps},(_,i)=>i<contourWhiteIndex?1:0).join(' ');
export const pixelContourRedTable='0 0.3333333333 0.6666666667 1 0.5 0 0.3333333333 0.6666666667 1';
export const pixelContourPackGLSL=`
 vec3 packImagePixelContour(vec3 colour,bool outlined){
  colour.r=colour.r*${pixelContourRedScale}+(outlined?${pixelContourRedOffset}:0.0);
  return colour;
 }
`;
export const pixelContourUnpackGLSL=`
 float blackImagePixelContour(float encodedRed){
  return step(${contourWhiteSplit},encodedRed);
 }
 vec3 unpackImagePixelContour(vec3 colour){
  float red=colour.r;
  if(red<${pixelContourRedScale})colour.r=red/${pixelContourRedScale};
  else if(red>${pixelContourRedOffset})colour.r=(red-${pixelContourRedOffset})/${pixelContourRedScale};
  else colour.r=(${pixelContourRedOffset}-red)/(${pixelContourRedOffset}-${pixelContourRedScale});
  return colour;
 }
`;

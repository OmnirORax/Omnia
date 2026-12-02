// Remove part of the shared gray floor. Subtracting the same amount from
// all channels preserves hue and gives bright colors room to gain saturation.
export const contourGrayRemoval=2;
export const contourGrayFloorMatrix=Array.from({length:3},()=>[
 ...Array(3).fill(1/3),0,0,
]).flat().concat([0,0,0,0,1]).join(' ');
export const imagePixelContourGLSL=`
 vec3 imagePixelContour(vec3 colour){
  float low=min(colour.r,min(colour.g,colour.b));
  float mean=(colour.r+colour.g+colour.b)/3.0;
  float offset=min(low,${contourGrayRemoval}.0*(mean-low));
  return colour-offset;
 }
`;

// A guarded range on red carries the static outline mask. Green, blue and
// motif coverage retain their original precision.
const pixelContourRedScale=.375;
const pixelContourRedOffset=.625;
export const pixelContourRedTable='0 0.3333333333 0.6666666667 1 0.5 0 0.3333333333 0.6666666667 1';
export const pixelContourPackGLSL=`
 vec3 packImagePixelContour(vec3 colour,bool outlined){
  colour.r=colour.r*${pixelContourRedScale}+(outlined?${pixelContourRedOffset}:0.0);
  return colour;
 }
`;
export const pixelContourUnpackGLSL=`
 vec3 unpackImagePixelContour(vec3 colour){
  float red=colour.r;
  if(red<${pixelContourRedScale})colour.r=red/${pixelContourRedScale};
  else if(red>${pixelContourRedOffset})colour.r=(red-${pixelContourRedOffset})/${pixelContourRedScale};
  else colour.r=(${pixelContourRedOffset}-red)/(${pixelContourRedOffset}-${pixelContourRedScale});
  return colour;
 }
`;

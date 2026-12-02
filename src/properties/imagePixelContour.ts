const luma=[.3,.59,.11];
const chromaGain=1.5;

// SVG's saturation blend restores the original hue and luminance after the
// boost. The world shader uses the same RGB math and gamut limits.
export const imagePixelContourMatrix=luma.flatMap((_,row)=>[
 ...luma.map((weight,column)=>chromaGain*Number(row===column)+(1-chromaGain)*weight),0,0,
]).concat([0,0,0,0,1]).join(' ');

export const imagePixelContourGLSL=`
 vec3 imagePixelContour(vec3 colour){
  const vec3 weights=vec3(${luma.join(',')});
  float brightness=dot(colour,weights);
  vec3 boosted=clamp(brightness+${chromaGain}*(colour-brightness),0.0,1.0);
  float span=max(boosted.r,max(boosted.g,boosted.b))-min(boosted.r,min(boosted.g,boosted.b));
  float low=min(colour.r,min(colour.g,colour.b)),high=max(colour.r,max(colour.g,colour.b));
  vec3 chroma=(colour-brightness)*(span/max(high-low,.00001));
  float dark=-min(chroma.r,min(chroma.g,chroma.b)),light=max(chroma.r,max(chroma.g,chroma.b));
  float fit=min(1.0,min(brightness/max(dark,.00001),(1.0-brightness)/max(light,.00001)));
  return clamp(brightness+chroma*fit,0.0,1.0);
 }
`;

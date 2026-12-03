// Reserve the bottom eighth of the cached color for ink darker than Pale's floor.
// The upper range retains the unpaled color so the renderer can recover its glow.
const FILL_STEPS=8;
export const IMAGE_PIXEL_FILL_SPLIT=1/FILL_STEPS;

export const imagePixelContrastGLSL=`
 float imageWhiteWeight(vec3 background){
  float low=min(background.r,min(background.g,background.b));
  float high=max(background.r,max(background.g,background.b));
  // A highlight is white only when every channel is bright.
  return smoothstep(.80,.84,low)*(1.0-smoothstep(.15,.26,high-low));
 }
 float imagePixelContrastRatio(float a,float b){
  return (max(a,b)+.05)/(min(a,b)+.05);
 }
 // Compare hue independently of Pale's white mix. Hue is meaningful only
 // when both colors have enough chroma to distinguish it.
 float imagePixelHueContrast(vec3 fill,vec3 background){
  float fillLow=min(fill.r,min(fill.g,fill.b));
  float backdropLow=min(background.r,min(background.g,background.b));
  float fillChroma=max(fill.r,max(fill.g,fill.b))-fillLow;
  float backdropChroma=max(background.r,max(background.g,background.b))-backdropLow;
  vec3 fillHue=(fill-fillLow)/max(fillChroma,.00001);
  vec3 backdropHue=(background-backdropLow)/max(backdropChroma,.00001);
  vec3 gap=abs(fillHue-backdropHue);
  float separation=max(gap.r,max(gap.g,gap.b));
  return smoothstep(.12,.32,separation)*smoothstep(.06,.18,min(fillChroma,backdropChroma));
 }
 vec3 encodeVisibleImagePixelFill(vec3 fill,float strength){
  if(strength==1.0)return fill;
  float pale=1.0-strength;
  const float split=${IMAGE_PIXEL_FILL_SPLIT};
  vec3 shadow=split*fill/pale;
  vec3 lit=split+(1.0-split)*(fill-pale)/strength;
  return mix(shadow,lit,step(vec3(pale),fill));
 }
`;

export const decodeImagePixelFillGLSL=`
 const float imagePixelFillSplit=${IMAGE_PIXEL_FILL_SPLIT};
 vec3 imagePixelGlow(vec3 encoded,float strength){
  return strength==1.0?encoded:max((encoded-imagePixelFillSplit)/(1.0-imagePixelFillSplit),0.0);
 }
 vec3 imagePixelFill(vec3 encoded,float strength){
  if(strength==1.0)return encoded;
  float pale=1.0-strength;
  vec3 shadow=pale*encoded/imagePixelFillSplit;
  vec3 lit=pale+strength*imagePixelGlow(encoded,strength);
  return mix(shadow,lit,step(vec3(imagePixelFillSplit),encoded));
 }
`;

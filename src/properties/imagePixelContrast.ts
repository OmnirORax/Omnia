// Reserve the bottom eighth of the cached color for ink darker than Pale's floor.
// The upper range retains the unpaled color so the renderer can recover its glow.
const FILL_STEPS=8;
export const IMAGE_PIXEL_FILL_SPLIT=1/FILL_STEPS;

export function imagePixelFillTable(strength:number){
 return Array.from({length:FILL_STEPS+1},(_,i)=>
  i===0?0:1-strength+strength*(i-1)/(FILL_STEPS-1)).join(' ');
}

export const imagePixelContrastGLSL=`
 float imageWhiteWeight(vec3 background){
  float low=min(background.r,min(background.g,background.b));
  float high=max(background.r,max(background.g,background.b));
  // A highlight is white only when every channel is bright.
  return smoothstep(.80,.84,low)*(1.0-smoothstep(.15,.26,high-low));
 }
 float imagePixelContrastTarget(float backdropLight){
  const float ratio=1.6;
  return max(0.0,(backdropLight+.05)/ratio-.05);
 }
 float imageHighlightWeight(vec3 background){
  float high=max(background.r,max(background.g,background.b));
  float low=min(background.r,min(background.g,background.b));
  return smoothstep(.78,.93,high)*smoothstep(.26,.42,high-low);
 }
 float imagePixelContrastRatio(float a,float b){
  return (max(a,b)+.05)/(min(a,b)+.05);
 }
 float imagePixelContrastGain(float inkLight,float target,float pale){
  float inkLevel=displayColour(vec3(inkLight)).r;
  float targetLevel=displayColour(vec3(target)).r;
  return clamp((targetLevel-pale)/max(inkLevel-pale,.00001),.4,1.0);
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
 vec3 contrastImagePixelFill(vec3 fill,vec3 background,float pale,float blend){
  float highlight=imageHighlightWeight(background);
  if(highlight<=0.0)return fill;
  const vec3 weights=vec3(.2126,.7152,.0722);
  float inkLight=dot(linearColour(fill),weights);
  float backdropLight=dot(linearColour(background),weights);
  float ratio=imagePixelContrastRatio(inkLight,backdropLight);
  float correction=.85*blend*highlight*(1.0-smoothstep(1.12,1.28,ratio));
  if(correction<=0.0)return fill;
  correction*=1.0-imagePixelHueContrast(fill,background);
  if(correction<=0.0)return fill;
  // Scale only the ink above the Pale floor. The decoded glow keeps the same
  // channel ratios, and the fill never switches to a stronger saturation.
  float gain=imagePixelContrastGain(inkLight,imagePixelContrastTarget(backdropLight),pale);
  vec3 corrected=pale+(fill-pale)*mix(1.0,gain,correction);
  float correctedLight=dot(linearColour(corrected),weights);
  return imagePixelContrastRatio(correctedLight,backdropLight)>ratio?corrected:fill;
 }
 bool needsImagePixelContour(vec3 ink,float strength,vec3 background){
  vec3 fill=(1.0-strength)+strength*ink;
  const vec3 weights=vec3(.2126,.7152,.0722);
  float ratio=imagePixelContrastRatio(dot(linearColour(fill),weights),dot(linearColour(background),weights));
  if(imageWhiteWeight(background)>.1)return ratio<1.5;
  return imageHighlightWeight(background)>.15&&ratio<1.4&&imagePixelHueContrast(fill,background)<.55;
 }
 vec3 encodeImagePixelFill(vec3 ink,float strength,vec3 background,bool whiteContrast,float blend){
  float pale=1.0-strength;
  vec3 fill=pale+ink*strength;
  if(blend>0.0){
   // The white backdrop rule only applies when the mapped ink is also white.
   float whiteOnWhite=whiteContrast?imageWhiteWeight(background)*imageWhiteWeight(ink):0.0;
   fill=contrastImagePixelFill(fill,background,pale,blend)*(1.0-whiteOnWhite*blend);
  }
  if(strength==1.0)return fill;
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

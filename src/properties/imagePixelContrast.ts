// Reserve the bottom eighth of the cached color for ink darker than Pale's floor.
// The upper range retains the unpaled color so the renderer can recover its glow.
const FILL_STEPS=8;

// Experimental contrast prototype: parameters calibrated against rendered glyph edges,
// not universal readability thresholds. The existing controls own actual halo strength/spread.
export const SELECTIVE_CONTRAST={min:3,max:7,initial:4.5,step:.1,referenceEdgeCoverage:.5603293,backgroundRatio:3,maximumFloor:.75,referenceFootprint:3.3961615} as const;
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

// Input is the unpaled inherited ink (including a borrowed endpoint color).
// Never reverse correction polarity: fill can only lighten; halo can only darken.
export const selectiveImagePixelContrastGLSL=`
 void selectiveImagePixelColours(vec3 inherited,float backdropLight,float ratio,float fillStrength,out vec3 fill,out vec3 halo,out float shadowNeed){
  vec3 original=linearColour(inherited);
  float originalLight=dot(original,vec3(.2126,.7152,.0722));
  vec3 ink=linearColour(mix(vec3(1.0),inherited,fillStrength));
  float light=dot(ink,vec3(.2126,.7152,.0722));
  float floorLight=max(.05*(ratio-1.0),min(${SELECTIVE_CONTRAST.maximumFloor},
   ${SELECTIVE_CONTRAST.backgroundRatio}.0*((1.0-${SELECTIVE_CONTRAST.referenceEdgeCoverage})*backdropLight+.05)-.05));
  float lift=clamp((floorLight-light)/max(1.0-light,.00001),0.0,1.0);
  vec3 lifted=mix(ink,vec3(1.0),lift);
  float fillLight=mix(light,1.0,lift);
  float targetHalo=max(0.0,(fillLight+.05)/ratio-.05);
  vec3 shadow=original*min(1.0,targetHalo/max(originalLight,.00001));
  fill=displayColour(lifted);
  halo=displayColour(shadow);
  // Only darken the local background when the filled glyph needs it.
  float acceptable=(fillLight+.05)/${SELECTIVE_CONTRAST.backgroundRatio}.0-.05;
  float shadowLight=dot(shadow,vec3(.2126,.7152,.0722));
  shadowNeed=clamp((backdropLight-acceptable)/max(backdropLight-shadowLight,.00001),0.0,1.0);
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

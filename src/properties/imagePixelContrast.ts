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
  float brightness=dot(background,vec3(.2126,.7152,.0722));
  return smoothstep(.72,.88,brightness)*(1.0-smoothstep(.15,.26,high-low));
 }
 float imagePixelContrastTarget(float backdropLight){
  const float ratio=2.2;
  float darker=(backdropLight+.05)/ratio-.05;
  float lighter=(backdropLight+.05)*ratio-.05;
  return backdropLight>=.18?darker:lighter;
 }
 float imageHighlightWeight(vec3 background){
  float high=max(background.r,max(background.g,background.b));
  float low=min(background.r,min(background.g,background.b));
  return smoothstep(.78,.93,high)*smoothstep(.26,.42,high-low);
 }
 vec3 contrastImagePixelFill(vec3 fill,vec3 background){
  float highlight=imageHighlightWeight(background);
  if(highlight<=0.0)return fill;
  const vec3 weights=vec3(.2126,.7152,.0722);
  vec3 ink=linearColour(fill);
  float inkLight=dot(ink,weights);
  float backdropLight=dot(linearColour(background),weights);
  float ratio=(max(inkLight,backdropLight)+.05)/(min(inkLight,backdropLight)+.05);
  float correction=highlight*(1.0-smoothstep(1.3,1.65,ratio));
  if(correction<=0.0)return fill;
  float target=imagePixelContrastTarget(backdropLight);
  vec3 corrected=target<inkLight
   ?ink*(target/inkLight)
   :mix(ink,vec3(1.0),(target-inkLight)/(1.0-inkLight));
  return mix(fill,displayColour(corrected),correction);
 }
 vec3 encodeImagePixelFill(vec3 ink,float strength,vec3 background){
  float pale=1.0-strength;
  vec3 fill=contrastImagePixelFill((pale+ink*strength)*(1.0-imageWhiteWeight(background)),background);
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

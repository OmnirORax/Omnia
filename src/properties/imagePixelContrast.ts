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
 vec3 encodeImagePixelFill(vec3 ink,float strength,float whiteWeight){
  if(strength==1.0)return ink*(1.0-whiteWeight);
  float pale=1.0-strength;
  vec3 fill=(pale+ink*strength)*(1.0-whiteWeight);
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

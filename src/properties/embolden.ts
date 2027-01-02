export const CONTOUR_EMBOLDEN_STROKE_EM=.04;
export const MAX_EMBOLDEN_STROKE_OPACITY=.4;
export const MAX_DOCUMENT_BOLD_STROKE_OPACITY=.5;
// Imported single-face fonts need a base stroke only while bold is enabled.
export function documentBoldStroke(amount=0,singleFace=false){
  const strength=Math.max(0,Math.min(10,amount))/10;
  if(!strength)return {widthEm:0,opacity:0};
  return {widthEm:((singleFace?3:0)+strength*5)/100,opacity:1};
}
export function uiBoldStroke(amount=0){
  const strength=Math.max(0,Math.min(10,amount))/10;
  return {widthEm:.035*strength,opacity:MAX_DOCUMENT_BOLD_STROKE_OPACITY*strength};
}

export function emboldenStrokeEm(amount=0):number{
  const strength=Math.max(0,Math.min(10,amount))/10;
  return Math.round(Math.pow(strength,.8)*900)/10000;
}

export function emboldenStrokeOpacity(amount=0):number{
  return Math.max(0,Math.min(10,amount))*(MAX_EMBOLDEN_STROKE_OPACITY/10);
}

export function setEmboldenStroke(style:CSSStyleDeclaration,amount?:number){
  const opacity=emboldenStrokeOpacity(amount);
  style.setProperty('--visual-text-bold-opacity',String(opacity));
  style.setProperty('--visual-text-bold-stroke',`${emboldenStrokeEm(amount)}em currentColor`);
}


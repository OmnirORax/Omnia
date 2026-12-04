export const CONTOUR_EMBOLDEN_STROKE_EM=.04;
export const MAX_EMBOLDEN_STROKE_OPACITY=.4;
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


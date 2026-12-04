const EMBOLDEN_STROKE_EM=.04;
export const MAX_EMBOLDEN_STROKE_OPACITY=.4;
export function emboldenStrokeOpacity(amount=0):number{
  return Math.max(0,Math.min(10,amount))*(MAX_EMBOLDEN_STROKE_OPACITY/10);
}

export function setEmboldenStroke(style:CSSStyleDeclaration,amount?:number){
  const opacity=emboldenStrokeOpacity(amount);
  style.setProperty('--visual-text-bold-opacity',String(opacity));
  style.setProperty('--visual-text-bold-stroke',`${opacity>0?EMBOLDEN_STROKE_EM:0}em color-mix(in srgb, currentColor ${opacity*100}%, transparent)`);
}


import {TEXT_GLOW_SPREAD} from '../../properties/textGlow.ts';

export type UiEmissionV4Settings={
 enabled:boolean; backgroundMode:'global'|'highlights'; backgroundBrightness:number;
 outputMode:'limit'|'compress'; intensity:number; spread:number; saturation:number;
};
export const V4_INTENSITY_MAX=2;
export const DEFAULT_UI_EMISSION_V4:Readonly<UiEmissionV4Settings>=Object.freeze({
 enabled:false,backgroundMode:'highlights',backgroundBrightness:.65,outputMode:'limit',
 intensity:.5,spread:TEXT_GLOW_SPREAD.initial,saturation:1,
});
export function validUiEmissionV4(value:unknown):value is UiEmissionV4Settings{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as UiEmissionV4Settings;
 const range=(n:number,min:number,max:number)=>Number.isFinite(n)&&n>=min&&n<=max;
 return Object.keys(value).length===Object.keys(DEFAULT_UI_EMISSION_V4).length&&Object.keys(value).every(key=>key in DEFAULT_UI_EMISSION_V4)&&
  typeof p.enabled==='boolean'&&(p.backgroundMode==='global'||p.backgroundMode==='highlights')&&
  (p.outputMode==='limit'||p.outputMode==='compress')&&range(p.backgroundBrightness,0,1)&&range(p.intensity,0,V4_INTENSITY_MAX)&&
  range(p.spread,TEXT_GLOW_SPREAD.min,TEXT_GLOW_SPREAD.max)&&range(p.saturation,0,2);
}

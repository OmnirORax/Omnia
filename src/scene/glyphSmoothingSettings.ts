import type {World} from '../core/model.ts';

export type GlyphSmoothingSettings={enabled:boolean;amount:number};
export const DEFAULT_GLYPH_SMOOTHING:Readonly<GlyphSmoothingSettings>=Object.freeze({enabled:true,amount:75});
export const glyphSmoothingAmount=(amount:number)=>Math.max(0,Math.min(99,amount));
export const glyphSmoothing=(world:World):Readonly<GlyphSmoothingSettings>=>world.appearance?.glyphSmoothing??DEFAULT_GLYPH_SMOOTHING;
export function setGlyphSmoothing(world:World,delta:Partial<GlyphSmoothingSettings>){
 const next={...glyphSmoothing(world),...delta};
 world.appearance={...world.appearance,glyphSmoothing:{...next,amount:glyphSmoothingAmount(next.amount)}};
}
export function validGlyphSmoothing(value:unknown):value is GlyphSmoothingSettings{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const s=value as GlyphSmoothingSettings;
 return Object.keys(s).length===2&&typeof s.enabled==='boolean'&&Number.isFinite(s.amount)&&s.amount>=0&&s.amount<=99;
}

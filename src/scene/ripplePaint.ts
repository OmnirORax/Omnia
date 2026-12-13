import {paintLeafActive,type AutoColorRule} from './autoColors.ts';
import {motifMapped,paintLeafTuning,DEFAULT_PAINT_TUNING} from './imageV2Settings.ts';
import {paintCarrierLocked,paintLeafActive} from './autoColors.ts';
import type {TextPalette} from '../properties/textPalette.ts';

/** The ripple renderer owns shape and emission; AC/M only supplies its ink. */
export function ripplePaint(rule?:AutoColorRule,palette?:TextPalette){
 const source=paintLeafActive(rule,'motif','ripple')&&motifMapped(palette,'ripple')?'motif':paintLeafActive(rule,'ordinary','ripple')?'ordinary':undefined;
 const patternSource=!!source&&!paintCarrierLocked(rule,'ripple')&&!!palette?.centerImagePixels;
 const mapped=!patternSource&&source==='motif';
 return {color:mapped?palette?.colors[0]:undefined,patternPalette:patternSource?palette:undefined,
  ...(source?paintLeafTuning(palette,source,'ripple'):DEFAULT_PAINT_TUNING)};
}

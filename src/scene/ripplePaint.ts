import {paintLeafActive,type AutoColorRule} from './autoColors.ts';
import {motifMapped,paintLeafTuning,DEFAULT_PAINT_TUNING} from './imageV2Settings.ts';
import type {TextPalette} from '../properties/textPalette.ts';

/** The ripple renderer owns shape and emission; AC/M only supplies its ink. */
export function ripplePaint(rule?:AutoColorRule,palette?:TextPalette){
 const mapped=paintLeafActive(rule,'motif','ripple')&&motifMapped(palette,'ripple');
 const source=mapped?'motif':paintLeafActive(rule,'ordinary','ripple')?'ordinary':undefined;
 return {color:mapped?palette?.colors[0]:undefined,...(source?paintLeafTuning(palette,source,'ripple'):DEFAULT_PAINT_TUNING)};
}

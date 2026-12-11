import {colorHue,paletteRGB} from './palette.ts';
import type {PaintSource} from './autoColorChannels.ts';
import type {TextPalette} from '../properties/textPalette.ts';

/** Status ink is intentionally independent of the effects being controlled. */
export function paintSelectorInk(palette:TextPalette|undefined,source:PaintSource|undefined){
 if(!source)return '#aab4bf';
 const color=source==='motif'?palette?.colors[0]:palette?.dominantColor??palette?.colors[0];
 if(!color)return '#e8eef5';
 const rgb=paletteRGB(color);
 if(rgb.some(v=>!Number.isFinite(v))||Math.max(...rgb)===Math.min(...rgb))return '#e8eef5';
 return `hsl(${Math.round(colorHue(rgb))} 78% 72%)`;
}

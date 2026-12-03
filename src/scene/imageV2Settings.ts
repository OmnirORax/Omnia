import {validPaletteSettings,type PaletteSettings} from '../properties/textPalette.ts';

export type ImageV2Settings=Pick<PaletteSettings,'paleAmount'|'absolutePixelSaturation'|'scale'|'inverseOccupation'|'debugPattern'|'motifOverrides'>;

export function imageV2Palette(settings:ImageV2Settings={}):PaletteSettings{
 return {
  distribution:'pixels',ink:'pale',pixelGlowMode:'field',pixelWaitForIdle:false,
  pixelBrightness:1,pixelContourV2:true,
  paleAmount:settings.paleAmount,absolutePixelSaturation:settings.absolutePixelSaturation??1,
  scale:settings.scale,inverseOccupation:settings.inverseOccupation,
  motifOverrides:settings.motifOverrides,
 };
}

export function validImageV2Settings(value:ImageV2Settings){
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 return Object.keys(value).every(key=>['paleAmount','absolutePixelSaturation','scale','inverseOccupation','debugPattern','motifOverrides'].includes(key))&&
  validPaletteSettings(value);
}

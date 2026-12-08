import {DEFAULT_UI_EMISSION,type UiEmissionSettings} from '../properties/uiEmission.ts';
import {AUTO_COLOR_CHANNELS,type AutoColorChannel} from './autoColorChannels.ts';
import {FIELD_GLOW_TECHNIQUES,type FieldGlowTechnique} from '../properties/textGlow.ts';
import {validPaletteSettings,type PaletteSettings,type TextPalette} from '../properties/textPalette.ts';
import {paletteRGB} from './palette.ts';

export type ImageV2Settings=Pick<PaletteSettings,'uiEmissionV4'|'uiEmission'|'motifMapping'|'motifChannels'|'glowAboveFill'|'diagnosticContrast'|'diagnosticContour'|'diagnosticClassification'|'diagnosticLinear'|'diagnosticNative'|'selectiveContrast'|'selectiveContrastRatio'|'selectiveShadow'|'paleAmount'|'absolutePixelSaturation'|'scale'|'inverseOccupation'|'debugPattern'|'motifOverrides'|'repeatMotifs'|'centerImagePixels'|'motifFit'|'motifCrop'|'motifCopies'|'motifExtent'|'motifGrouping'|'motifTuning'|'pixelContourTuning'>&{glowTechnique?:FieldGlowTechnique;blackWhiteFlood?:boolean};

export const uiEmissionPalette=(emission:UiEmissionSettings):PaletteSettings=>({uiEmission:emission,paleAmount:emission.paleAmount,absolutePixelSaturation:emission.saturation,pixelEndpointFlood:false});
/** Classification and selected geometry survive independently of AC settings. */
export function motifSourceSettings(settings:ImageV2Settings={}):PaletteSettings{
 return {
  motifMapping:settings.motifMapping,motifChannels:settings.motifChannels,
  scale:settings.scale,inverseOccupation:settings.inverseOccupation,
  motifOverrides:settings.motifOverrides,repeatMotifs:settings.repeatMotifs,centerImagePixels:settings.centerImagePixels,
  motifFit:settings.motifFit,motifCrop:settings.motifCrop,motifCopies:settings.motifCopies,
  motifExtent:settings.motifExtent,motifGrouping:settings.motifGrouping,motifTuning:settings.motifTuning,
 };
}
export function motifMapped(settings:PaletteSettings|undefined,channel:AutoColorChannel){
 return !!settings?.motifMapping&&(settings.motifChannels??AUTO_COLOR_CHANNELS).includes(channel);
}
/** Ordinary window backgrounds use a single occupation-ranked color, not local wallpaper pixels.
 * Explicit motif mapping can still select the mapped field for this channel.
 */
export function windowBackgroundInk(palette?:TextPalette):readonly [number,number,number,number]|undefined{
 if(!palette||motifMapped(palette,'background'))return;
 const dominant=palette.dominantColor??palette.colors.reduce<string|undefined>((best,color,index)=>
  !best||(palette.weights?.[index]??0)>(palette.weights?.[palette.colors.indexOf(best)]??0)?color:best,undefined);
 if(!dominant)return;
 const [r,g,b]=paletteRGB(dominant);
 return [r/255,g/255,b/255,1];
}
export function imageV2Palette(settings:ImageV2Settings={}):PaletteSettings{
 const emission={...DEFAULT_UI_EMISSION,...settings.uiEmission,enabled:true};
 return {...motifSourceSettings(settings),...uiEmissionPalette(emission)};
}

export function validImageV2Settings(value:ImageV2Settings){
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const {glowTechnique:_glow,blackWhiteFlood:_flood,...palette}=value;
 return Object.keys(value).every(key=>['uiEmissionV4','uiEmission','motifMapping','motifChannels','glowAboveFill','diagnosticContrast','diagnosticContour','diagnosticClassification','diagnosticLinear','diagnosticNative','selectiveContrast','selectiveContrastRatio','selectiveShadow','paleAmount','absolutePixelSaturation','scale','inverseOccupation','debugPattern','motifOverrides','repeatMotifs','centerImagePixels','motifFit','motifCrop','motifCopies','motifExtent','motifGrouping','motifTuning','pixelContourTuning','glowTechnique','blackWhiteFlood'].includes(key))&&
  (value.blackWhiteFlood===undefined||typeof value.blackWhiteFlood==='boolean')&&
  (value.glowTechnique===undefined||FIELD_GLOW_TECHNIQUES.some(([id])=>id===value.glowTechnique))&&validPaletteSettings(palette);
}

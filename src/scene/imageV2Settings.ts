import {FIELD_GLOW_TECHNIQUES,type FieldGlowTechnique} from '../properties/textGlow.ts';
import {validPaletteSettings,type PaletteSettings} from '../properties/textPalette.ts';

export type ImageV2Settings=Pick<PaletteSettings,'paleAmount'|'absolutePixelSaturation'|'scale'|'inverseOccupation'|'debugPattern'|'motifOverrides'|'repeatMotifs'|'centerImagePixels'|'motifFit'|'motifCrop'|'motifCopies'|'motifExtent'|'motifGrouping'|'motifTuning'|'pixelContourTuning'>&{glowTechnique?:FieldGlowTechnique;blackWhiteFlood?:boolean};

export function imageV2Palette(settings:ImageV2Settings={}):PaletteSettings{
 return {
  distribution:'pixels',ink:'pale',pixelGlowMode:'field',pixelWaitForIdle:false,
  pixelBrightness:1,pixelContourV2:true,pixelEndpointFlood:settings.blackWhiteFlood!==false,
  pixelContourTuning:settings.pixelContourTuning,
  paleAmount:settings.paleAmount,absolutePixelSaturation:settings.absolutePixelSaturation??1,
  scale:settings.scale,inverseOccupation:settings.inverseOccupation,
  motifOverrides:settings.motifOverrides,
  repeatMotifs:settings.repeatMotifs,
  centerImagePixels:settings.centerImagePixels,
  motifFit:settings.motifFit,
  motifCrop:settings.motifCrop,
  motifCopies:settings.motifCopies,
  motifExtent:settings.motifExtent,
  motifGrouping:settings.motifGrouping,
  motifTuning:settings.motifTuning,
 };
}

export function validImageV2Settings(value:ImageV2Settings){
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 return Object.keys(value).every(key=>['paleAmount','absolutePixelSaturation','scale','inverseOccupation','debugPattern','motifOverrides','repeatMotifs','centerImagePixels','motifFit','motifCrop','motifCopies','motifExtent','motifGrouping','motifTuning','pixelContourTuning','glowTechnique','blackWhiteFlood'].includes(key))&&
  (value.blackWhiteFlood===undefined||typeof value.blackWhiteFlood==='boolean')&&
  (value.glowTechnique===undefined||FIELD_GLOW_TECHNIQUES.some(([id])=>id===value.glowTechnique))&&validPaletteSettings(value);
}

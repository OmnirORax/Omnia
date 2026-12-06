import {activeUiEmissionV4,type UiEmissionV4Settings} from '../properties/uiEmissionV4.ts';
import {activeUiEmission,type UiEmissionSettings} from '../properties/uiEmission.ts';
import {FIELD_GLOW_TECHNIQUES,type FieldGlowTechnique} from '../properties/textGlow.ts';
import {validPaletteSettings,type PaletteSettings} from '../properties/textPalette.ts';

export type ImageV2Settings=Pick<PaletteSettings,'uiEmissionV4'|'uiEmission'|'glowAboveFill'|'diagnosticContrast'|'diagnosticContour'|'diagnosticClassification'|'diagnosticLinear'|'diagnosticNative'|'selectiveContrast'|'selectiveContrastRatio'|'selectiveShadow'|'paleAmount'|'absolutePixelSaturation'|'scale'|'inverseOccupation'|'debugPattern'|'motifOverrides'|'repeatMotifs'|'centerImagePixels'|'motifFit'|'motifCrop'|'motifCopies'|'motifExtent'|'motifGrouping'|'motifTuning'|'pixelContourTuning'>&{glowTechnique?:FieldGlowTechnique;blackWhiteFlood?:boolean};

export const uiEmissionPalette=(emission:UiEmissionSettings):PaletteSettings=>({uiEmission:{...emission,fillGain:1,fillOffset:0,backgroundOffset:0},paleAmount:emission.paleAmount,absolutePixelSaturation:emission.saturation,pixelEndpointFlood:false});
export const uiEmissionV4Palette=(v4:UiEmissionV4Settings):PaletteSettings=>({uiEmissionV4:v4,paleAmount:0,absolutePixelSaturation:v4.saturation,pixelEndpointFlood:false});
export function imageV2Palette(settings:ImageV2Settings={}):PaletteSettings{
 const v4=activeUiEmissionV4(settings);
 if(v4)return uiEmissionV4Palette(v4);
 const emission=activeUiEmission(settings);
 if(emission)return uiEmissionPalette(emission);
 return {
  glowAboveFill:settings.glowAboveFill,
  diagnosticContrast:settings.diagnosticContrast,diagnosticContour:settings.diagnosticContour,diagnosticClassification:settings.diagnosticClassification,diagnosticLinear:settings.diagnosticLinear,diagnosticNative:settings.diagnosticNative,
  selectiveContrast:settings.selectiveContrast,selectiveContrastRatio:settings.selectiveContrastRatio,selectiveShadow:settings.selectiveShadow,
  pixelEndpointFlood:settings.blackWhiteFlood!==false,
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
 const {glowTechnique:_glow,blackWhiteFlood:_flood,...palette}=value;
 return Object.keys(value).every(key=>['uiEmissionV4','uiEmission','glowAboveFill','diagnosticContrast','diagnosticContour','diagnosticClassification','diagnosticLinear','diagnosticNative','selectiveContrast','selectiveContrastRatio','selectiveShadow','paleAmount','absolutePixelSaturation','scale','inverseOccupation','debugPattern','motifOverrides','repeatMotifs','centerImagePixels','motifFit','motifCrop','motifCopies','motifExtent','motifGrouping','motifTuning','pixelContourTuning','glowTechnique','blackWhiteFlood'].includes(key))&&
  (value.blackWhiteFlood===undefined||typeof value.blackWhiteFlood==='boolean')&&
  (value.glowTechnique===undefined||FIELD_GLOW_TECHNIQUES.some(([id])=>id===value.glowTechnique))&&validPaletteSettings(palette);
}

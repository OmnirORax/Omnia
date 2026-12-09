import {DEFAULT_UI_EMISSION,activeUiEmission,activeACGlow,resolveACGlow,acTextureSpread,type UiEmissionSettings,type ACGlowSettings} from '../properties/uiEmission.ts';
import {motifChannelSelected,type MotifColorChannel} from './autoColorChannels.ts';
import {FIELD_GLOW_TECHNIQUES,type FieldGlowTechnique} from '../properties/textGlow.ts';
import {validPaletteSettings,type PaletteSettings,type TextPalette,type MotifGlowSettings} from '../properties/textPalette.ts';
import {paletteRGB} from './palette.ts';

export type ImageV2Settings=Pick<PaletteSettings,'uiEmissionV4'|'uiEmission'|'motifMapping'|'autoMotifColor'|'motifCustomColor'|'motifChannels'|'motifGlow'|'glowAboveFill'|'diagnosticContrast'|'diagnosticContour'|'diagnosticClassification'|'diagnosticLinear'|'diagnosticNative'|'selectiveContrast'|'selectiveContrastRatio'|'selectiveShadow'|'paleAmount'|'absolutePixelSaturation'|'scale'|'inverseOccupation'|'debugPattern'|'motifOverrides'|'repeatMotifs'|'centerImagePixels'|'motifFit'|'motifCrop'|'motifCopies'|'motifExtent'|'motifGrouping'|'motifTuning'|'pixelContourTuning'>&{glowTechnique?:FieldGlowTechnique;blackWhiteFlood?:boolean};

export const uiEmissionPalette=(emission:UiEmissionSettings):PaletteSettings=>({uiEmission:emission,paleAmount:emission.paleAmount,absolutePixelSaturation:emission.saturation,pixelEndpointFlood:false});
/** Classification and selected geometry survive independently of AC settings. */
export function motifSourceSettings(settings:ImageV2Settings={}):PaletteSettings{
 return {
  motifMapping:settings.motifMapping,autoMotifColor:settings.autoMotifColor,motifCustomColor:settings.motifCustomColor,motifChannels:settings.motifChannels,
  scale:settings.scale,inverseOccupation:settings.inverseOccupation,
  motifOverrides:settings.motifOverrides,repeatMotifs:settings.repeatMotifs,centerImagePixels:settings.centerImagePixels,
  motifFit:settings.motifFit,motifCrop:settings.motifCrop,motifCopies:settings.motifCopies,
  motifExtent:settings.motifExtent,motifGrouping:settings.motifGrouping,motifTuning:settings.motifTuning,
 };
}
export function motifMapped(settings:PaletteSettings|undefined,channel:MotifColorChannel){
 return !!settings?.motifMapping&&motifChannelSelected(settings.motifChannels,channel);
}
/** Old workspaces follow AC until the first motif glow edit captures all three values. */
export function motifGlowSettings(settings:PaletteSettings|undefined):MotifGlowSettings{
 if(settings?.motifGlow)return settings.motifGlow;
 const {stops,uniform,spread}=resolveACGlow(settings?.uiEmission?.glow);
 return {stops,uniform,spread};
}
/** Legacy three-value profiles inherit other settings. A complete profile is
 * an independent snapshot, including optional effects that may be absent. */
export function motifGlowProfile(settings:PaletteSettings|undefined,base=resolveACGlow(settings?.uiEmission?.glow)):ACGlowSettings{
 const motif=settings?.motifGlow;
 return motif&&'propagation' in motif?resolveACGlow(motif):motif?{...base,textureSpread:acTextureSpread(base),...motif}:base;
}
export type GlowEditTargets={ordinary:boolean;motif:boolean};
export type GlowEdit=Partial<ACGlowSettings>|((glow:ACGlowSettings)=>Partial<ACGlowSettings>);
export function editGlowProfiles(settings:PaletteSettings|undefined,targets:GlowEditTargets,edit:GlowEdit){
 const ordinary=resolveACGlow(settings?.uiEmission?.glow),motif=motifGlowProfile(settings,ordinary);
 const apply=(glow:ACGlowSettings)=>resolveACGlow({...glow,...(typeof edit==='function'?edit(glow):edit)});
 const next=targets.ordinary?apply(ordinary):ordinary;
 const motifGlow=targets.motif?apply(motif):targets.ordinary&&(settings?.motifMapping||settings?.motifGlow)?motif:settings?.motifGlow;
 return {glow:next,motifGlow};
}
/** Only mapped automatic emission uses the override. */
export function effectiveMotifGlow(settings:PaletteSettings|undefined,channel:'textGlow'|'borderGlow'|'nodeGlow'|'binderGlow',automatic=true){
 const ac=activeACGlow(activeUiEmission(settings));
 return ac&&automatic&&settings?.motifGlow&&motifMapped(settings,channel)?motifGlowProfile(settings,ac):ac;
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
 return {...motifSourceSettings(settings),...uiEmissionPalette(emission),...(settings.motifGlow?{motifGlow:settings.motifGlow}:{})};
}

export function validImageV2Settings(value:ImageV2Settings){
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const {glowTechnique:_glow,blackWhiteFlood:_flood,...palette}=value;
 return Object.keys(value).every(key=>['uiEmissionV4','uiEmission','motifMapping','autoMotifColor','motifCustomColor','motifChannels','motifGlow','glowAboveFill','diagnosticContrast','diagnosticContour','diagnosticClassification','diagnosticLinear','diagnosticNative','selectiveContrast','selectiveContrastRatio','selectiveShadow','paleAmount','absolutePixelSaturation','scale','inverseOccupation','debugPattern','motifOverrides','repeatMotifs','centerImagePixels','motifFit','motifCrop','motifCopies','motifExtent','motifGrouping','motifTuning','pixelContourTuning','glowTechnique','blackWhiteFlood'].includes(key))&&
  (value.blackWhiteFlood===undefined||typeof value.blackWhiteFlood==='boolean')&&
  (value.glowTechnique===undefined||FIELD_GLOW_TECHNIQUES.some(([id])=>id===value.glowTechnique))&&validPaletteSettings(palette);
}

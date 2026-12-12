import {validACInkMaterial,type ACInkMaterial} from './acSourceInk.ts';
import {validInkFilterProfiles,type InkFilterProfiles} from '../scene/inkFilterProfiles.ts';
import {validUiEmissionV4,type UiEmissionV4Settings} from '../core/compatibility/uiEmissionV4.ts';
import {validUiEmission,validACGlow,AC_EDGE_THICKNESS,AC_GLOW_STOPS,AC_GLOW_UNIFORM,AC_GLOW_MAX_SPREAD,type ACGlowSettings,type UiEmissionSettings} from './uiEmission.ts';
import {PALETTE_FAMILIES} from '../scene/palette.ts';
import {MOTIF_COLOR_CHANNELS,MOTIF_GLOW_CHANNELS,PAINT_SOURCES,glowLeafKey,type MotifColorChannel,type GlowLeafKey,type InkLeafKey,validInkLeafKey} from '../scene/autoColorChannels.ts';
import {SELECTIVE_CONTRAST} from './imagePixelContrast.ts';
import {validPixelContourTuning,type PixelContourTuning} from './imagePixelContour.ts';
import {MOTIF_COPY_MODES,MOTIF_EXTENTS,MOTIF_GROUPINGS,validMotifCrop,validMotifTuning,validPixelMotifs,type MotifCopyMode,type MotifCrop,type MotifExtent,type MotifGrouping,type MotifTuning,type PixelMotifs} from './pixelMotifs.ts';
const PALETTE_COLOR_LIMIT=PALETTE_FAMILIES.length;
export const PALETTE_SCALE={min:.01,max:4096,step:.01} as const;
export type MotifGlowSettings=Pick<ACGlowSettings,'stops'|'uniform'|'spread'>|ACGlowSettings;
export type PaintTuning={brightness:number;transparency:number;material?:ACInkMaterial;contourWidth?:number};
export type PaintTunings=Partial<Record<InkLeafKey,PaintTuning>>;
export type GlowLeafProfiles=Partial<Record<GlowLeafKey,ACGlowSettings>>;
export type PaletteSettings={inkFilters?:InkFilterProfiles;paintTuning?:PaintTunings;glowProfiles?:GlowLeafProfiles;motifGlow?:MotifGlowSettings;motifMapping?:boolean;autoMotifColor?:boolean;autoMotifCount?:number;autoMotifMode?:'count'|'percent';autoMotifPercent?:number;excludeNeutralMotifs?:boolean;motifCustomColor?:string;motifChannels?:readonly MotifColorChannel[];uiEmissionV4?:UiEmissionV4Settings;uiEmission?:UiEmissionSettings;glowAboveFill?:boolean;diagnosticContrast?:boolean;diagnosticContour?:boolean;diagnosticClassification?:boolean;diagnosticLinear?:boolean;diagnosticNative?:boolean;selectiveContrast?:boolean;selectiveContrastRatio?:number;selectiveShadow?:number;pixelEndpointFlood?:boolean;pixelContourTuning?:PixelContourTuning;repeatMotifs?:boolean;centerImagePixels?:boolean;motifFit?:boolean;motifCrop?:MotifCrop;motifCopies?:MotifCopyMode;motifExtent?:MotifExtent;motifGrouping?:MotifGrouping;motifTuning?:MotifTuning;paleAmount?:number;debugPattern?:boolean;motifOverrides?:Readonly<Record<string,boolean>>;motifRanks?:readonly number[];inverseOccupation?:boolean;scale?:number;absolutePixelSaturation?:number};
/** A chosen color only participates in the manual motif mode. */
export const activeCustomMotifColor=(p?:PaletteSettings)=>p?.motifMapping&&p.autoMotifColor===false?p.motifCustomColor:undefined;
export type InkFilterColorPalette={colors:readonly string[];pixelSources:readonly string[];weights:readonly number[];inverseOccupation?:boolean};
export type InkFilterColorPalettes=Readonly<Record<string,InkFilterColorPalette>>;
export type TextPalette=PaletteSettings&{version:2;dominantColor?:string;pixelMotifs?:PixelMotifs;inkFilterPalettes?:InkFilterColorPalettes;mode:'text';colors:readonly string[];pixelSources?:readonly string[];weights?:readonly number[];strength?:number};
const settingKeys=['inkFilters','paintTuning','glowProfiles','motifGlow','motifMapping','autoMotifColor','autoMotifCount','autoMotifMode','autoMotifPercent','excludeNeutralMotifs','motifCustomColor','motifChannels','uiEmissionV4','uiEmission','glowAboveFill','diagnosticContrast','diagnosticContour','diagnosticClassification','diagnosticLinear','diagnosticNative','selectiveContrast','selectiveContrastRatio','selectiveShadow','pixelEndpointFlood','pixelContourTuning','repeatMotifs','centerImagePixels','motifFit','motifCrop','motifCopies','motifExtent','motifGrouping','motifTuning','paleAmount','debugPattern','motifOverrides','motifRanks','inverseOccupation','scale','absolutePixelSaturation'];
const derivedKeys=['version','pixelMotifs','inkFilterPalettes','mode','colors','pixelSources','weights','strength','dominantColor'];
export function validPaletteSettings(p:PaletteSettings){return !!p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).every(key=>settingKeys.includes(key))&&validPaletteValues(p);}
export function validMotifGlow(value:unknown):value is MotifGlowSettings{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 if('propagation' in value)return validACGlow(value);
 if(Object.keys(value).length!==3)return false;
 const {stops,uniform,spread}=value as MotifGlowSettings;
 return Number.isFinite(stops)&&stops>=AC_GLOW_STOPS.min&&stops<=AC_GLOW_STOPS.max&&Number.isFinite(uniform)&&uniform>=AC_GLOW_UNIFORM.min&&uniform<=AC_GLOW_UNIFORM.max&&Number.isFinite(spread)&&spread>=0&&spread<=AC_GLOW_MAX_SPREAD;
}
function validPaletteValues(p:PaletteSettings){
 return (p.inkFilters===undefined||validInkFilterProfiles(p.inkFilters))&&(p.paintTuning===undefined||!!p.paintTuning&&typeof p.paintTuning==='object'&&!Array.isArray(p.paintTuning)&&Object.entries(p.paintTuning).every(([key,v])=>validInkLeafKey(key)&&!!v&&typeof v==='object'&&Object.keys(v).every(k=>k==='brightness'||k==='transparency'||k==='material'||k==='contourWidth')&&(v.contourWidth===undefined||key.endsWith(':textContour')&&Number.isFinite(v.contourWidth)&&v.contourWidth>=AC_EDGE_THICKNESS.min&&v.contourWidth<=AC_EDGE_THICKNESS.max)&&(v.material===undefined||validACInkMaterial(v.material))&&Number.isFinite(v.brightness)&&v.brightness>=0&&v.brightness<=2&&Number.isFinite(v.transparency)&&v.transparency>=0&&v.transparency<=1))&&(p.glowProfiles===undefined||!!p.glowProfiles&&typeof p.glowProfiles==='object'&&!Array.isArray(p.glowProfiles)&&Object.entries(p.glowProfiles).every(([key,value])=>PAINT_SOURCES.some(s=>MOTIF_GLOW_CHANNELS.some(c=>glowLeafKey(s,c)===key))&&validACGlow(value)))&&(p.motifGlow===undefined||validMotifGlow(p.motifGlow))&& (p.motifMapping===undefined||typeof p.motifMapping==='boolean')&&(p.autoMotifColor===undefined||typeof p.autoMotifColor==='boolean')&&(p.excludeNeutralMotifs===undefined||typeof p.excludeNeutralMotifs==='boolean')&&
  (p.motifCustomColor===undefined||typeof p.motifCustomColor==='string'&&/^#[0-9a-f]{6}$/i.test(p.motifCustomColor))&&
  (p.motifChannels===undefined||Array.isArray(p.motifChannels)&&p.motifChannels.length<=MOTIF_COLOR_CHANNELS.length&&new Set(p.motifChannels).size===p.motifChannels.length&&p.motifChannels.every(channel=>MOTIF_COLOR_CHANNELS.includes(channel)))&&
  (p.uiEmissionV4===undefined||validUiEmissionV4(p.uiEmissionV4))&&(p.uiEmission===undefined||validUiEmission(p.uiEmission))&&validPixelContourTuning(p.pixelContourTuning)&&
  (p.selectiveShadow===undefined||Number.isFinite(p.selectiveShadow)&&p.selectiveShadow>=0&&p.selectiveShadow<=1)&&
  (p.selectiveContrast===undefined||typeof p.selectiveContrast==='boolean')&&
  (p.selectiveContrastRatio===undefined||Number.isFinite(p.selectiveContrastRatio)&&p.selectiveContrastRatio>=SELECTIVE_CONTRAST.min&&p.selectiveContrastRatio<=SELECTIVE_CONTRAST.max)&&
  (p.pixelEndpointFlood===undefined||typeof p.pixelEndpointFlood==='boolean')&&
  (p.absolutePixelSaturation===undefined||Number.isFinite(p.absolutePixelSaturation)&&p.absolutePixelSaturation>=0&&p.absolutePixelSaturation<=2)&&
  ['glowAboveFill','diagnosticContrast','diagnosticContour','diagnosticClassification','diagnosticLinear','diagnosticNative','motifFit','repeatMotifs','centerImagePixels','debugPattern','inverseOccupation'].every(key=>p[key as 'motifFit']===undefined||typeof p[key as 'motifFit']==='boolean')&&
  (p.motifGrouping===undefined||MOTIF_GROUPINGS.some(([id])=>id===p.motifGrouping))&&validMotifTuning(p.motifTuning)&&
  (p.motifExtent===undefined||MOTIF_EXTENTS.some(([id])=>id===p.motifExtent))&&
  (p.motifCopies===undefined||MOTIF_COPY_MODES.some(([id])=>id===p.motifCopies))&&
  (p.motifCrop===undefined||validMotifCrop(p.motifCrop))&&
  (p.paleAmount===undefined||Number.isFinite(p.paleAmount)&&p.paleAmount>=0&&p.paleAmount<=.99)&&
  (p.autoMotifMode===undefined||p.autoMotifMode==='count'||p.autoMotifMode==='percent')&&
  (p.autoMotifPercent===undefined||Number.isInteger(p.autoMotifPercent)&&p.autoMotifPercent>=1&&p.autoMotifPercent<=100)&&
  (p.autoMotifCount===undefined||Number.isInteger(p.autoMotifCount)&&p.autoMotifCount>=1&&p.autoMotifCount<=PALETTE_COLOR_LIMIT)&&
  (p.motifRanks===undefined||Array.isArray(p.motifRanks)&&p.motifRanks.length>0&&p.motifRanks.length<=PALETTE_FAMILIES.length&&new Set(p.motifRanks).size===p.motifRanks.length&&p.motifRanks.every(n=>Number.isInteger(n)&&n>=1&&n<=PALETTE_FAMILIES.length))&&
  (p.motifOverrides===undefined||!!p.motifOverrides&&typeof p.motifOverrides==='object'&&!Array.isArray(p.motifOverrides)&&Object.entries(p.motifOverrides).length<=PALETTE_FAMILIES.length&&Object.entries(p.motifOverrides).every(([key,value])=>/^(?:h[0-7]|n[0-2])$/.test(key)&&typeof value==='boolean'))&&
  (p.scale===undefined||Number.isFinite(p.scale)&&p.scale>=PALETTE_SCALE.min&&p.scale<=PALETTE_SCALE.max);
}
export function validTextPalette(value:unknown):value is TextPalette{
 const p=value as TextPalette;
 return !!p&&typeof p==='object'&&!Array.isArray(p)&&p.version===2&&p.mode==='text'&&Object.keys(p).every(key=>settingKeys.includes(key)||derivedKeys.includes(key))&&
  (p.dominantColor===undefined||typeof p.dominantColor==='string'&&/^#[0-9a-f]{6}$/i.test(p.dominantColor))&&
  (p.pixelMotifs===undefined||validPixelMotifs(p.pixelMotifs,p.colors?.length??0))&&
  (p.inkFilterPalettes===undefined||!!p.inkFilterPalettes&&typeof p.inkFilterPalettes==='object'&&!Array.isArray(p.inkFilterPalettes)&&Object.entries(p.inkFilterPalettes).every(([id,value])=>/^f[1-9][0-9]*$/.test(id)&&!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>k==='colors'||k==='pixelSources'||k==='weights'||k==='inverseOccupation')&&Array.isArray(value.colors)&&value.colors.length>0&&value.colors.length<=PALETTE_COLOR_LIMIT&&value.colors.every(c=>typeof c==='string'&&/^#[\\da-f]{6}$/i.test(c))&&Array.isArray(value.pixelSources)&&value.pixelSources.length===value.colors.length&&value.pixelSources.every(c=>typeof c==='string'&&/^#[\\da-f]{6}$/i.test(c))&&Array.isArray(value.weights)&&value.weights.length===value.colors.length&&value.weights.every(w=>Number.isFinite(w)&&w>0&&w<=1)&&(value.inverseOccupation===undefined||typeof value.inverseOccupation==='boolean')))&&
  (p.strength===undefined||Number.isFinite(p.strength)&&p.strength>=.01&&p.strength<=1)&&validPaletteValues(p)&&
  Array.isArray(p.colors)&&p.colors.length>0&&p.colors.length<=PALETTE_COLOR_LIMIT&&p.colors.every(c=>typeof c==='string'&&/^#[\da-f]{6}$/i.test(c))&&
  (p.pixelSources===undefined||Array.isArray(p.pixelSources)&&p.pixelSources.length===p.colors.length&&p.pixelSources.every(c=>typeof c==='string'&&/^#[\da-f]{6}$/i.test(c)))&&
  (p.weights===undefined||Array.isArray(p.weights)&&p.weights.length===p.colors.length&&p.weights.every(w=>Number.isFinite(w)&&w>0&&w<=1));
}
export const paletteInk=(p:PaletteSettings)=>Math.min(1-palettePaleAmount(p),(p as TextPalette).strength??1);
export const palettePaleAmount=(p:PaletteSettings)=>p.paleAmount??.75;

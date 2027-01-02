import {motifMapped} from '../scene/imageV2Settings.ts';
import {paletteHex,paletteRGB} from '../scene/palette.ts';
import {AUTO_COLOR_CHANNELS,paintSourceLeaves,validPaintLeafKey,type AutoColorChannel} from '../scene/autoColorChannels.ts';
import {normalizeImageColorRule,normalizeImagePalette} from '../core/compatibility/imageColors.ts';
import {validImageV2Settings} from '../scene/imageV2Settings.ts';
import {validTextPalette,type TextPalette} from './textPalette.ts';
import {RETIRED_TEXT_CHANNELS,retireTextChannels} from './textChannels.ts';
export {retireTextChannels} from './textChannels.ts';
import {TEXT_GLOW_MAX,TEXT_GLOW_SPREAD,type FieldGlowTechnique} from './textGlow.ts';
import {validateNodePaint,type NodePaint} from './nodeVisuals.ts';
import {DEFAULT_TEXT_FONT} from './defaultFont.ts';
import {isImportedFont,importedFontFamily,validateImportedFonts,type ImportedFont} from './importedFont.ts';
import { property } from './pool.ts';
import { translucentOpacity } from './translucency.ts';

/** Native font families reused from V1; presentation never changes authored text. */
export const FONT_OPTIONS = [
  { id:'system',label:'System',family:'system-ui, sans-serif' },
  { id:'sans',label:'Sans serif',family:'Arial, Helvetica, sans-serif' },
  { id:'serif',label:'Serif',family:"Georgia, 'Times New Roman', serif" },
  { id:'mono',label:'Monospace',family:'ui-monospace, SFMono-Regular, Consolas, monospace' },
  { id:'electric',label:'Rubik Glitch',family:"'Rubik Glitch', system-ui, sans-serif" },
] as const;
export type Paint = { color?: string; brightness?:number; brightnessEnabled?:boolean; opacity?:number; glowColor?:string; translucency?: number; glow?: number; glowSpread?:number; font?: string; fontName?:string; fontSize?:number; documentFontSize?:number; boldSizeOffset?:number; palette?:TextPalette; embolden?: number };
export type ResolvedPaint = Paint & { fixedGlow?: boolean; textContour?:boolean; patternSource?:boolean; patternContourSource?:boolean; patternGlowSource?:boolean; fieldPalette?:TextPalette; inactiveFieldPalette?:TextPalette; fieldGlowTechnique?:FieldGlowTechnique };
export type PaintField=Exclude<keyof Paint,'palette'>;
export type Appearance = { importedFonts?:ImportedFont[]; imageColors?:Record<string,import('../scene/autoColors.ts').AutoColorRule>; text?: Paint; background?: Paint; nodes?: NodePaint };
export const color = property({key:'color',label:'Color',kind:'color'});
export const translucency = property({key:'translucency',label:'Translucency',kind:'number',min:0,max:1,step:.01});
export const glowColor=property({key:'glowColor',label:'Glow color',kind:'color'});
export const textGlow=property({key:'glow',label:'Glow',kind:'number',min:0,max:TEXT_GLOW_MAX,step:.01});
export const glowSpread=property({key:'glowSpread',label:'Glow spread',kind:'number',min:TEXT_GLOW_SPREAD.min,max:TEXT_GLOW_SPREAD.max,step:TEXT_GLOW_SPREAD.step});
export const font = property({key:'font',label:'Font',kind:'select',options:FONT_OPTIONS});
export const FONT_SIZE={min:6,max:72,initial:12} as const;
export const fontSizeScale=(paint:Paint={})=>(paint.fontSize??FONT_SIZE.initial)/FONT_SIZE.initial;
export const fontSize=property({key:'fontSize',label:'Font size',kind:'number',min:FONT_SIZE.min,max:FONT_SIZE.max,step:1,unit:'px'});
export const DOCUMENT_FONT_SIZE={...FONT_SIZE,initial:13} as const;
export const documentFontPixels=(paint:Paint={},offset=0)=>Math.max(DOCUMENT_FONT_SIZE.min,Math.min(DOCUMENT_FONT_SIZE.max,(paint.documentFontSize??DOCUMENT_FONT_SIZE.initial)+offset));
export const documentFontScale=(renderedSize:number)=>renderedSize/DOCUMENT_FONT_SIZE.initial;
export const documentFontSize=property({key:'documentFontSize',label:'Document font size',kind:'number',min:DOCUMENT_FONT_SIZE.min,max:DOCUMENT_FONT_SIZE.max,step:1,unit:'px'});
// Preserve older documents saved above the current +5 px slider limit.
const MAX_SAVED_BOLD_OFFSET=6;
export const boldSizeOffset=property({key:'boldSizeOffset',label:'Bold size +',kind:'number',min:0,max:5,step:.01,unit:'px'});
export const embolden = property({key:'embolden',label:'Bold strength',kind:'number',min:0,max:10,step:.25});
export function fontOptions(paint?:Paint,library:readonly ImportedFont[]=[]){
 const options=new Map<string,ImportedFont>([...FONT_OPTIONS,{id:DEFAULT_TEXT_FONT,label:'A Optimus'},...library].map(option=>[option.id,option]));
 if(paint?.font&&isImportedFont(paint.font)&&!options.has(paint.font))options.set(paint.font,{id:paint.font,label:paint.fontName??'Imported font'});
 return [...options.values()];
}
export const visualProperties = (text: boolean,paint?:Paint,library?:readonly ImportedFont[]) => text ? [color,textGlow,glowSpread,glowColor,embolden,boldSizeOffset,{...font,options:fontOptions(paint,library)},fontSize,documentFontSize] : [color,translucency];
export const TEXT_DEFAULTS = {color:'#eeeee8',glow:0,glowSpread:TEXT_GLOW_SPREAD.initial,font:'system',fontSize:FONT_SIZE.initial,documentFontSize:DOCUMENT_FONT_SIZE.initial,embolden:0,boldSizeOffset:0};
export const BACKGROUND_DEFAULTS = {color:'#191c1b',translucency:.04};
export const fontFamily = (id?: string) => (id&&isImportedFont(id)?importedFontFamily(id):FONT_OPTIONS.find(font=>font.id===id)?.family) ?? FONT_OPTIONS[0].family;
export const paintColor = (paint: Paint) => `${paint.color}${Math.round(translucentOpacity(paint.opacity??1,paint.translucency)*255).toString(16).padStart(2,'0')}`;
export function validatePaint(paint: Paint | undefined, text: boolean) {
  if(paint===undefined)return;
  if(!paint || typeof paint!=='object' || Array.isArray(paint) ||
    text&&RETIRED_TEXT_CHANNELS.some(key=>paint[key]!==undefined) ||
    !text&&(paint.glow!==undefined||paint.glowColor!==undefined) ||
    paint.color!==undefined&&!/^#[\da-f]{6}$/i.test(paint.color) || paint.glowColor!==undefined&&!/^#[\da-f]{6}$/i.test(paint.glowColor) ||
    ['opacity','translucency'].some(key=>paint[key as 'glow']!==undefined&&(!Number.isFinite(paint[key as 'glow'])||paint[key as 'glow']!<0||paint[key as 'glow']!>1)) ||
    paint.glow!==undefined&&(!Number.isFinite(paint.glow)||paint.glow<0||paint.glow>TEXT_GLOW_MAX) ||
    paint.glowSpread!==undefined&&(!text||!Number.isFinite(paint.glowSpread)||paint.glowSpread<TEXT_GLOW_SPREAD.min||paint.glowSpread>TEXT_GLOW_SPREAD.max) ||
    paint.brightness!==undefined&&(!Number.isFinite(paint.brightness)||paint.brightness<0||paint.brightness>1) ||
    paint.palette!==undefined&&(!text||!validTextPalette(paint.palette)) ||
    paint.fontSize!==undefined&&(!text||!Number.isInteger(paint.fontSize)||paint.fontSize<FONT_SIZE.min||paint.fontSize>FONT_SIZE.max) ||
    paint.documentFontSize!==undefined&&(!text||!Number.isInteger(paint.documentFontSize)||paint.documentFontSize<DOCUMENT_FONT_SIZE.min||paint.documentFontSize>DOCUMENT_FONT_SIZE.max) ||
    paint.fontName!==undefined&&(!text||typeof paint.fontName!=='string'||!paint.fontName.trim()||paint.fontName.length>160) ||
    paint.font!==undefined&&(!text||!FONT_OPTIONS.some(font=>font.id===paint.font)&&!isImportedFont(paint.font)) ||
    paint.boldSizeOffset!==undefined&&(!text||!Number.isFinite(paint.boldSizeOffset)||paint.boldSizeOffset<0||paint.boldSizeOffset>MAX_SAVED_BOLD_OFFSET) ||
    paint.embolden!==undefined&&(!text||!Number.isFinite(paint.embolden)||paint.embolden<0||paint.embolden>10))throw Error('Invalid visual properties.');
}
export function validateAppearance(value: Appearance | undefined,previous?:Appearance) {
  if(value===undefined)return;
  if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid appearance.');
  if(value.importedFonts!==undefined&&value.importedFonts!==previous?.importedFonts)validateImportedFonts(value.importedFonts);
  if(value.imageColors!==undefined){if(!value.imageColors||typeof value.imageColors!=='object'||Array.isArray(value.imageColors)||Object.keys(value.imageColors).length>1000)throw Error('Invalid image colour rules.');for(const [key,rule]of Object.entries(value.imageColors)){normalizeImageColorRule(rule);if(key.length>200||!rule||rule.imageV2!==undefined&&!validImageV2Settings(rule.imageV2)||typeof rule.enabled!=='boolean'||rule.inherit!==undefined&&typeof rule.inherit!=='boolean'||rule.inactiveManual!==undefined&&(!rule.inactiveManual||typeof rule.inactiveManual!=='object'||Array.isArray(rule.inactiveManual)||Object.entries(rule.inactiveManual).some(([mode,list])=>!['ac','motifs'].includes(mode)||!Array.isArray(list)||list.length>AUTO_COLOR_CHANNELS.length||list.some(channel=>!AUTO_COLOR_CHANNELS.includes(channel as AutoColorChannel))))||rule.acChannels!==undefined&&(!Array.isArray(rule.acChannels)||new Set(rule.acChannels).size!==rule.acChannels.length||rule.acChannels.some(c=>!paintSourceLeaves('ordinary').includes(c)))||rule.paintLocksVersion!==undefined&&rule.paintLocksVersion!==1||rule.paintLocks!==undefined&&(!Array.isArray(rule.paintLocks)||new Set(rule.paintLocks).size!==rule.paintLocks.length||rule.paintLocks.some(c=>!validPaintLeafKey(c)))||!Array.isArray(rule.manual)||rule.manual.length>AUTO_COLOR_CHANNELS.length||rule.manual.some(channel=>!AUTO_COLOR_CHANNELS.includes(channel as AutoColorChannel)))throw Error('Invalid image colour rule.');if(key!=='default'){try{const origin=JSON.parse(key);if(!Number.isFinite(origin.born)||!Array.isArray(origin.at)||origin.at.length!==3||origin.at.some((v:unknown)=>typeof v!=='number'||!Number.isFinite(v)))throw Error();}catch{throw Error('Invalid image colour target.');}}}}
  normalizeImagePalette(value.text);retireTextChannels(value.text);if(value.background){delete value.background.glow;delete value.background.glowColor;}validatePaint(value.text,true);validatePaint(value.background,false);validateNodePaint(value.nodes);
  delete (value as Appearance&{animations?:unknown}).animations;
}

/** The same resolved text ink is used by DOM and world labels; authored colors stay intact. */
export function resolvedTextPaint(paint:Paint={}){const style={...TEXT_DEFAULTS,...paint};retireTextChannels(style);return {...style,glowColor:style.glowColor??style.color};}
export function automaticTextColor(palette:TextPalette|undefined){
 if(palette?.dominantColor&&!motifMapped(palette,'text'))return palette.dominantColor;
 const first=palette?.colors[0],strength=palette?.strength??1;
 return first?paletteHex(paletteRGB(first).map(channel=>255*(1-strength)+channel*strength)):undefined;
}
/** Native text and geometry use a palette color where they cannot sample a field. */
export function renderedTextPaint(paint:ResolvedPaint={},pale=true){
 const resolved=resolvedTextPaint(paint),field=paint.palette??paint.fieldPalette;
 if(field?.version!==2||field.debugPattern)return resolved;
 return {...resolved,color:(pale?automaticTextColor(paint.palette):(motifMapped(paint.palette,'text')?paint.palette?.colors[0]:paint.palette?.dominantColor)??paint.palette?.colors[0])??resolved.color,
  glowColor:(!paint.fixedGlow?((motifMapped(field,'textGlow')?field.colors[0]:field.dominantColor)??field.colors[0]):undefined)??resolved.glowColor};
}

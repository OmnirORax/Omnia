import {acInkMaterial,type ACInkMaterial} from '../properties/acSourceInk.ts';
import {DEFAULT_UI_EMISSION,activeUiEmission,activeACGlow,resolveACGlow,acTextureSpread,acEdgeThickness,type UiEmissionSettings,type ACGlowSettings} from '../properties/uiEmission.ts';
import {motifChannelSelected,glowLeafKey,type GlowLeaf,type GlowLeafKey,type PaintSource,type MotifColorChannel,type InkLeaf,type InkLeafKey} from './autoColorChannels.ts';
import {FIELD_GLOW_TECHNIQUES,type FieldGlowTechnique} from '../properties/textGlow.ts';
import {validPaletteSettings,type PaletteSettings,type TextPalette,type MotifGlowSettings,type GlowLeafProfiles,type PaintTuning,type PaintTunings} from '../properties/textPalette.ts';
import {sameValue} from '../core/equality.ts';
import {resolveInkFilter,resolveInkFilterTuning,editLocalInkFilter,type InkTuning} from './inkFilterProfiles.ts';

export type ImageV2Settings=Pick<PaletteSettings,'inkFilters'|'paintTuning'|'uiEmissionV4'|'uiEmission'|'motifMapping'|'autoMotifColor'|'autoMotifCount'|'autoMotifMode'|'autoMotifPercent'|'excludeNeutralMotifs'|'motifCustomColor'|'motifChannels'|'motifGlow'|'glowProfiles'|'glowAboveFill'|'diagnosticContrast'|'diagnosticContour'|'diagnosticClassification'|'diagnosticLinear'|'diagnosticNative'|'selectiveContrast'|'selectiveContrastRatio'|'selectiveShadow'|'paleAmount'|'absolutePixelSaturation'|'scale'|'inverseOccupation'|'debugPattern'|'motifOverrides'|'motifRanks'|'repeatMotifs'|'centerImagePixels'|'motifFit'|'motifCrop'|'motifCopies'|'motifExtent'|'motifGrouping'|'motifTuning'|'pixelContourTuning'>&{glowTechnique?:FieldGlowTechnique;blackWhiteFlood?:boolean};

export const uiEmissionPalette=(emission:UiEmissionSettings):PaletteSettings=>({uiEmission:emission,paleAmount:emission.paleAmount,absolutePixelSaturation:emission.saturation,pixelEndpointFlood:false});
/** Classification and selected geometry survive independently of AC settings. */
export function motifSourceSettings(settings:ImageV2Settings={}):PaletteSettings{
 return {
  motifMapping:settings.motifMapping,autoMotifColor:settings.autoMotifColor,autoMotifCount:settings.autoMotifCount,autoMotifMode:settings.autoMotifMode,autoMotifPercent:settings.autoMotifPercent,excludeNeutralMotifs:settings.excludeNeutralMotifs,motifCustomColor:settings.motifCustomColor,motifChannels:settings.motifChannels,
  scale:settings.scale,inverseOccupation:settings.inverseOccupation,
  motifOverrides:settings.motifOverrides,motifRanks:settings.motifRanks,repeatMotifs:settings.repeatMotifs,centerImagePixels:settings.centerImagePixels,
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
/** Editing one leaf never mutates its source fallback. */
export function glowLeafProfile(settings:PaletteSettings|undefined,source:PaintSource,leaf:GlowLeaf):ACGlowSettings{
 return settings?.glowProfiles?.[glowLeafKey(source,leaf)]??(source==='motif'?motifGlowProfile(settings):resolveACGlow(settings?.uiEmission?.glow));
}
export function editGlowLeaves(settings:PaletteSettings|undefined,keys:readonly GlowLeafKey[],edit:GlowEdit):GlowLeafProfiles{
 const next={...settings?.glowProfiles},shared:ACGlowSettings[]=[];
 for(const key of new Set(keys)){
  const [source,leaf]=key.split(':') as [PaintSource,GlowLeaf],base=glowLeafProfile(settings,source,leaf);
  const updated=resolveACGlow({...base,...(typeof edit==='function'?edit(base):edit)});
  if(sameValue(updated,base))continue;
  const equivalent=shared.find(g=>sameValue(g,updated));
  next[key]=equivalent??updated;if(!equivalent)shared.push(updated);
 }
 return next;
}
/** Defaults preserve authored appearance; each source and paint leaf retains its own values. */
export const DEFAULT_PAINT_TUNING:Readonly<PaintTuning>=Object.freeze({brightness:1,transparency:0});
function storedPaintLeafTuning(settings:PaletteSettings|undefined,source:PaintSource,leaf:InkLeaf):PaintTuning{
 const value=settings?.paintTuning?.[`${source}:${leaf}`]??DEFAULT_PAINT_TUNING;
 // Old saved 100–200% settings remain readable, but the control now only attenuates.
 return value.brightness>1?{...value,brightness:1}:value;
}
/** Bound components have one material response regardless of their legacy
 * AC/M source route. Unbound components retain their authored snapshots. */
export function paintLeafTuning(settings:PaletteSettings|undefined,source:PaintSource,leaf:InkLeaf):PaintTuning{
 const stored=storedPaintLeafTuning(settings,source,leaf),material=resolveInkFilter(settings?.inkFilters,leaf);
 return material?{...stored,...resolveInkFilterTuning(settings?.inkFilters,leaf),material}:stored;
}
export function effectivePaintTuning(settings:PaletteSettings|undefined,leaf:InkLeaf,automatic=true){
 return automatic?paintLeafTuning(settings,motifMapped(settings,leaf)?'motif':'ordinary',leaf):DEFAULT_PAINT_TUNING;
}
/** Resolve the linked material, or the legacy snapshot/default when unbound. */
export function paintLeafMaterial(settings:PaletteSettings|undefined,source:PaintSource,leaf:InkLeaf):ACInkMaterial{
 return paintLeafTuning(settings,source,leaf).material??acInkMaterial(settings?.uiEmission);
}
export function paintLeafContourWidth(settings:PaletteSettings|undefined,source:PaintSource){
 return paintLeafTuning(settings,source,'textContour').contourWidth??acEdgeThickness(settings?.uiEmission);
}
export function effectiveContourWidth(settings:PaletteSettings|undefined){
 return paintLeafContourWidth(settings,motifMapped(settings,'textContour')?'motif':'ordinary');
}
export function effectiveInkMaterial(settings:PaletteSettings|undefined,leaf:InkLeaf){
 return paintLeafMaterial(settings,motifMapped(settings,leaf)?'motif':'ordinary',leaf);
}
export function editInkMaterials(settings:PaletteSettings|undefined,keys:readonly InkLeafKey[],delta:Partial<ACInkMaterial>):PaintTunings{
 let next=settings?.paintTuning??{};
 for(const key of new Set(keys)){
  const [source,leaf]=key.split(':') as [PaintSource,InkLeaf];
  const material={...storedPaintLeafTuning(settings,source,leaf).material??acInkMaterial(settings?.uiEmission),...delta};
  next=editPaintTuning({...settings,paintTuning:next},[key],{material});
 }
 return next;
}
/** Existing controls edit local differences for linked leaves, never a
 * duplicate AC/M snapshot. Multiple legacy route keys can name the same leaf. */
export function editInkResponses(settings:PaletteSettings|undefined,keys:readonly InkLeafKey[],delta:Partial<ACInkMaterial>):Pick<PaletteSettings,'paintTuning'|'inkFilters'>{
 const inkFilters=settings?.inkFilters,linked:InkLeaf[]=[],legacy:InkLeafKey[]=[];
 for(const key of new Set(keys)){
  const leaf=key.split(':')[1] as InkLeaf;
  if(inkFilters?.components[leaf])linked.push(leaf);else legacy.push(key);
 }
 return {paintTuning:legacy.length?editInkMaterials(settings,legacy,delta):settings?.paintTuning,
  inkFilters:inkFilters&&linked.length?editLocalInkFilter(inkFilters,linked,delta):inkFilters};
}
/** Scalar response edits share the same ownership as material edits. Legacy
 * untouched carriers keep their old authored route snapshots. */
export function editInkTuning(settings:PaletteSettings|undefined,keys:readonly InkLeafKey[],delta:Partial<InkTuning>):Pick<PaletteSettings,'paintTuning'|'inkFilters'>{
 const inkFilters=settings?.inkFilters,linked:InkLeaf[]=[],legacy:InkLeafKey[]=[];
 for(const key of new Set(keys)){
  const leaf=key.split(':')[1] as InkLeaf;
  if(inkFilters?.components[leaf])linked.push(leaf);else legacy.push(key);
 }
 return {paintTuning:legacy.length?editPaintTuning(settings,legacy,delta):settings?.paintTuning,
  inkFilters:inkFilters&&linked.length?editLocalInkFilter(inkFilters,linked,delta):inkFilters};
}
export function editPaintTuning(settings:PaletteSettings|undefined,keys:readonly InkLeafKey[],delta:Partial<PaintTuning>):PaintTunings{
 const next={...settings?.paintTuning};
 for(const key of new Set(keys)){
  const [source,leaf]=key.split(':') as [PaintSource,InkLeaf];
  const value={...storedPaintLeafTuning(settings,source,leaf),...delta};
  value.brightness=Math.max(0,Math.min(1,value.brightness));
  if(sameValue(value,DEFAULT_PAINT_TUNING))delete next[key];else next[key]=value;
 }
 return next;
}
/** An automatic surface owns opacity; native alpha is only its discovery gate. */
export function automaticSurfaceAlpha(nativeAlpha:number,tuning:PaintTuning){
 return nativeAlpha>0?1-tuning.transparency:0;
}
/** Only mapped automatic emission uses the override. */
export function effectiveMotifGlow(settings:PaletteSettings|undefined,channel:'textGlow'|GlowLeaf,automatic=true){
 const ac=activeACGlow(activeUiEmission(settings));
 if(!ac||!automatic)return ac;
 const leaf=channel==='textGlow'?'glyphGlow':channel,source=motifMapped(settings,channel)?'motif':'ordinary';
 return glowLeafProfile(settings,source,leaf);
}
export function imageV2Palette(settings:ImageV2Settings={}):PaletteSettings{
 const emission={...DEFAULT_UI_EMISSION,...settings.uiEmission,enabled:true};
 return {...motifSourceSettings(settings),...uiEmissionPalette(emission),...(settings.inkFilters?{inkFilters:settings.inkFilters}:{}),...(settings.paintTuning?{paintTuning:settings.paintTuning}:{}),...(settings.motifGlow?{motifGlow:settings.motifGlow}:{}),...(settings.glowProfiles?{glowProfiles:settings.glowProfiles}:{})};
}

export function validImageV2Settings(value:ImageV2Settings){
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const {glowTechnique:_glow,blackWhiteFlood:_flood,...palette}=value;
 return Object.keys(value).every(key=>['inkFilters','paintTuning','uiEmissionV4','uiEmission','motifMapping','autoMotifColor','autoMotifCount','autoMotifMode','autoMotifPercent','excludeNeutralMotifs','motifCustomColor','motifChannels','motifGlow','glowProfiles','glowAboveFill','diagnosticContrast','diagnosticContour','diagnosticClassification','diagnosticLinear','diagnosticNative','selectiveContrast','selectiveContrastRatio','selectiveShadow','paleAmount','absolutePixelSaturation','scale','inverseOccupation','debugPattern','motifOverrides','motifRanks','repeatMotifs','centerImagePixels','motifFit','motifCrop','motifCopies','motifExtent','motifGrouping','motifTuning','pixelContourTuning','glowTechnique','blackWhiteFlood'].includes(key))&&
  (value.blackWhiteFlood===undefined||typeof value.blackWhiteFlood==='boolean')&&
  (value.glowTechnique===undefined||FIELD_GLOW_TECHNIQUES.some(([id])=>id===value.glowTechnique))&&validPaletteSettings(palette);
}

/** A consumer compares its resolved paint, not the editor's complete saved
 * profile collection. Source classification and common field settings stay
 * intact; unrelated profile edits do not invalidate this consumer. */
export function paintConsumerInputs(palette:TextPalette|undefined,ink:readonly InkLeaf[],glow:readonly GlowLeaf[]){
 if(!palette)return;
 const {inkFilters:_filters,paintTuning:_ink,glowProfiles:_glow,motifGlow:_motif,...common}=palette;
 return [common,ink.map(leaf=>effectivePaintTuning(palette,leaf)),glow.map(leaf=>effectiveMotifGlow(palette,leaf))] as const;
}

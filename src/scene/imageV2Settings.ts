import {acInkMaterial,type ACInkMaterial} from '../properties/acSourceInk.ts';
import {DEFAULT_UI_EMISSION,activeUiEmission,activeACGlow,resolveACGlow,acTextureSpread,acEdgeThickness,type UiEmissionSettings,type ACGlowSettings} from '../properties/uiEmission.ts';
import {motifChannelSelected,glowLeafKey,type GlowLeaf,type GlowLeafKey,type PaintSource,type MotifColorChannel,type InkLeaf,type InkLeafKey} from './autoColorChannels.ts';
import {FIELD_GLOW_TECHNIQUES,type FieldGlowTechnique} from '../properties/textGlow.ts';
import {validPaletteSettings,type PaletteSettings,type TextPalette,type MotifGlowSettings,type GlowLeafProfiles,type PaintTuning,type PaintTunings} from '../properties/textPalette.ts';
import {sameValue} from '../core/equality.ts';
import {resolveInkFilter,resolveInkFilterTuning,editLocalInkFilter,INK_TUNING_DOFS,supportsInkTuning,type InkTuning,type InkTuningKey,type InkFilterEdit} from './inkFilterProfiles.ts';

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
 return settings?.glowProfiles?.[leaf]??settings?.glowProfiles?.[glowLeafKey(source,leaf)]??(source==='motif'?motifGlowProfile(settings):resolveACGlow(settings?.uiEmission?.glow));
}
export function editGlowLeaves(settings:PaletteSettings|undefined,keys:readonly GlowLeafKey[],edit:GlowEdit):GlowLeafProfiles{
 const next={...settings?.glowProfiles},shared:ACGlowSettings[]=[],edited=new Set<GlowLeaf|GlowLeafKey>();
 for(const key of new Set(keys)){
  const [source,leaf]=key.split(':') as [PaintSource,GlowLeaf],base=glowLeafProfile(settings,source,leaf);
  const owner=settings?.glowProfiles?.[leaf]?leaf:key;
  if(edited.has(owner))continue;edited.add(owner);
  const updated=resolveACGlow({...base,...(typeof edit==='function'?edit(base):edit)});
  if(sameValue(updated,base))continue;
  const equivalent=shared.find(g=>sameValue(g,updated));
  next[owner]=equivalent??updated;if(!equivalent)shared.push(updated);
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
/** Capture existing carrier values, not renderer state or an extra config.
 * The same sparse format can also represent a selected DOF subset. */
export function captureInkResponse(settings:PaletteSettings|undefined,source:PaintSource,leaf:InkLeaf,keys?:readonly (keyof InkFilterEdit)[]):InkFilterEdit{
 const tuning=paintLeafTuning(settings,source,leaf),material=paintLeafMaterial(settings,source,leaf);
 const config:InkFilterEdit={...material,brightness:tuning.brightness,transparency:tuning.transparency};
 if(supportsInkTuning(leaf,'contourWidth'))config.contourWidth=paintLeafContourWidth(settings,source);
 if(!keys)return config;
 return Object.fromEntries(Object.entries(config).filter(([key])=>keys.includes(key as keyof InkFilterEdit))) as InkFilterEdit;
}
/** One edit route for every ink DOF. Only the legacy storage adapter splits
 * the flat config into its historical material and scalar representations. */
export function editInkResponses(settings:PaletteSettings|undefined,keys:readonly InkLeafKey[],delta:InkFilterEdit):Pick<PaletteSettings,'paintTuning'|'inkFilters'>{
 const inkFilters=settings?.inkFilters,linked:InkLeaf[]=[],legacy:InkLeafKey[]=[];
 for(const key of new Set(keys)){
  const leaf=key.split(':')[1] as InkLeaf;
  if(inkFilters?.components[leaf])linked.push(leaf);else legacy.push(key);
 }
 let paintTuning=settings?.paintTuning;
 if(legacy.length){
  const material:Partial<ACInkMaterial>={},scalar:Partial<InkTuning>={};
  for(const [key,value] of Object.entries(delta)){
   if(Object.hasOwn(INK_TUNING_DOFS,key))Object.assign(scalar,{[key]:value});
   else Object.assign(material,{[key]:value});
  }
  if(Object.keys(material).length)paintTuning=editInkMaterials(settings,legacy,material);
  for(const key of legacy){
   const leaf=key.split(':')[1] as InkLeaf;
   const projected=Object.fromEntries(Object.entries(scalar).filter(([k])=>supportsInkTuning(leaf,k as InkTuningKey))) as Partial<InkTuning>;
   if(Object.keys(projected).length)paintTuning=editPaintTuning({...settings,paintTuning},[key],projected);
  }
 }
 return {paintTuning,inkFilters:inkFilters&&linked.length?editLocalInkFilter(inkFilters,linked,delta):inkFilters};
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

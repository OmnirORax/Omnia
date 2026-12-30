import {acInkMaterial,type ACInkMaterial} from '../properties/acSourceInk.ts';
import {DEFAULT_UI_EMISSION,activeUiEmission,activeACGlow,resolveACGlow,acTextureSpread,acEdgeThickness,AC_HUE_SHIFT,AC_RAW_HUE_STRENGTH,acRawHueStrength,acTextEmissionEnabled,acTextureGlowEnabled,acGlowNeutralFilter,acRotateHueRGB,uiVisibleChromatic,type UiEmissionSettings,type ACGlowSettings,type ACGlowRenderSettings} from '../properties/uiEmission.ts';
import {motifChannelSelected,glowLeafKey,isNativePaintLeaf,type GlowLeaf,type PaintLeaf,type GlowLeafKey,type PaintSource,type MotifColorChannel,type InkLeaf,type InkLeafKey} from './autoColorChannels.ts';
import {FIELD_GLOW_TECHNIQUES,type FieldGlowTechnique} from '../properties/textGlow.ts';
import {validPaletteSettings,type PaletteSettings,type TextPalette,type MotifGlowSettings,type GlowLeafProfiles,type PaintTuning,type PaintTunings} from '../properties/textPalette.ts';
import {paletteRGB,paletteHex} from './palette.ts';
import {sameValue} from '../core/equality.ts';
import {resolveInkFilter,resolveInkFilterTuning,resolveGlowFilterTuning,glowTuningEdit,editLocalInkFilter,captureInkConfig,supportsInkTuning,supportsGlowDof,type GlowValueKey,type GlowTuningKey,type InkFilterEdit,type InkFilterProfiles} from './inkFilterProfiles.ts';

export type ImageV2Settings=Pick<PaletteSettings,'inkFilters'|'paintTuning'|'uiEmissionV4'|'uiEmission'|'motifMapping'|'autoMotifColor'|'autoMotifCount'|'autoMotifMode'|'autoMotifPercent'|'excludeNeutralMotifs'|'motifCustomColor'|'motifChannels'|'motifGlow'|'glowProfiles'|'glowAboveFill'|'diagnosticContrast'|'diagnosticContour'|'diagnosticClassification'|'diagnosticLinear'|'diagnosticNative'|'selectiveContrast'|'selectiveContrastRatio'|'selectiveShadow'|'paleAmount'|'absolutePixelSaturation'|'scale'|'inverseOccupation'|'debugPattern'|'motifOverrides'|'motifRanks'|'repeatMotifs'|'centerImagePixels'|'motifFit'|'motifCrop'|'motifCopies'|'motifExtent'|'motifGrouping'|'motifTuning'|'pixelContourTuning'|'pixelCorrectionSmoothness'>&{glowTechnique?:FieldGlowTechnique;blackWhiteFlood?:boolean};

export const uiEmissionPalette=(emission:UiEmissionSettings):PaletteSettings=>({uiEmission:emission,paleAmount:emission.paleAmount,absolutePixelSaturation:emission.saturation,pixelEndpointFlood:false});
/** Classification and selected geometry survive independently of AC settings. */
export function motifSourceSettings(settings:ImageV2Settings={}):PaletteSettings{
 return {
  motifMapping:settings.motifMapping,autoMotifColor:settings.autoMotifColor,autoMotifCount:settings.autoMotifCount,autoMotifMode:settings.autoMotifMode,autoMotifPercent:settings.autoMotifPercent,excludeNeutralMotifs:settings.excludeNeutralMotifs,motifCustomColor:settings.motifCustomColor,motifChannels:settings.motifChannels,
  scale:settings.scale,inverseOccupation:settings.inverseOccupation,
  motifOverrides:settings.motifOverrides,motifRanks:settings.motifRanks,repeatMotifs:settings.repeatMotifs,centerImagePixels:settings.centerImagePixels,
  motifFit:settings.motifFit,motifCrop:settings.motifCrop,motifCopies:settings.motifCopies,
  motifExtent:settings.motifExtent,motifGrouping:settings.motifGrouping,motifTuning:settings.motifTuning,pixelCorrectionSmoothness:settings.pixelCorrectionSmoothness,
 };
}
/** Legacy workspace source flags are read-only compatibility; AC edits use canonical carrier DOFs. */
export function motifMapped(settings:PaletteSettings|undefined,channel:MotifColorChannel|PaintLeaf){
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
/** Source-specific profiles are a legacy read fallback. New edits own the carrier. */
function storedGlowLeafProfile(settings:PaletteSettings|undefined,source:PaintSource,leaf:GlowLeaf):ACGlowSettings{
 return settings?.glowProfiles?.[leaf]??settings?.glowProfiles?.[glowLeafKey(source,leaf)]??(isNativePaintLeaf(leaf)?resolveACGlow():source==='motif'?motifGlowProfile(settings):resolveACGlow(settings?.uiEmission?.glow));
}
export function glowLeafProfile(settings:PaletteSettings|undefined,source:PaintSource,leaf:GlowLeaf):ACGlowSettings{
 const base=storedGlowLeafProfile(settings,source,leaf),tuning=resolveGlowFilterTuning(settings?.inkFilters,leaf);
 return tuning?{...base,...tuning}:base;
}
/** Capture effective authored DOFs, including inherited defaults, not raw
 * optional fields or unsupported carrier settings. Also accepts sparse boundaries. */
export function captureGlowResponse(settings:PaletteSettings|undefined,source:PaintSource,leaf:GlowLeaf,keys?:readonly (keyof InkFilterEdit)[]):InkFilterEdit{
 const g=glowLeafProfile(settings,source,leaf);
 const config=glowTuningEdit({...g,sourceMode:g.sourceMode??'rgb',rawHueStrength:g.rawHueStrength??AC_RAW_HUE_STRENGTH.initial,hueShift:g.hueShift??AC_HUE_SHIFT.initial,hueShiftReverse:!!g.hueShiftReverse,
  textEmissionEnabled:acTextEmissionEnabled(g),textureGlowEnabled:acTextureGlowEnabled(g),textureSpread:acTextureSpread(g),
  patternIntensityCoupled:!!g.patternIntensityCoupled,textAccumulationLimit:g.textAccumulationLimit??null,patternAccumulationLimit:g.patternAccumulationLimit??null,
  neutralFilter:acGlowNeutralFilter(settings?.uiEmission,g)});
 return Object.fromEntries(Object.entries(config).filter(([key])=>supportsGlowDof(leaf,key as GlowValueKey|GlowTuningKey)&&(!keys||keys.includes(key as keyof InkFilterEdit)))) as InkFilterEdit;
}
/** Shared emitter DOFs use one resolver; renderer-only controls stay carrier-local. */
export function editGlowResponses(settings:PaletteSettings|undefined,keys:readonly GlowLeafKey[],edit:GlowEdit){
 let filters=settings?.inkFilters,profiles=settings?.glowProfiles;
 for(const leaf of new Set(keys.map(key=>key.split(':')[1] as GlowLeaf))){
  const source=motifMapped(settings,leaf)?'motif':'ordinary';
  const currentSettings:PaletteSettings={...settings,...(filters?{inkFilters:filters}:{}),...(profiles?{glowProfiles:profiles}:{})};
  const base=glowLeafProfile(currentSettings,source,leaf),patch=typeof edit==='function'?edit(base):edit;
  const dofs=glowTuningEdit(patch,base),coreKeys=['coreLock','coreIndependent','coreStops','coreUniform','coreLevel','coreProtected'];
  const supportedDofs=Object.fromEntries(Object.entries(dofs).filter(([key])=>supportsGlowDof(leaf,key as GlowValueKey|GlowTuningKey))) as InkFilterEdit;
  const currentConfig=captureGlowResponse(currentSettings,source,leaf);
  const changedDofs=Object.fromEntries(Object.entries(supportedDofs).filter(([key,value])=>!sameValue(currentConfig[key as keyof InkFilterEdit],value))) as InkFilterEdit;
  if(Object.keys(changedDofs).length){
   // First edit captures the effective legacy response into the same local
   // carrier config used by ink. Later edits touch only the selected DOFs.
   const before:InkFilterProfiles=filters??{shared:{},components:{}};
   if(!before.components[leaf])
    filters={...before,components:{...before.components,[leaf]:{local:captureInkConfig(leaf,currentConfig)}}};
   else filters=before;
   filters=editLocalInkFilter(filters,[leaf],changedDofs);
  }
  // Non-DOF renderer controls retain their historical carrier-local storage.
  const other=Object.fromEntries(Object.entries(patch).filter(([key])=>!Object.hasOwn(dofs,key)&&!coreKeys.includes(key as typeof coreKeys[number])));
  if(!isNativePaintLeaf(leaf)&&Object.keys(other).length){
   const raw=storedGlowLeafProfile(currentSettings,source,leaf),updated=resolveACGlow({...raw,...other});
   if(!sameValue(updated,raw))profiles={...profiles,[leaf]:updated};
  }
 }
 return {profiles,filters};
}
export function editGlowLeaves(settings:PaletteSettings|undefined,keys:readonly GlowLeafKey[],edit:GlowEdit):GlowLeafProfiles{
 const next={...settings?.glowProfiles},shared:ACGlowSettings[]=[];
 for(const leaf of new Set(keys.map(key=>key.split(':')[1] as GlowLeaf))){
  const base=glowLeafProfile(settings,motifMapped(settings,leaf)?'motif':'ordinary',leaf);
  const updated=resolveACGlow({...base,...(typeof edit==='function'?edit(base):edit)});
  if(sameValue(updated,base))continue;
  const equivalent=shared.find(g=>sameValue(g,updated));
  next[leaf]=equivalent??updated;if(!equivalent)shared.push(updated);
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
 if(!automatic)return DEFAULT_PAINT_TUNING;
 const tuning=paintLeafTuning(settings,motifMapped(settings,leaf)?'motif':'ordinary',leaf),material=tuning.material;
 if((leaf==='background'||leaf==='border')&&material?.color&&!material.backgroundAutoColor)return {...tuning,material:{...material,bwCutoff:0,neutralBlackOnly:false,edgeExcludeBW:false}};
 return tuning;
}
/** Resolve the linked material, or the legacy snapshot/default when unbound. */
export function paintLeafMaterial(settings:PaletteSettings|undefined,source:PaintSource,leaf:InkLeaf):ACInkMaterial{
 const material=paintLeafTuning(settings,source,leaf).material;
 return material?{...material,color:material.color??null,adaptiveContrastRestore:material.adaptiveContrastRestore??false,adaptiveContrastThreshold:material.adaptiveContrastThreshold??.5}:acInkMaterial(isNativePaintLeaf(leaf)?undefined:settings?.uiEmission);
}
/** Match AC's brightness/chroma classifier, not the motif family's fixed label.
 * A zero B/W setting uses a stronger default for this whole-window selection. */
export const BACKGROUND_AUTO_BW_DEFAULT=.25;
export function backgroundPaletteColor(palette:TextPalette|undefined,excludeNeutral=false,bwCutoff=0){
 const dominant=palette?.dominantColor??palette?.colors[0];
 if(!excludeNeutral||!palette)return dominant;
 const threshold=bwCutoff||BACKGROUND_AUTO_BW_DEFAULT;
 const eligible=(color:string|undefined):color is string=>!!color&&uiVisibleChromatic(paletteRGB(color).map(v=>v/255),threshold);
 if(palette.backgroundColorCandidates)return palette.backgroundColorCandidates.find(eligible);
 // Old caches have only the dominant and the selected swatches. Until the
 // source is reanalysed, apply the same classifier to those ranked candidates.
 if(eligible(dominant))return dominant;
 if(eligible(palette.dominantChromaticColor))return palette.dominantChromaticColor;
 const colors=palette.pixelSources??palette.colors;
 let color:string|undefined,weight=-1;
 for(const [index,candidate] of colors.entries()){
  const w=palette.weights?.[index]??1;
  if(w>weight&&eligible(candidate)){color=candidate;weight=w;}
 }
 return color;
}
/** Filter the original wallpaper swatches before extracting pure HSV hue
 * (100% saturation and value). A neutral source has no hue to reconstruct. */
export function backgroundMaterialColor(palette:TextPalette|undefined,material:Pick<ACInkMaterial,'color'|'backgroundAutoColor'|'backgroundAutoExcludeNeutral'|'bwCutoff'|'backgroundRawHue'>){
 const color=(material.backgroundAutoColor?backgroundPaletteColor(palette,material.backgroundAutoExcludeNeutral,material.bwCutoff):undefined)??material.color;
 if(!color||!material.backgroundRawHue)return color;
 const rgb=paletteRGB(color),lo=Math.min(...rgb),span=Math.max(...rgb)-lo;
 return span?paletteHex(rgb.map(v=>(v-lo)*255/span)):color;
}
/** An explicit picker edit takes ownership from Auto in the same transaction. */
export function carrierPickerColorEdit(color:string,autoBackground:boolean):Partial<ACInkMaterial>{
 return autoBackground?{color,backgroundAutoColor:false}:{color};
}
/** A background can use a solid wallpaper-derived or authored picker color.
 * Apply Raw hue at the presentation boundary without overwriting manual input. */
export function backgroundInkMaterial(palette:TextPalette|undefined):ACInkMaterial|undefined{
 const material=effectivePaintTuning(palette,'background').material;
 if(!material)return material;
 const color=backgroundMaterialColor(palette,material);
 return color&&color!==material.color?{...material,color}:material;
}
/** Native window contour glow shares WB's selected color and offset.
 * Its explicit Raw hue source overrides saturation and value, not hue. */
export function nativeWindowContourColor(palette:TextPalette|undefined,glow:ACGlowSettings){
 const material=backgroundInkMaterial(palette);
 if(!material?.color)return;
 const strength=acRawHueStrength(glow),rgb=paletteRGB(material.color).map(v=>v/255);
 if(!strength)return acRotateHueRGB(rgb,material.edgeHueGap);
 const color=backgroundMaterialColor(palette,{color:material.color,backgroundAutoColor:false,backgroundRawHue:true,bwCutoff:0});
 if(!color)return;
 const hue=paletteRGB(color).map(v=>v/255);
 return acRotateHueRGB(strength===1?hue:rgb.map((v,i)=>v+(hue[i]-v)*strength),material.edgeHueGap);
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
 if(leaf==='background'){
  config.backgroundAutoColor=material.backgroundAutoColor??false;
  config.backgroundAutoExcludeNeutral=material.backgroundAutoExcludeNeutral??false;
  config.backgroundRawHue=material.backgroundRawHue??false;
  config.backgroundHueCouple=material.backgroundHueCouple??false;
 }else{delete config.backgroundAutoColor;delete config.backgroundAutoExcludeNeutral;delete config.backgroundRawHue;delete config.backgroundHueCouple;}
 if(supportsInkTuning(leaf,'contourWidth'))config.contourWidth=paintLeafContourWidth(settings,source);
 if(!keys)return config;
 return Object.fromEntries(Object.entries(config).filter(([key])=>keys.includes(key as keyof InkFilterEdit))) as InkFilterEdit;
}
/** New edits use one carrier-owned configuration. On the first actual edit,
 * capture the currently effective legacy values, then edit the same local
 * delta as every linked carrier. Retain historical route snapshots for reads
 * and recovery, but never create another material snapshot per source. */
export function editInkResponses(settings:PaletteSettings|undefined,keys:readonly InkLeafKey[],delta:InkFilterEdit):Pick<PaletteSettings,'paintTuning'|'inkFilters'>{
 let profiles=settings?.inkFilters;
 for(const leaf of new Set(keys.map(key=>key.split(':')[1] as InkLeaf))){
  const source=motifMapped(settings,leaf)?'motif':'ordinary';
  const base=captureInkResponse({...settings,inkFilters:profiles},source,leaf);
  const projected=Object.fromEntries(Object.entries(delta).filter(([key,value])=>
   value!==undefined&&(Object.hasOwn(base,key)||key==='textColorLimit'&&(leaf==='text'||leaf==='sliderText'))
  )) as InkFilterEdit;
  if(!Object.entries(projected).some(([key,value])=>!sameValue(base[key as keyof InkFilterEdit],value)))continue;
  if(!profiles?.components[leaf]){
   const before:InkFilterProfiles=profiles??{shared:{},components:{}};
   profiles={...before,components:{...before.components,[leaf]:{local:captureInkConfig(leaf,base)}}};
  }
  profiles=editLocalInkFilter(profiles,[leaf],projected);
 }
 return {paintTuning:settings?.paintTuning,inkFilters:profiles};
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
/** Window edges and their emitted halo share the material's hue offset.
 * Supply it to the existing glow source rotation without changing authored DOFs. */
export function windowContourRenderGlow(settings:PaletteSettings|undefined,glow:ACGlowSettings):ACGlowRenderSettings{
 const wb=effectiveInkMaterial(settings,'background');
 const offset=windowContourUsesNativeShadow(settings,true)?wb.edgeHueGap:effectiveInkMaterial(settings,'border').edgeHueGap+(wb.backgroundHueCouple?wb.edgeHueGap:0);
 return offset?{...glow,renderHueOffset:offset}:glow;
}
/** Existing presets without a mode retain the native outer shadow. */
export function windowContourClipMode(settings:PaletteSettings|undefined,automatic:boolean){
 if(!automatic)return;
 const glow=effectiveMotifGlow(settings,'borderGlow');
 return glow?.clipInterior?(glow.clipInteriorMode??'native'):undefined;
}
export function windowContourUsesNativeShadow(settings:PaletteSettings|undefined,automatic:boolean){
 return windowContourClipMode(settings,automatic)==='native';
}
export function imageV2Palette(settings:ImageV2Settings={}):PaletteSettings{
 const emission={...DEFAULT_UI_EMISSION,...settings.uiEmission,enabled:true};
 return {...motifSourceSettings(settings),...uiEmissionPalette(emission),...(settings.inkFilters?{inkFilters:settings.inkFilters}:{}),...(settings.paintTuning?{paintTuning:settings.paintTuning}:{}),...(settings.motifGlow?{motifGlow:settings.motifGlow}:{}),...(settings.glowProfiles?{glowProfiles:settings.glowProfiles}:{})};
}

export function validImageV2Settings(value:ImageV2Settings){
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const {glowTechnique:_glow,blackWhiteFlood:_flood,...palette}=value;
 return Object.keys(value).every(key=>['inkFilters','paintTuning','uiEmissionV4','uiEmission','motifMapping','autoMotifColor','autoMotifCount','autoMotifMode','autoMotifPercent','excludeNeutralMotifs','motifCustomColor','motifChannels','motifGlow','glowProfiles','glowAboveFill','diagnosticContrast','diagnosticContour','diagnosticClassification','diagnosticLinear','diagnosticNative','selectiveContrast','selectiveContrastRatio','selectiveShadow','paleAmount','absolutePixelSaturation','scale','inverseOccupation','debugPattern','motifOverrides','motifRanks','repeatMotifs','centerImagePixels','motifFit','motifCrop','motifCopies','motifExtent','motifGrouping','motifTuning','pixelContourTuning','pixelCorrectionSmoothness','glowTechnique','blackWhiteFlood'].includes(key))&&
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

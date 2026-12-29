import {acInkMaterial,type ACInkMaterial} from '../properties/acSourceInk.ts';
import {sameValue} from '../core/equality.ts';
import {AC_GLOW_STOPS,AC_GLOW_UNIFORM,DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW,AC_HUE_SHIFT,AC_RAW_HUE_STRENGTH,AC_EDGE_THICKNESS,acEdgeThickness,acTextThicknessDelta,acGlowNeutralFilter,type ACGlowNeutralFilter,resolveACGlow,resolveUiEmissionBackground,type ACGlowSettings,type UiEmissionSettings} from '../properties/uiEmission.ts';
import {autoColorKey,paintKeyParts,unlockedPaintKeys,unlockedPaintCarrierKeys,paintLeafActive,paintCarrierLocked} from './autoColors.ts';
import {isGlowLeaf,isInkLeaf,type InkLeafKey,type InkLeaf,type PaintLeaf,type PaintLeafKey,type GlowLeafKey,type GlowLeaf,type PaintSource} from './autoColorChannels.ts';
import {editGlowResponses,glowLeafProfile,motifMapped,paintLeafTuning,paintLeafMaterial,paintLeafContourWidth,editPaintTuning,editInkResponses,captureInkResponse,captureGlowResponse,type GlowEdit} from './imageV2Settings.ts';
import {locate,type World,type Origin} from '../core/model.ts';
import {paintPreview} from '../core/appearance.ts';
import type {GlowLeafProfiles,PaintTunings} from '../properties/textPalette.ts';
import {editSharedInkFilter,linkInkFilter,coupleInkFilter,unlinkInkFilter,resolveInkFilterTuning,libraryInkId,type InkFilterProfiles,type InkFilterEdit} from './inkFilterProfiles.ts';

import {resolvedInkSettings,resolveLibraryInkFilters,authoredInkFilters,availableInkFilters,editLibraryInkPreset,inkPresetConsumers} from './presetInkLibrary.ts';

export const intensityModes=['proportional','uniform'] as const;
export type IntensityMode=typeof intensityModes[number];
export function intensityDomain(mode:IntensityMode){
 const uniform=mode==='uniform',r=uniform?AC_GLOW_UNIFORM:AC_GLOW_STOPS;
 return {min:r.min,max:uniform?r.max:18,step:r.step,integer:false,
  read:(g:ACGlowSettings)=>uniform?g.uniform:g.stops,
  delta:(n:number):Partial<ACGlowSettings>=>uniform?{uniform:n}:{stops:n},
  format:(n:number)=>String(Number(n.toPrecision(12))),
 };
}
export function acEditableGlowKeys(world:World,origin?:Origin){
 return unlockedPaintKeys(world.appearance?.imageColors?.[autoColorKey(origin)]).filter((k):k is GlowLeafKey=>isGlowLeaf(paintKeyParts(k)[1]));
}
export function acEditableGlowCarrierKeys(world:World,origin?:Origin){
 return unlockedPaintCarrierKeys(world.appearance?.imageColors?.[autoColorKey(origin)]).filter((k):k is GlowLeafKey=>isGlowLeaf(paintKeyParts(k)[1]));
}
/** Material edits only address consumers that evaluate the saved profile.
 * Never write a global fallback in response to a local editing selection. */
export function acEditableMaterialKeys(world:World,origin?:Origin){
 return unlockedPaintKeys(world.appearance?.imageColors?.[autoColorKey(origin)]).filter((k):k is InkLeafKey=>isInkLeaf(paintKeyParts(k)[1]));
}
export function acEditableMaterialCarrierKeys(world:World,origin?:Origin){
 return unlockedPaintCarrierKeys(world.appearance?.imageColors?.[autoColorKey(origin)]).filter((k):k is InkLeafKey=>isInkLeaf(paintKeyParts(k)[1]));
}
/** Only emitters that consume this filter are editable here. */
export function acEditableNeutralGlowKeys(world:World,origin?:Origin){
 return acEditableGlowKeys(world,origin).filter(k=>['glyphGlow','borderGlow','buttonBorderGlow'].includes(paintKeyParts(k)[1]));
}
export function acEditableNeutralGlowCarrierKeys(world:World,origin?:Origin){
 return acEditableGlowCarrierKeys(world,origin).filter(k=>['glyphGlow','borderGlow','buttonBorderGlow'].includes(paintKeyParts(k)[1]));
}
/** One undoable operation across selected ink and emission, not a global edit. */
export function acEditNeutralWorld(world:World,origin:Origin|undefined,delta:Partial<ACGlowNeutralFilter>){
 const previous=resolvedInkSettings(world,world.appearance?.imageColors?.[autoColorKey(origin)]?.imageV2);
 if(!previous)return world;
 const glow=acEditableNeutralGlowCarrierKeys(world,origin),ink=acEditableMaterialCarrierKeys(world,origin),material:Partial<ACInkMaterial>={};
 if(delta.cutoff!==undefined)material.bwCutoff=delta.cutoff;
 if(delta.blackOnly!==undefined)material.neutralBlackOnly=delta.blackOnly;
 const editInk=ink.length>0&&Object.keys(material).length>0;
 if(!editInk&&!glow.length)return world;
 const response=glow.length?editGlowResponses(previous,glow,g=>({neutralFilter:{...acGlowNeutralFilter(previous.uiEmission,g),...delta}})):undefined;
 const edits=editInk?editInkResponses({...previous,inkFilters:response?.filters??previous.inkFilters},ink,material):undefined;
 return acGlowWorld(world,origin,resolveUiEmissionBackground(previous.uiEmission??DEFAULT_UI_EMISSION),response?.profiles,edits?.paintTuning,edits?.inkFilters??response?.filters);
}
// Shared numerical identity of the global AC transparency field and its held shortcut.
export const AC_TEXT_HUE_SLIDER_ID='ac:global:text-hue';
export const AC_TEXT_INTENSITY_SLIDER_ID='ac:global:text-intensity';
export const AC_TEXT_SPREAD_SLIDER_ID='ac:global:text-spread';
export const AC_TEXT_SATURATION_SLIDER_ID='ac:global:text-saturation';
export const AC_TRANSPARENCY_SLIDER_ID='ac:global:transparency';
export const acTransparencyPercent=(value:number)=>Number((value*100).toPrecision(12));
export const formatACTransparencyPercent=(value:number)=>Number(value.toFixed(3))+'%';
export function acBackgroundTransparency(world:World){
 const settings=resolvedInkSettings(world,world.appearance?.imageColors?.[autoColorKey(undefined)]?.imageV2);
 return paintLeafTuning(settings,motifMapped(settings,'background')?'motif':'ordinary','background').transparency;
}
export function acReadMaterial(world:World,origin:Origin|undefined,keys:readonly InkLeafKey[],source:PaintSource='ordinary'){
 const settings=resolvedInkSettings(world,world.appearance?.imageColors?.[autoColorKey(origin)]?.imageV2);
 const selected=keys.find(k=>paintKeyParts(k)[0]===source)??keys[0];
 if(!selected)return acInkMaterial(settings?.uiEmission);
 const [,l]=paintKeyParts(selected);return paintLeafMaterial(settings,motifMapped(settings,l)?'motif':'ordinary',l as InkLeaf);
}
export function acEditMaterialWorld(world:World,origin:Origin|undefined,keys:readonly InkLeafKey[],delta:InkFilterEdit,direct=false){
 const previous=resolvedInkSettings(world,world.appearance?.imageColors?.[autoColorKey(origin)]?.imageV2);
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],unlocked=new Set([...unlockedPaintKeys(rule),...unlockedPaintCarrierKeys(rule)]),selected=keys.filter(k=>direct||unlocked.has(k));
 if(!previous||!selected.length)return world;
 const edits=editInkResponses(previous,selected,delta);
 return acGlowWorld(world,origin,resolveUiEmissionBackground(previous.uiEmission??DEFAULT_UI_EMISSION),undefined,edits.paintTuning,edits.inkFilters);
}
/** The legacy text shape is global; independent contour ink keeps its own
 * source-specific width. Freeze inherited widths before changing the legacy
 * default so even inactive/locked contours retain their previous geometry. */
export function acEditContourWidthWorld(world:World,origin:Origin|undefined,width:number){
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],previous=resolvedInkSettings(world,rule?.imageV2);
 if(!previous||!Number.isFinite(width)||width<AC_EDGE_THICKNESS.min||width>AC_EDGE_THICKNESS.max)return world;
 const keys=unlockedPaintKeys(rule),legacy=keys.some(k=>paintKeyParts(k)[1]==='text');
 const selected=keys.filter((k):k is InkLeafKey=>paintKeyParts(k)[1]==='textContour');
 if(!legacy&&!selected.length)return world;
 const emission=resolveUiEmissionBackground(previous.uiEmission??DEFAULT_UI_EMISSION);
 let tuning=previous.paintTuning;
 if(legacy&&acEdgeThickness(emission)!==width&&resolveInkFilterTuning(previous.inkFilters,'textContour')?.contourWidth===undefined){
  for(const source of ['ordinary','motif'] as const){
   const key=`${source}:textContour` as const;
   if(tuning?.[key]?.contourWidth===undefined)tuning=editPaintTuning({...previous,paintTuning:tuning},[key],{contourWidth:paintLeafContourWidth(previous,source)});
  }
 }
 const edits=editInkResponses({...previous,paintTuning:tuning},selected,{contourWidth:width});
 return acGlowWorld(world,origin,legacy?{...emission,...acTextThicknessDelta(emission,width)}:emission,undefined,edits.paintTuning,edits.inkFilters);
}
export function acReadGlow(world:World,origin:Origin|undefined,keys:readonly GlowLeafKey[],source:PaintSource='ordinary'){
 const settings=resolvedInkSettings(world,world.appearance?.imageColors?.[autoColorKey(origin)]?.imageV2);
 const selected=keys.find(k=>paintKeyParts(k)[0]===source)??keys[0];
 if(!selected)return resolveACGlow(settings?.uiEmission?.glow);
 const [,l]=paintKeyParts(selected);return glowLeafProfile(settings,motifMapped(settings,l)?'motif':'ordinary',l as GlowLeaf);
}
export function acGlowWorld(world:World,origin:Origin|undefined,settings:UiEmissionSettings,profiles?:GlowLeafProfiles,tuning?:PaintTunings,filters?:InkFilterProfiles):World{
  const key=autoColorKey(origin),appearance=world.appearance,rule=appearance?.imageColors?.[key];
  if(!rule)return world;
  const uiEmission=resolveUiEmissionBackground(settings),glowProfiles=profiles??rule.imageV2?.glowProfiles,paintTuning=tuning??rule.imageV2?.paintTuning,inkFilters=filters??rule.imageV2?.inkFilters;
  const patch={uiEmission,...(glowProfiles?{glowProfiles}:{}),...(paintTuning?{paintTuning}:{}),...(inkFilters?{inkFilters:authoredInkFilters(inkFilters)}:{})};
  const resolved=resolveLibraryInkFilters(world,patch.inkFilters);
  const palette=origin?locate(world,origin)?.textAppearance?.palette:appearance?.text?.palette;
  const candidate=palette?paintPreview(world,origin?'nodeText':'text',origin?[origin]:[],{palette:{...palette,...patch,...(resolved?{inkFilters:resolved}:{})}},'automatic'):{...world,appearance:{...appearance}};
  candidate.appearance={...candidate.appearance,imageColors:{...appearance?.imageColors,[key]:{...rule,imageV2:{...rule.imageV2,...patch}}}};
  return candidate;
 }
/** Shared edits and links use the same world/derived-palette transaction as
 * existing sliders. No renderer resources are owned by the UI. */
export function acSetInkFiltersWorld(world:World,origin:Origin|undefined,filters:InkFilterProfiles):World{
 const previous=resolvedInkSettings(world,world.appearance?.imageColors?.[autoColorKey(origin)]?.imageV2);
 if(!previous||sameValue(previous.inkFilters&&authoredInkFilters(previous.inkFilters),authoredInkFilters(filters)))return world;
 return acGlowWorld(world,origin,resolveUiEmissionBackground(previous.uiEmission??DEFAULT_UI_EMISSION),undefined,undefined,filters);
}
export function acEditSharedInkFilterWorld(world:World,origin:Origin|undefined,id:string,edit:InkFilterEdit={},name?:string):World{
 if(libraryInkId(id)){
  let next=editLibraryInkPreset(world,id,edit,name);if(next===world)return world;
  for(const key of inkPresetConsumers(world,id)){
   const target=key==='default'?undefined:JSON.parse(key) as Origin;if(target&&!locate(next,target))continue;
   const settings=next.appearance?.imageColors?.[key]?.imageV2;
   if(settings)next=acGlowWorld(next,target,settings.uiEmission??DEFAULT_UI_EMISSION);
  }
  return next;
 }
 const profiles=world.appearance?.imageColors?.[autoColorKey(origin)]?.imageV2?.inkFilters;
 return profiles?acSetInkFiltersWorld(world,origin,editSharedInkFilter(profiles,id,edit,name)):world;
}
/** Only explicitly unlocked ink leaves may be assigned. The two legacy
 * routing keys do not create two component bindings. */
export function acAssignInkFilterWorld(world:World,origin:Origin|undefined,keys:readonly PaintLeafKey[],input:string|undefined|null):World{
 const unlocked=new Set<PaintLeafKey>([...acEditableMaterialCarrierKeys(world,origin),...acEditableGlowCarrierKeys(world,origin)]);
 const leaves=keys.filter(k=>unlocked.has(k)).map(k=>paintKeyParts(k)[1] as PaintLeaf);
 if(!leaves.length)return world;
 const settings=resolvedInkSettings(world,world.appearance?.imageColors?.[autoColorKey(origin)]?.imageV2);
 const previous=settings?.inkFilters;
 if(input===null&&!previous)return world;
 let profiles=availableInkFilters(world,previous);
 if(libraryInkId(input)){
  for(const leaf of new Set(leaves)){
   const source=motifMapped(settings,leaf)?'motif':'ordinary';
   profiles=coupleInkFilter(profiles,leaf,input,isInkLeaf(leaf)?captureInkResponse(settings,source,leaf):captureGlowResponse(settings,source,leaf));
  }
 }else{
  const ink=leaves.filter(isInkLeaf),glow=leaves.filter(isGlowLeaf);
  profiles=input===null?unlinkInkFilter(profiles,leaves):linkInkFilter(profiles,ink,input);
  if(input===undefined)profiles=unlinkInkFilter(profiles,glow);
 }
 return acSetInkFiltersWorld(world,origin,profiles);
}
export function acApplyAppearance(world:World,next:World,origin?:Origin){
 world.appearance=next.appearance;if(origin||world.nodes!==next.nodes)world.nodes=next.nodes;if(world.scene!==next.scene)world.scene=next.scene;
}
export function acEditGlowWorld(world:World,origin:Origin|undefined,keys:readonly GlowLeafKey[],delta:GlowEdit,direct=false){
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],previous=resolvedInkSettings(world,rule?.imageV2);
 if(!rule||!keys.length)return world;
 const unlocked=new Set([...unlockedPaintKeys(rule),...unlockedPaintCarrierKeys(rule)]),selected=keys.filter(k=>direct||unlocked.has(k));
 if(!selected.length)return world;
 const response=editGlowResponses(previous,selected,delta);
 return acGlowWorld(world,origin,resolveUiEmissionBackground(previous?.uiEmission??DEFAULT_UI_EMISSION),response.profiles,undefined,response.filters);
}
/** Restore the selected carrier responses, keeping their input color and shared owners.
 * Global backdrop/geometry settings and all locked carriers are untouched. */
export function acResetCarrierResponses(world:World,origin?:Origin):World{
 const {color:_color,...material}=acInkMaterial();
 const ink=acEditableMaterialCarrierKeys(world,origin),glow=acEditableGlowCarrierKeys(world,origin);
 let next=acEditMaterialWorld(world,origin,ink,{...material,textColorLimit:{enabled:false,saturation:1,brightness:1},brightness:1,transparency:0,contourWidth:AC_EDGE_THICKNESS.initial});
 if(glow.length)next=acEditGlowWorld(next,origin,glow,{
  ...DEFAULT_AC_GLOW,sourceMode:'rgb',rawHueStrength:AC_RAW_HUE_STRENGTH.initial,hueShift:AC_HUE_SHIFT.initial,hueShiftReverse:false,
  coreIndependent:false,coreProtected:undefined,coreStops:undefined,coreUniform:undefined,coreLevel:undefined,
  textEmissionEnabled:true,textureGlowEnabled:false,textureSpread:DEFAULT_AC_GLOW.spread,
  patternIntensityCoupled:false,textAccumulationLimit:null,patternAccumulationLimit:null,
  colorLimit:{enabled:false,saturation:1,brightness:1},
  neutralFilter:acGlowNeutralFilter(DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW),
 });
 return next;
}
/** Capture the target set and domain once, independent of subsequent pointer hover. */
export function bindACIntensity(world:World,origin:Origin|undefined,mode:IntensityMode,source:PaintSource='ordinary'){
 if(origin&&!locate(world,origin))throw Error('AC destination is unavailable.');
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],keys=acEditableGlowCarrierKeys(world,origin);
 if(!rule?.imageV2||!keys.length)throw Error('Unlock an AC glow target first.');
 const domain=intensityDomain(mode),value=Math.round(domain.read(acReadGlow(world,origin,keys,source)));
 const preview=(current:World,n:number)=>{
  const active=current.appearance?.imageColors?.[autoColorKey(origin)];
  if(!active?.imageV2||keys.some(k=>paintCarrierLocked(active,paintKeyParts(k)[1]))||origin&&!locate(current,origin))throw Error('AC editing targets changed.');
  if(!Number.isInteger(n)||n<domain.min||n>domain.max)throw Error('Intensity is outside its domain.');
  return acEditGlowWorld(current,origin,keys,domain.delta(n));
 };
 return {...domain,value,keys,preview,commit(current:World,n:number){acApplyAppearance(current,preview(current,n),origin);}};
}

/** Locked/unlocked is a storage decision; activation and source ownership are
 * the independent rendering decision. Editing a dormant profile needs no scene preview. */
export function acEditedPaintVisible(before:World,after:World,origin:Origin|undefined,keys:readonly PaintLeafKey[]){
 const key=autoColorKey(origin),rule=before.appearance?.imageColors?.[key],next=after.appearance?.imageColors?.[key];
 const beforeSettings=resolvedInkSettings(before,rule?.imageV2),afterSettings=resolvedInkSettings(after,next?.imageV2);
 return keys.some(k=>{
  const [source,leaf]=paintKeyParts(k);
  if(isInkLeaf(leaf)&&(rule?.imageV2?.inkFilters?.components[leaf]||next?.imageV2?.inkFilters?.components[leaf])){
   const active=(['ordinary','motif'] as const).find(s=>paintLeafActive(rule,s,leaf));
   if(active)return !sameValue(paintLeafTuning(beforeSettings,active,leaf),paintLeafTuning(afterSettings,active,leaf));
   if(leaf==='sliderText'&&!origin){
    const beforeLimit=paintLeafTuning(beforeSettings,source,leaf).material?.textColorLimit;
    const afterLimit=paintLeafTuning(afterSettings,source,leaf).material?.textColorLimit;
    return !sameValue(beforeLimit?.enabled?beforeLimit:undefined,afterLimit?.enabled?afterLimit:undefined);
   }
   return false;
  }
  if(isGlowLeaf(leaf)&&(rule?.imageV2?.glowProfiles?.[leaf]||next?.imageV2?.glowProfiles?.[leaf]||beforeSettings?.inkFilters?.components[leaf]||afterSettings?.inkFilters?.components[leaf])){
   const active=(['ordinary','motif'] as const).find(s=>paintLeafActive(rule,s,leaf));
   return !!active&&!sameValue(glowLeafProfile(beforeSettings,active,leaf),glowLeafProfile(afterSettings,active,leaf));
  }
  if(!paintLeafActive(rule,source,leaf))return false;
  const resolve=isGlowLeaf(leaf)?(r:typeof rule)=>glowLeafProfile(r?.imageV2,source,leaf):(r:typeof rule)=>paintLeafTuning(r?.imageV2,source,leaf);
  return !sameValue(resolve(rule),resolve(next));
 });
}


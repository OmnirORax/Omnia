import {acInkMaterial,type ACInkMaterial} from '../properties/acSourceInk.ts';
import {sameValue} from '../core/equality.ts';
import {AC_GLOW_STOPS,AC_GLOW_UNIFORM,DEFAULT_UI_EMISSION,resolveACGlow,resolveUiEmissionBackground,type ACGlowSettings,type UiEmissionSettings} from '../properties/uiEmission.ts';
import {autoColorKey,paintKeyParts,unlockedPaintKeys,paintLeafLocked,paintLeafActive} from './autoColors.ts';
import {isGlowLeaf,type InkLeafKey,type InkLeaf,type PaintLeafKey,type GlowLeafKey,type GlowLeaf,type PaintSource} from './autoColorChannels.ts';
import {editGlowLeaves,glowLeafProfile,paintLeafTuning,paintLeafMaterial,editInkMaterials,type GlowEdit} from './imageV2Settings.ts';
import {locate,type World,type Origin} from '../core/model.ts';
import {paintPreview} from '../core/appearance.ts';
import type {GlowLeafProfiles,PaintTunings} from '../properties/textPalette.ts';

export const intensityModes=['proportional','uniform'] as const;
export type IntensityMode=typeof intensityModes[number];
export function intensityDomain(mode:IntensityMode){
 const uniform=mode==='uniform',r=uniform?AC_GLOW_UNIFORM:AC_GLOW_STOPS;
 return {min:0,max:Math.round((r.max-r.min)/r.step),step:1,integer:true,
  read:(g:ACGlowSettings)=>((uniform?g.uniform:g.stops)-r.min)/r.step,
  delta:(n:number):Partial<ACGlowSettings>=>uniform?{uniform:Number((r.min+n*r.step).toFixed(2))}:{stops:Number((r.min+n*r.step).toFixed(1))},
  format:(n:number)=>uniform?String(Number((n*.05).toFixed(2))):(100*n*AC_GLOW_STOPS.step/(AC_GLOW_STOPS.referenceMax-AC_GLOW_STOPS.min)).toFixed(1)+'%',
 };
}
export function acEditableGlowKeys(world:World,origin?:Origin){
 return unlockedPaintKeys(world.appearance?.imageColors?.[autoColorKey(origin)]).filter((k):k is GlowLeafKey=>isGlowLeaf(paintKeyParts(k)[1]));
}
/** Until all paint consumers use raw sources, expose material edits only for
 * the glyph consumers that actually evaluate them. Never write a global fallback
 * in response to a local editing selection. */
export function acEditableMaterialKeys(world:World,origin?:Origin){
 return unlockedPaintKeys(world.appearance?.imageColors?.[autoColorKey(origin)]).filter((k):k is InkLeafKey=>{
  const leaf=paintKeyParts(k)[1];return leaf==='text'||leaf==='textContour'||leaf==='icon'||leaf==='background'||leaf==='button'||leaf==='border'||leaf==='buttonBorder'||leaf==='checkbox'||leaf==='nodes'||leaf==='binders';
 });
}
export function acReadMaterial(world:World,origin:Origin|undefined,keys:readonly InkLeafKey[],source:PaintSource='ordinary'){
 const settings=world.appearance?.imageColors?.[autoColorKey(origin)]?.imageV2;
 const selected=keys.find(k=>paintKeyParts(k)[0]===source)??keys[0];
 if(!selected)return acInkMaterial(settings?.uiEmission);
 const [s,l]=paintKeyParts(selected);return paintLeafMaterial(settings,s,l as InkLeaf);
}
export function acEditMaterialWorld(world:World,origin:Origin|undefined,keys:readonly InkLeafKey[],delta:Partial<ACInkMaterial>){
 const previous=world.appearance?.imageColors?.[autoColorKey(origin)]?.imageV2;
 const unlocked=new Set(acEditableMaterialKeys(world,origin)),selected=keys.filter(k=>unlocked.has(k));
 if(!previous||!selected.length)return world;
 return acGlowWorld(world,origin,resolveUiEmissionBackground(previous.uiEmission??DEFAULT_UI_EMISSION),undefined,editInkMaterials(previous,selected,delta));
}
export function acReadGlow(world:World,origin:Origin|undefined,keys:readonly GlowLeafKey[],source:PaintSource='ordinary'){
 const settings=world.appearance?.imageColors?.[autoColorKey(origin)]?.imageV2;
 const selected=keys.find(k=>paintKeyParts(k)[0]===source)??keys[0];
 if(!selected)return resolveACGlow(settings?.uiEmission?.glow);
 const [s,l]=paintKeyParts(selected);return glowLeafProfile(settings,s,l as GlowLeaf);
}
export function acGlowWorld(world:World,origin:Origin|undefined,settings:UiEmissionSettings,profiles?:GlowLeafProfiles,tuning?:PaintTunings):World{
  const key=autoColorKey(origin),appearance=world.appearance,rule=appearance?.imageColors?.[key];
  if(!rule)return world;
  const uiEmission=resolveUiEmissionBackground(settings),glowProfiles=profiles??rule.imageV2?.glowProfiles,paintTuning=tuning??rule.imageV2?.paintTuning;
  const palette=origin?locate(world,origin)?.textAppearance?.palette:appearance?.text?.palette;
  const candidate=palette?paintPreview(world,origin?'nodeText':'text',origin?[origin]:[],{palette:{...palette,uiEmission,...(glowProfiles?{glowProfiles}:{}),...(paintTuning?{paintTuning}:{})}},'automatic'):{...world,appearance:{...appearance}};
  candidate.appearance={...candidate.appearance,imageColors:{...appearance?.imageColors,[key]:{...rule,imageV2:{...rule.imageV2,uiEmission,...(glowProfiles?{glowProfiles}:{}),...(paintTuning?{paintTuning}:{})}}}};
  return candidate;
 }
export function acApplyAppearance(world:World,next:World,origin?:Origin){
 world.appearance=next.appearance;if(origin)world.nodes=next.nodes;
}
export function acEditGlowWorld(world:World,origin:Origin|undefined,keys:readonly GlowLeafKey[],delta:GlowEdit){
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],previous=rule?.imageV2;
 if(!rule||!keys.length)return world;
 return acGlowWorld(world,origin,resolveUiEmissionBackground(previous?.uiEmission??DEFAULT_UI_EMISSION),editGlowLeaves(previous,keys,delta));
}
/** Capture the target set and domain once, independent of subsequent pointer hover. */
export function bindACIntensity(world:World,origin:Origin|undefined,mode:IntensityMode,source:PaintSource='ordinary'){
 if(origin&&!locate(world,origin))throw Error('AC destination is unavailable.');
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],keys=acEditableGlowKeys(world,origin);
 if(!rule?.imageV2||!keys.length)throw Error('Unlock an AC glow target first.');
 const domain=intensityDomain(mode),value=Math.round(domain.read(acReadGlow(world,origin,keys,source)));
 const preview=(current:World,n:number)=>{
  const active=current.appearance?.imageColors?.[autoColorKey(origin)];
  if(!active?.imageV2||keys.some(k=>paintLeafLocked(active,...paintKeyParts(k)))||origin&&!locate(current,origin))throw Error('AC editing targets changed.');
  if(!Number.isInteger(n)||n<domain.min||n>domain.max)throw Error('Intensity is outside its domain.');
  return acEditGlowWorld(current,origin,keys,domain.delta(n));
 };
 return {...domain,value,keys,preview,commit(current:World,n:number){acApplyAppearance(current,preview(current,n),origin);}};
}

/** Locked/unlocked is a storage decision; activation and source ownership are
 * the independent rendering decision. Editing a dormant profile needs no scene preview. */
export function acEditedPaintVisible(before:World,after:World,origin:Origin|undefined,keys:readonly PaintLeafKey[]){
 const key=autoColorKey(origin),rule=before.appearance?.imageColors?.[key],next=after.appearance?.imageColors?.[key];
 return keys.some(k=>{
  const [source,leaf]=paintKeyParts(k);
  if(!paintLeafActive(rule,source,leaf))return false;
  const resolve=isGlowLeaf(leaf)?(r:typeof rule)=>glowLeafProfile(r?.imageV2,source,leaf):(r:typeof rule)=>paintLeafTuning(r?.imageV2,source,leaf);
  return !sameValue(resolve(rule),resolve(next));
 });
}

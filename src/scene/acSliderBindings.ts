import {WEBSITE_DEFAULTS} from '../core/websiteDefaults.ts';
import type {World} from '../core/model.ts';
import {sameValue} from '../core/equality.ts';
import type {ACGlowSettings} from '../properties/uiEmission.ts';
import {DEFAULT_UI_EMISSION,resolveUiEmissionBackground,AC_GLOW_MAX_SPREAD,acTextEmissionEnabled,acTextureGlowEnabled,acTextureSpread,acSpreadDelta} from '../properties/uiEmission.ts';
import {acGlowWorld,AC_TEXT_HUE_SLIDER_ID,AC_TEXT_INTENSITY_SLIDER_ID,AC_TEXT_SPREAD_SLIDER_ID,AC_TEXT_SATURATION_SLIDER_ID,AC_TRANSPARENCY_SLIDER_ID,acTransparencyPercent,formatACTransparencyPercent,intensityDomain,type IntensityMode,acBackgroundTransparency,acReadMaterial,acReadGlow,acEditMaterialWorld,acEditGlowWorld,acApplyAppearance,acEditedPaintVisible} from './acIntensity.ts';
import type {GlowEdit} from './imageV2Settings.ts';
import type {PaintLeafKey} from './autoColorChannels.ts';
import type {SceneSliderBinding} from './sceneSlider.ts';

export type ACSpreadTarget='emission'|'texture'|'both';
export type ACSliderField='backgroundBrightness'|'transparency'|'saturation'|'hue'|'intensity'|'spread';
export const createACSliderModes=()=>({intensity:'proportional' as IntensityMode,spread:'emission' as ACSpreadTarget});
// Global AC mode selection belongs to the field, not to the lifetime of a panel.
export const globalACSliderModes:{intensity:IntensityMode;spread:ACSpreadTarget}={...WEBSITE_DEFAULTS.editor.acSliderModes};

type DeltaHost<D>={commit:(delta:D)=>void;preview:(delta?:D)=>void};
type NumericHost<D>=DeltaHost<D>&{mixed?:()=>boolean};
const identity=(id:string|undefined)=>({preferenceId:id,shareRetained:!!id});

/** Percent controls share conversion, exact readback, format and authored delta. */
function percentBinding<D>(label:string,max:number,value:()=>number,delta:(n:number)=>D,host:NumericHost<D>,id?:string):SceneSliderBinding{
 return {label,min:0,max,step:1,integer:false,...identity(id),
  read:()=>acTransparencyPercent(value()),format:formatACTransparencyPercent,mixed:host.mixed,
  commit:n=>host.commit(delta(n)),preview:n=>host.preview(n===undefined?undefined:delta(n))};
}
export function acBackgroundBrightnessBinding(value:()=>number,host:NumericHost<{backgroundBrightness:number}>,global:boolean){
 return percentBinding('Background brightness %',100,value,n=>({backgroundBrightness:n/100}),host,global?'ac:global:background-brightness':undefined);
}
export function acTransparencyBinding(value:()=>number,host:NumericHost<{transparency:number}>,global:boolean){
 return percentBinding('Transparency %',100,value,n=>({transparency:n/100}),host,global?AC_TRANSPARENCY_SLIDER_ID:undefined);
}
export function acSaturationBinding(value:()=>number,host:NumericHost<{saturation:number}>,global:boolean){
 return percentBinding('Saturation %',200,value,n=>({saturation:n/100}),host,global?AC_TEXT_SATURATION_SLIDER_ID:undefined);
}
export function acHueBinding(value:()=>number,host:NumericHost<{edgeHueGap:number}>,global:boolean){
 return {...percentBinding('Hue offset %',50,value,n=>({edgeHueGap:n/100}),host,global?AC_TEXT_HUE_SLIDER_ID:undefined),min:-50,format:(n:number)=>(n>0?'+':'')+formatACTransparencyPercent(n)};
}
export function acIntensityBinding(mode:()=>IntensityMode,glow:()=>ACGlowSettings,host:DeltaHost<GlowEdit>&{profiles?:()=>ACGlowSettings[]},global:boolean){
 const domain=()=>intensityDomain(mode()),delta=(n:number)=>domain().delta(n);
 const binding:SceneSliderBinding={label:'Intensity',min:()=>domain().min,max:()=>domain().max,step:()=>domain().step,integer:false,
  ...identity(global?AC_TEXT_INTENSITY_SLIDER_ID:undefined),read:()=>domain().read(glow()),format:n=>domain().format(n),mixed:()=>mixedValues((host.profiles?.()??[]).map(domain().read)),
  commit:n=>host.commit(delta(n)),preview:n=>host.preview(n===undefined?undefined:delta(n))};
 return {binding,domain,delta};
}
export function acEffectiveSpreadTarget(g:ACGlowSettings,choice:ACSpreadTarget):ACSpreadTarget{
 const text=acTextEmissionEnabled(g),texture=acTextureGlowEnabled(g);
 return texture&&!text?'texture':text&&!texture?'emission':choice;
}
export function acSpreadValues(g:ACGlowSettings,choice:ACSpreadTarget,textureSupported=true):number[]{
 const target=acEffectiveSpreadTarget(g,choice);
 return target==='both'?[g.spread,...(textureSupported?[acTextureSpread(g)]:[])]:target==='texture'?(textureSupported?[acTextureSpread(g)]:[]):[g.spread];
}
export function acSpreadBinding(mode:()=>ACSpreadTarget,glow:()=>ACGlowSettings,values:()=>number[],host:DeltaHost<GlowEdit>,global:boolean){
 const effectiveTarget=(g=glow())=>acEffectiveSpreadTarget(g,mode());
 const delta=(n:number):GlowEdit=>g=>{const target=effectiveTarget(g);return target==='both'?{spread:n,textureSpread:n}:acSpreadDelta(g,target,n);};
 const binding:SceneSliderBinding={label:'Glow spread (px)',min:0,max:AC_GLOW_MAX_SPREAD,step:1,integer:true,
  ...identity(global?AC_TEXT_SPREAD_SLIDER_ID:undefined),
  read:()=>values()[0]??(effectiveTarget()==='texture'?acTextureSpread(glow()):glow().spread),
  mixed:()=>mixedValues(values()),commit:n=>host.commit(delta(n)),preview:n=>host.preview(n===undefined?undefined:delta(n))};
 return {binding,effectiveTarget,delta};
}
function mixedValues(values:readonly number[]){return values.some(n=>!sameValue(n,values[0]));}

/** One preview lifetime: skip inactive/no-op edits, and clear only our own preview. */
export function createACPaintPreview(present:(world:World)=>void,visible:(before:World,after:World,keys:readonly PaintLeafKey[])=>boolean){
 let showing=false;
 return (before:World,after:World,keys:readonly PaintLeafKey[])=>{
  const next=before!==after&&visible(before,after,keys);
  if(!next&&!showing)return;
  showing=next;present(next?after:before);
 };
}
type ShortcutHost={read:()=>World;change:(edit:(world:World)=>void)=>void;preview:(world:World)=>void;canEdit:()=>boolean};
/** A chord supplies only a fixed carrier selection. Its numeric owner is the
 * same one used by the AC slider; no panel or selection mutation is required. */
export function globalACShortcutBinding(field:ACSliderField,host:ShortcutHost):SceneSliderBinding{
 const background=['ordinary:background'] as const,text=['ordinary:text','ordinary:icon'] as const,glyph=['ordinary:glyphGlow'] as const;
 const modes=globalACSliderModes;
 const previewPaint=createACPaintPreview(host.preview,(before,after,keys)=>acEditedPaintVisible(before,after,undefined,keys));
 const editHost=<D,>(keys:readonly PaintLeafKey[],edit:(world:World,delta:D)=>World):DeltaHost<D>=>({
  commit:delta=>{if(host.canEdit())host.change(world=>acApplyAppearance(world,edit(world,delta)));},
  preview:delta=>{if(!host.canEdit())return;const world=host.read();previewPaint(world,delta===undefined?world:edit(world,delta),keys);}
 });
 if(field==='backgroundBrightness'){
  const settings=(world:World)=>resolveUiEmissionBackground(world.appearance?.imageColors?.default?.imageV2?.uiEmission??DEFAULT_UI_EMISSION);
  const edit=(world:World,delta:{backgroundBrightness:number})=>acGlowWorld(world,undefined,{...settings(world),...delta});
  return acBackgroundBrightnessBinding(()=>settings(host.read()).backgroundBrightness,{commit:delta=>{if(host.canEdit())host.change(world=>acApplyAppearance(world,edit(world,delta)));},preview:delta=>{if(host.canEdit()){const world=host.read();host.preview(delta===undefined?world:edit(world,delta));}}},true);
 }
 if(field==='transparency')return acTransparencyBinding(()=>acBackgroundTransparency(host.read()),editHost(background,(world,delta:{transparency:number})=>acEditMaterialWorld(world,undefined,background,delta,true)),true);
 if(field==='saturation')return acSaturationBinding(()=>acReadMaterial(host.read(),undefined,text).saturation,{
  ...editHost(text,(world,delta:{saturation:number})=>acEditMaterialWorld(world,undefined,text,delta,true)),
  mixed:()=>mixedValues(text.map(key=>acReadMaterial(host.read(),undefined,[key]).saturation))
 },true);
 if(field==='hue')return acHueBinding(()=>acReadMaterial(host.read(),undefined,text).edgeHueGap,{...editHost(text,(world,delta:{edgeHueGap:number})=>acEditMaterialWorld(world,undefined,text,delta,true)),mixed:()=>mixedValues(text.map(key=>acReadMaterial(host.read(),undefined,[key]).edgeHueGap))},true);
 const glow=()=>acReadGlow(host.read(),undefined,glyph);
 const edit=editHost(glyph,(world,delta:GlowEdit)=>acEditGlowWorld(world,undefined,glyph,delta,true));

 if(field==='intensity')return acIntensityBinding(()=>modes.intensity,glow,edit,true).binding;
 return acSpreadBinding(()=>modes.spread,glow,()=>acSpreadValues(glow(),modes.spread),edit,true).binding;
}

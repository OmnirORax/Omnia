import {acInkMaterial,validACInkDelta,resolveACInkDelta,editACInkDelta,type ACInkMaterial,type ACInkDelta} from '../properties/acSourceInk.ts';
import {PAINT_LEAVES,isInkLeaf,type InkLeaf} from './autoColorChannels.ts';
import {AC_EDGE_THICKNESS} from '../properties/uiEmission.ts';

/** Use existing material domains; these additional scalar response DOFs
 * have one owner irrespective of the selected coloring rule. */
export const INK_TUNING_DOFS={
 brightness:{min:0,max:1,initial:1},
 transparency:{min:0,max:1,initial:0},
 contourWidth:AC_EDGE_THICKNESS,
} as const;
export type InkTuningKey=keyof typeof INK_TUNING_DOFS;
export type InkTuning=Record<InkTuningKey,number>;
export type InkFilterEdit=Partial<ACInkMaterial&InkTuning>;
export type InkFilterDelta=ACInkDelta&Partial<InkTuning>;
export type InkDof=keyof InkFilterEdit;
export type InkFilterBinding={shared?:string;links?:Partial<Record<InkDof,string>>;local?:InkFilterDelta};
const materialDofs=acInkMaterial();
function supportsInkDof(leaf:InkLeaf,key:string):key is InkDof{
 return Object.hasOwn(materialDofs,key)||Object.hasOwn(INK_TUNING_DOFS,key)&&supportsInkTuning(leaf,key as InkTuningKey);
}
export function inkBindingIds(binding?:InkFilterBinding):string[]{
 return binding?.shared?[binding.shared]:[...new Set(Object.values(binding?.links??{}))];
}
export function remapInkBinding(binding:InkFilterBinding,remap:ReadonlyMap<string,string>):InkFilterBinding{
 if(binding.shared)return {...binding,shared:remap.get(binding.shared)??binding.shared};
 if(binding.links)return {...binding,links:Object.fromEntries(Object.entries(binding.links).map(([key,id])=>[key,remap.get(id)??id]))};
 return binding;
}
const tuningKeys=Object.keys(INK_TUNING_DOFS) as InkTuningKey[];
export function supportsInkTuning(leaf:InkLeaf,key:InkTuningKey){return key!=='contourWidth'||leaf==='textContour';}
function tuningValue(key:InkTuningKey,base:number,delta:number){
 const {min,max}=INK_TUNING_DOFS[key];return Math.max(min,Math.min(max,base+delta));
}
export function validInkFilterDelta(value:unknown,leaf?:InkLeaf):value is InkFilterDelta{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const material:Record<string,unknown>={};
 for(const [key,v] of Object.entries(value)){
  if(!Object.hasOwn(INK_TUNING_DOFS,key)){material[key]=v;continue;}
  const k=key as InkTuningKey,{min,max}=INK_TUNING_DOFS[k];
  if(leaf&&!supportsInkTuning(leaf,k)||typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>max-min)return false;
 }
 return validACInkDelta(material);
}
function sharedTuning(delta:InkFilterDelta|undefined,key:InkTuningKey){
 return tuningValue(key,INK_TUNING_DOFS[key].initial,delta?.[key]??0);
}
export function sharedInkFilterTuning(profiles:InkFilterProfiles|undefined,id:string,key:InkTuningKey){
 return sharedTuning(profiles?.shared[id]?.delta,key);
}
function editFilterDelta(base:ACInkMaterial,previous:InkFilterDelta,edit:InkFilterEdit,scalarBase:(key:InkTuningKey)=>number,leaf?:InkLeaf):InkFilterDelta{
 const next:InkFilterDelta=editACInkDelta(base,previous,edit,leaf===undefined);
 for(const key of tuningKeys){
  const v=edit[key],{min,max}=INK_TUNING_DOFS[key];
  if(v===undefined||leaf&&!supportsInkTuning(leaf,key)||!Number.isFinite(v)||v<min||v>max)continue;
  // Explicit zero distinguishes an authored default from an omitted DOF.
  next[key]=v-scalarBase(key);
 }
 return next;
}

/** One inherited owner per authored DOF, then local component parameters.
 * The old single shared ID remains a read-compatible representation. */
export type InkFilterProfiles={
 shared:Record<string,{name:string;delta:InkFilterDelta}>;
 components:Partial<Record<InkLeaf,InkFilterBinding>>;
};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validName=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=100;
export const libraryInkId=(id:unknown):id is string=>typeof id==='string'&&/^g[1-9][0-9]*$/.test(id);
export function validInkFilterProfiles(value:unknown):value is InkFilterProfiles{
 if(!record(value)||Object.keys(value).length!==2||!record(value.shared)||!record(value.components))return false;
 const shared=value.shared,validId=(id:unknown)=>typeof id==='string'&&(Object.hasOwn(shared,id)||libraryInkId(id));
 return Object.entries(shared).every(([id,f])=>(/^f[1-9][0-9]*$/.test(id)||libraryInkId(id))&&record(f)&&Object.keys(f).length===2&&validName(f.name)&&validInkFilterDelta(f.delta))&&
 Object.entries(value.components).every(([leaf,b])=>PAINT_LEAVES.some(l=>l===leaf&&isInkLeaf(l))&&record(b)&&Object.keys(b).every(k=>k==='shared'||k==='links'||k==='local')&&
  (b.shared===undefined||b.links===undefined&&validId(b.shared))&&
  (b.links===undefined||record(b.links)&&Object.keys(b.links).length>0&&Object.entries(b.links).every(([key,id])=>supportsInkDof(leaf as InkLeaf,key)&&validId(id)))&&
  (b.local===undefined||validInkFilterDelta(b.local,leaf as InkLeaf)));
}
export function sharedInkFilterMaterial(profiles:InkFilterProfiles|undefined,id:string):ACInkMaterial|undefined{
 const filter=profiles?.shared[id];return filter?resolveACInkDelta(acInkMaterial(),filter.delta):undefined;
}
function inheritedInkDelta(profiles:InkFilterProfiles,leaf:InkLeaf):InkFilterDelta|undefined{
 const binding=profiles.components[leaf];if(binding?.shared)return profiles.shared[binding.shared]?.delta;
 if(!binding?.links)return;
 const delta:InkFilterDelta={};
 for(const [key,id] of Object.entries(binding.links)){
  const value=profiles.shared[id]?.delta[key as InkDof];
  if(value!==undefined)Object.assign(delta,{[key]:value});
 }
 return delta;
}
export function inkFilterBase(profiles:InkFilterProfiles,leaf:InkLeaf):ACInkMaterial{
 const delta=inheritedInkDelta(profiles,leaf);
 return delta?resolveACInkDelta(acInkMaterial(),delta):acInkMaterial();
}
/** Undefined means legacy/unassigned. An empty binding explicitly uses the
 * original source with no modification. */
export function resolveInkFilter(profiles:InkFilterProfiles|undefined,leaf:InkLeaf):ACInkMaterial|undefined{
 const binding=profiles?.components[leaf];if(!profiles||!binding)return;
 return resolveACInkDelta(inkFilterBase(profiles,leaf),binding.local);
}
/** A missing scalar DOF retains the legacy response until explicitly authored.
 * Projection never writes a contour-width value into a non-contour carrier. */
export function resolveInkFilterTuning(profiles:InkFilterProfiles|undefined,leaf:InkLeaf):Partial<InkTuning>|undefined{
 const binding=profiles?.components[leaf];if(!binding||!profiles)return;
 const shared=inheritedInkDelta(profiles,leaf),local=binding.local;
 const result:Partial<InkTuning>={};
 for(const key of tuningKeys)if(supportsInkTuning(leaf,key)&&(shared?.[key]!==undefined||local?.[key]!==undefined))
  result[key]=tuningValue(key,sharedTuning(shared,key),local?.[key]??0);
 return result;
}
/** Capture a complete carrier response in the existing local-config format.
 * Defaults are implicit for material DOFs and explicit for scalar overrides
 * that must supersede a historical route value. */
export function captureInkConfig(leaf:InkLeaf,values:InkFilterEdit):InkFilterDelta{
 return editFilterDelta(acInkMaterial(),{},values,key=>INK_TUNING_DOFS[key].initial,leaf);
}
export function editInkConfig(previous:InkFilterDelta,edit:InkFilterEdit):InkFilterDelta{
 return editFilterDelta(acInkMaterial(),previous,edit,key=>INK_TUNING_DOFS[key].initial);
}
export function createInkFilter(profiles:InkFilterProfiles|undefined,name?:string,config:InkFilterEdit={}){
 const before:InkFilterProfiles=profiles??{shared:{},components:{}};
 let n=1;while(Object.hasOwn(before.shared,'f'+n))n++;
 const id='f'+n;
 return {id,profiles:{...before,shared:{...before.shared,[id]:{name:validName(name)?name.trim():'Filter '+n,delta:editInkConfig({},config)}}}};
}
export function editSharedInkFilter(profiles:InkFilterProfiles,id:string,edit:InkFilterEdit={},name?:string):InkFilterProfiles{
 const before=profiles.shared[id];if(!before)return profiles;
 return {...profiles,shared:{...profiles.shared,[id]:{name:validName(name)?name.trim():before.name,delta:editInkConfig(before.delta,edit)}}};
}
/** A link changes only upstream ownership; previously authored local offsets
 * survive relinking. A first link has no local modifications. */
export function linkInkFilter(profiles:InkFilterProfiles,leaves:readonly InkLeaf[],id?:string):InkFilterProfiles{
 if(id!==undefined&&!Object.hasOwn(profiles.shared,id))return profiles;
 const components={...profiles.components};
 for(const leaf of new Set(leaves)){
  const local=components[leaf]?.local;
  components[leaf]={...(id?{shared:id}:{}),...(local?{local}:{})};
 }
 return {...profiles,components};
}
/** Coupling selects authored DOFs, not the whole carrier. Uncoupled values
 * keep their existing config; previously inherited local offsets survive
 * replacing the source of the same DOF. */
export function coupleInkFilter(profiles:InkFilterProfiles,leaf:InkLeaf,id:string,current:InkFilterEdit):InkFilterProfiles{
 const preset=profiles.shared[id];if(!preset)return profiles;
 const keys=Object.keys(preset.delta).filter(key=>supportsInkDof(leaf,key)) as InkDof[];
 if(!keys.length)return profiles;
 const binding=profiles.components[leaf],links:NonNullable<InkFilterBinding['links']>={...binding?.links};
 if(binding?.shared)for(const key of Object.keys(profiles.shared[binding.shared]?.delta??{}))
  if(supportsInkDof(leaf,key))links[key]=binding.shared;
 const local:InkFilterDelta=binding?{...binding.local}:captureInkConfig(leaf,current);
 // Preserve a previously inherited legacy scalar that was not explicitly
 // stored in the old carrier response, unless this new preset supplies it.
 for(const key of tuningKeys)if(supportsInkTuning(leaf,key)&&!links[key]&&local[key]===undefined&&current[key]!==undefined)
  local[key]=current[key]!-INK_TUNING_DOFS[key].initial;
 for(const key of keys){
  if(!links[key])delete local[key];
  links[key]=id;
 }
 return {...profiles,components:{...profiles.components,[leaf]:{links,...(Object.keys(local).length?{local}:{})}}};
}
export function editLocalInkFilter(profiles:InkFilterProfiles,leaves:readonly InkLeaf[],edit:InkFilterEdit):InkFilterProfiles{
 const components={...profiles.components};
 for(const leaf of new Set(leaves)){
  const binding=components[leaf];if(!binding)continue;
  const inherited=inheritedInkDelta(profiles,leaf);
  const local=editFilterDelta(inkFilterBase(profiles,leaf),binding.local??{},edit,key=>sharedTuning(inherited,key),leaf);
  const {local:_before,...sources}=binding;
  components[leaf]={...sources,...(Object.keys(local).length?{local}:{})};
 }
 return {...profiles,components};
}

/** Return to the still-retained legacy settings during the migration. */
export function unlinkInkFilter(profiles:InkFilterProfiles,leaves:readonly InkLeaf[]):InkFilterProfiles{
 const components={...profiles.components};
 for(const leaf of new Set(leaves))delete components[leaf];
 return {...profiles,components};
}

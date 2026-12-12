import {acInkMaterial,validACInkDelta,resolveACInkDelta,editACInkDelta,type ACInkMaterial,type ACInkDelta} from '../properties/acSourceInk.ts';
import {PAINT_LEAVES,isInkLeaf,type InkLeaf} from './autoColorChannels.ts';

/** One shared input, optional named preset, then local component parameters.
 * No AC/M distinction or renderer resource ownership in this model. */
export type InkFilterProfiles={
 shared:Record<string,{name:string;delta:ACInkDelta}>;
 components:Partial<Record<InkLeaf,{shared?:string;local?:ACInkDelta}>>;
};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validName=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=100;
export function validInkFilterProfiles(value:unknown):value is InkFilterProfiles{
 if(!record(value)||Object.keys(value).length!==2||!record(value.shared)||!record(value.components))return false;
 const shared=value.shared;
 return Object.entries(shared).every(([id,f])=>/^f[1-9][0-9]*$/.test(id)&&record(f)&&Object.keys(f).length===2&&validName(f.name)&&validACInkDelta(f.delta))&&
 Object.entries(value.components).every(([leaf,b])=>PAINT_LEAVES.some(l=>l===leaf&&isInkLeaf(l))&&record(b)&&Object.keys(b).every(k=>k==='shared'||k==='local')&&
  (b.shared===undefined||typeof b.shared==='string'&&Object.hasOwn(shared,b.shared))&&(b.local===undefined||validACInkDelta(b.local)));
}
export function sharedInkFilterMaterial(profiles:InkFilterProfiles|undefined,id:string):ACInkMaterial|undefined{
 const filter=profiles?.shared[id];return filter?resolveACInkDelta(acInkMaterial(),filter.delta):undefined;
}
export function inkFilterBase(profiles:InkFilterProfiles,leaf:InkLeaf):ACInkMaterial{
 const id=profiles.components[leaf]?.shared;
 return (id?sharedInkFilterMaterial(profiles,id):undefined)??acInkMaterial();
}
/** Undefined means legacy/unassigned. An empty binding explicitly uses the
 * original source with no modification. */
export function resolveInkFilter(profiles:InkFilterProfiles|undefined,leaf:InkLeaf):ACInkMaterial|undefined{
 const binding=profiles?.components[leaf];if(!profiles||!binding)return;
 return resolveACInkDelta(inkFilterBase(profiles,leaf),binding.local);
}
export function createInkFilter(profiles:InkFilterProfiles|undefined,name?:string){
 const before:InkFilterProfiles=profiles??{shared:{},components:{}};
 let n=1;while(Object.hasOwn(before.shared,'f'+n))n++;
 const id='f'+n;
 return {id,profiles:{...before,shared:{...before.shared,[id]:{name:validName(name)?name.trim():'Filter '+n,delta:{}}}}};
}
export function editSharedInkFilter(profiles:InkFilterProfiles,id:string,edit:Partial<ACInkMaterial>={},name?:string):InkFilterProfiles{
 const before=profiles.shared[id];if(!before)return profiles;
 return {...profiles,shared:{...profiles.shared,[id]:{name:validName(name)?name.trim():before.name,delta:editACInkDelta(acInkMaterial(),before.delta,edit)}}};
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
export function editLocalInkFilter(profiles:InkFilterProfiles,leaves:readonly InkLeaf[],edit:Partial<ACInkMaterial>):InkFilterProfiles{
 const components={...profiles.components};
 for(const leaf of new Set(leaves)){
  const binding=components[leaf];if(!binding)continue;
  const local=editACInkDelta(inkFilterBase(profiles,leaf),binding.local??{},edit);
  components[leaf]={...(binding.shared?{shared:binding.shared}:{}),...(Object.keys(local).length?{local}:{})};
 }
 return {...profiles,components};
}

/** Return to the still-retained legacy settings during the migration. */
export function unlinkInkFilter(profiles:InkFilterProfiles,leaves:readonly InkLeaf[]):InkFilterProfiles{
 const components={...profiles.components};
 for(const leaf of new Set(leaves))delete components[leaf];
 return {...profiles,components};
}

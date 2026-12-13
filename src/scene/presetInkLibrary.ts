import type {World} from '../core/model.ts';
import {defaultScene} from './state.ts';
import {nextLibraryInkId,type AutoColorPreset} from './autoColorPresetData.ts';
import {libraryInkId,editInkConfig,inkBindingIds,remapInkBinding,type InkFilterProfiles,type InkFilterEdit} from './inkFilterProfiles.ts';
import type {PaletteSettings} from '../properties/textPalette.ts';

const empty:AutoColorPreset[]=[];
const entries=(world:World)=>world.scene?.autoColorPresets?.image??empty;
const cache=new WeakMap<AutoColorPreset[],InkFilterProfiles['shared']>();
/** The existing named preset collection is the only owner of reusable DOFs. */
export function libraryInkDefinitions(world:World):InkFilterProfiles['shared']{
 const list=entries(world),cached=cache.get(list);if(cached)return cached;
 const shared:InkFilterProfiles['shared']={};for(const p of list)if(p.id&&p.config)shared[p.id]={name:p.name,delta:p.config};
 cache.set(list,shared);return shared;
}
export function availableInkFilters(world:World,profiles?:InkFilterProfiles):InkFilterProfiles{
 return {shared:{...profiles?.shared,...libraryInkDefinitions(world)},components:profiles?.components??{}};
}
/** Supply just referenced definitions to the existing resolver, not the library. */
export function resolveLibraryInkFilters(world:World,profiles?:InkFilterProfiles):InkFilterProfiles|undefined{
 if(!profiles)return;
 const ids=new Set(Object.values(profiles.components).flatMap(inkBindingIds).filter(libraryInkId));
 if(!ids.size)return profiles;
 const definitions=libraryInkDefinitions(world),shared={...profiles.shared};
 for(const id of ids){const definition=definitions[id];if(!definition)throw Error('Missing shared preset '+id);shared[id]=definition;}
 return {...profiles,shared};
}
export function resolvedInkSettings<T extends PaletteSettings>(world:World,settings:T|undefined):T|undefined{
 if(!settings?.inkFilters)return settings;
 const inkFilters=resolveLibraryInkFilters(world,settings.inkFilters);
 return inkFilters===settings.inkFilters?settings:{...settings,inkFilters};
}
/** Authored rules store only references; derived palettes are self-contained. */
export function authoredInkFilters(profiles:InkFilterProfiles):InkFilterProfiles{
 if(!Object.keys(profiles.shared).some(libraryInkId))return profiles;
 return {...profiles,shared:Object.fromEntries(Object.entries(profiles.shared).filter(([id])=>!libraryInkId(id)))};
}
/** Historical standalone captures must travel without a source workspace.
 * Retain resolved definitions and remap their references to local IDs. */
export function snapshotInkFilters(world:World,profiles:InkFilterProfiles):InkFilterProfiles{
 const resolved=resolveLibraryInkFilters(world,profiles)!;
 if(!Object.keys(resolved.shared).some(libraryInkId))return resolved;
 const shared={...resolved.shared},remap=new Map<string,string>();
 for(const id of Object.keys(shared).filter(libraryInkId)){
  let n=1;while(Object.hasOwn(shared,'f'+n))n++;const local='f'+n;shared[local]=shared[id];delete shared[id];remap.set(id,local);
 }
 const components={...resolved.components};
 for(const [leaf,binding] of Object.entries(components))if(binding)
  Object.assign(components,{[leaf]:remapInkBinding(binding,remap)});
 return {shared,components};
}
export function inkPresetConsumers(world:World,id:string){
 return Object.entries(world.appearance?.imageColors??{}).filter(([,rule])=>Object.values(rule.imageV2?.inkFilters?.components??{}).some(b=>inkBindingIds(b).includes(id))).map(([key])=>key);
}
function withEntries(world:World,list:AutoColorPreset[]):World{
 const scene=world.scene??defaultScene();return {...world,scene:{...scene,autoColorPresets:{...scene.autoColorPresets,image:list}}};
}
export function createLibraryInkPreset(world:World,config:InkFilterEdit={}){
 const list=entries(world),id=nextLibraryInkId(list);
 let n=1;while(list.some(p=>p.name==='Filter '+n))n++;
 const preset:AutoColorPreset={id,name:'Filter '+n,config:editInkConfig({},config),partial:true,enabled:false,manual:[],settings:{},paint:{}};
 return {id,world:withEntries(world,[...list,preset])};
}
export function editLibraryInkPreset(world:World,id:string,edit:InkFilterEdit={},name?:string):World{
 const list=entries(world),index=list.findIndex(p=>p.id===id&&p.config);if(index<0)return world;
 const before=list[index];if(before.appearance)return world;
 const label=name?.trim()||before.name;
 if(label.length>100||list.some((p,i)=>i!==index&&p.name===label))throw Error('Preset name is already used or too long.');
 const next=[...list];next[index]={...before,name:label,config:editInkConfig(before.config!,edit)};
 return withEntries(world,next);
}
export function deleteLibraryInkPreset(world:World,id:string):World{
 if(inkPresetConsumers(world,id).length)throw Error('Uncouple this preset before deleting it.');
 return withEntries(world,entries(world).filter(p=>p.id!==id));
}
/** Reject broken references on workspace load, rather than silently resetting
 * the carrier to defaults. Legacy local definitions remain valid. */
export function validateLibraryInkReferences(world:World){
 const ids=new Set(entries(world).flatMap(p=>p.id?[p.id]:[]));
 for(const rule of Object.values(world.appearance?.imageColors??{})){
  const profiles=rule.imageV2?.inkFilters;if(!profiles)continue;
  if(Object.keys(profiles.shared).some(libraryInkId)||Object.values(profiles.components).flatMap(inkBindingIds).some(id=>libraryInkId(id)&&!ids.has(id)))throw Error('Invalid shared preset reference.');
 }
}

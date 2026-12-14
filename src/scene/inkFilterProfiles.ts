import {acInkMaterial,validACInkDelta,resolveACInkDelta,editACInkDelta,type ACInkMaterial,type ACInkDelta} from '../properties/acSourceInk.ts';
import {PAINT_LEAVES,isInkLeaf,isGlowLeaf,selectedPaintCarrierGroups,type InkLeaf,type PaintLeaf,type GlowLeaf} from './autoColorChannels.ts';
import {AC_EDGE_THICKNESS,AC_GLOW_STOPS,AC_GLOW_UNIFORM,AC_GLOW_MAX_SPREAD,AC_HUE_SHIFT,DEFAULT_AC_GLOW,acTextureSpread,acCoreMode,acCoreLevel,validACGlow,type ACGlowSettings,type ACGlowNeutralFilter} from '../properties/uiEmission.ts';

/** Renderer-specific widths split the former shared text-edge DOF. */
export const CONTOUR_WIDTH_DOFS={
 world:'worldContourWidth',
 ui:'uiContourWidth',
 document:'documentContourWidth',
} as const;
export type ContourWidthTarget=keyof typeof CONTOUR_WIDTH_DOFS;
export type ContourWidthDof=typeof CONTOUR_WIDTH_DOFS[ContourWidthTarget];

/** Use existing material domains; these additional scalar response DOFs
 * have one owner irrespective of the selected coloring rule. */
export const INK_TUNING_DOFS={
 brightness:{min:0,max:1,initial:1},
 transparency:{min:0,max:1,initial:0},
 contourWidth:AC_EDGE_THICKNESS,
 worldContourWidth:AC_EDGE_THICKNESS,
 uiContourWidth:AC_EDGE_THICKNESS,
 documentContourWidth:AC_EDGE_THICKNESS,
} as const;
/** Numeric emitter DOFs use scalar offsets; typed emitter DOFs below use explicit values. */
export const GLOW_TUNING_DOFS={
 stops:{...AC_GLOW_STOPS,initial:DEFAULT_AC_GLOW.stops},
 uniform:{...AC_GLOW_UNIFORM,initial:DEFAULT_AC_GLOW.uniform},
 spread:{min:0,max:AC_GLOW_MAX_SPREAD,initial:DEFAULT_AC_GLOW.spread},
 textureSpread:{min:0,max:AC_GLOW_MAX_SPREAD,initial:acTextureSpread(DEFAULT_AC_GLOW)},
 distribution:{min:-1,max:1,initial:DEFAULT_AC_GLOW.distribution},
 highlight:{min:0,max:1,initial:DEFAULT_AC_GLOW.highlight},
 hueShift:{...AC_HUE_SHIFT},
} as const;
const scalarDofs={...INK_TUNING_DOFS,...GLOW_TUNING_DOFS};
export type GlowTuningKey=keyof typeof GLOW_TUNING_DOFS;
type ScalarDof=keyof typeof scalarDofs;
const ALL_GLOW_LEAVES=['glyphGlow','borderGlow','buttonBorderGlow','nodeGlow','binderGlow','trailGlow'] as const satisfies readonly GlowLeaf[];
const TEXT_GLOW_LEAVES=['glyphGlow','borderGlow','buttonBorderGlow'] as const satisfies readonly GlowLeaf[];
// World node/binder materials already consume the same core-response uniforms.
const CORE_GLOW_LEAVES=ALL_GLOW_LEAVES;
export type ACCoreDof=
 |{mode:'protected'}
 |{mode:'protectedCurrent';coreLock:boolean;protected:NonNullable<ACGlowSettings['coreProtected']>}
 |{mode:'coupled'}
 |{mode:'independent';stops:number;uniform:number;level:number};
export const GLOW_VALUE_DOFS={
 sourceMode:{kind:'enum',values:['rgb','hue','hueShift'],supports:ALL_GLOW_LEAVES},
 hueShiftReverse:{kind:'boolean',supports:ALL_GLOW_LEAVES},
 sharp:{kind:'boolean',supports:ALL_GLOW_LEAVES},
 textEmissionEnabled:{kind:'boolean',supports:ALL_GLOW_LEAVES},
 textureGlowEnabled:{kind:'boolean',supports:TEXT_GLOW_LEAVES},
 patternIntensityCoupled:{kind:'boolean',supports:TEXT_GLOW_LEAVES},
 textAccumulationLimit:{kind:'nullable-number',supports:['glyphGlow','borderGlow','buttonBorderGlow','nodeGlow','binderGlow'] as const},
 patternAccumulationLimit:{kind:'nullable-number',supports:TEXT_GLOW_LEAVES},
 neutralFilter:{kind:'object',supports:TEXT_GLOW_LEAVES},
 core:{kind:'structured',supports:CORE_GLOW_LEAVES},
} as const;
export type GlowValueKey=keyof typeof GLOW_VALUE_DOFS;
type DirectGlowValueKey=Exclude<GlowValueKey,'core'>;
export type GlowTuning=Pick<ACGlowSettings,GlowTuningKey|DirectGlowValueKey>&{core?:ACCoreDof};
const glowValueKeys=Object.keys(GLOW_VALUE_DOFS) as GlowValueKey[];
const COMMON_GLOW_TUNING_KEYS=['stops','uniform','spread','distribution','highlight','hueShift'] as const satisfies readonly GlowTuningKey[];
const TEXT_GLOW_TUNING_KEYS=[...COMMON_GLOW_TUNING_KEYS,'textureSpread'] as const satisfies readonly GlowTuningKey[];
/** Each carrier declares the emitter DOFs its renderer actually consumes. */
export const GLOW_TUNING_SUPPORT:Readonly<Record<GlowLeaf,readonly GlowTuningKey[]>>={
 glyphGlow:TEXT_GLOW_TUNING_KEYS,borderGlow:TEXT_GLOW_TUNING_KEYS,buttonBorderGlow:TEXT_GLOW_TUNING_KEYS,
 nodeGlow:COMMON_GLOW_TUNING_KEYS,binderGlow:COMMON_GLOW_TUNING_KEYS,trailGlow:COMMON_GLOW_TUNING_KEYS,
};
const CORE_SETTING_KEYS=['coreLock','coreIndependent','coreStops','coreUniform','coreLevel','coreProtected'] as const;
function coreDofFromGlow(glow:ACGlowSettings):ACCoreDof{
 const mode=acCoreMode(glow);
 if(mode==='protectedCurrent')return glow.coreProtected?{mode,coreLock:glow.coreLock===true,protected:{...glow.coreProtected}}:{mode:'protected'};
 if(mode==='independent')return {mode,stops:glow.coreStops??0,uniform:glow.coreUniform??0,level:acCoreLevel(glow)};
 return {mode};
}
function applyCoreDof(core:ACCoreDof):Partial<ACGlowSettings>{
 const clear={coreProtected:undefined,coreStops:undefined,coreUniform:undefined,coreLevel:undefined};
 switch(core.mode){
  case 'protected':return {...clear,coreLock:true,coreIndependent:false};
  case 'protectedCurrent':return {...clear,coreLock:core.coreLock,coreIndependent:false,coreProtected:{...core.protected}};
  case 'coupled':return {...clear,coreLock:false,coreIndependent:false};
  case 'independent':return {...clear,coreLock:false,coreIndependent:true,coreStops:core.stops,coreUniform:core.uniform,coreLevel:core.level};
 }
}
function validCoreDof(value:unknown):value is ACCoreDof{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const core=value as Record<string,unknown>;
 if(core.mode==='protected'||core.mode==='coupled')return Object.keys(core).length===1;
 if(core.mode==='protectedCurrent')return Object.keys(core).length===3&&typeof core.coreLock==='boolean'&&!!core.protected&&typeof core.protected==='object'&&validACGlow({...DEFAULT_AC_GLOW,coreLock:core.coreLock,coreIndependent:false,coreProtected:core.protected as NonNullable<ACGlowSettings['coreProtected']>});
 if(core.mode==='independent')return Object.keys(core).length===4&&typeof core.stops==='number'&&typeof core.uniform==='number'&&typeof core.level==='number'&&validACGlow({...DEFAULT_AC_GLOW,coreLock:false,coreIndependent:true,coreStops:core.stops as number,coreUniform:core.uniform as number,coreLevel:core.level as number});
 return false;
}
export function glowTuningEdit(g:Partial<ACGlowSettings>,base:ACGlowSettings=DEFAULT_AC_GLOW):Partial<GlowTuning>{
 const result=Object.fromEntries(Object.entries(g).filter(([key,value])=>key!=='core'&&(Object.hasOwn(GLOW_TUNING_DOFS,key)||Object.hasOwn(GLOW_VALUE_DOFS,key))&&value!==undefined)) as Partial<GlowTuning>;
 if(CORE_SETTING_KEYS.some(key=>Object.hasOwn(g,key)))result.core=coreDofFromGlow({...base,...g});
 return result;
}
export type InkTuningKey=keyof typeof INK_TUNING_DOFS;
export type InkTuning=Record<InkTuningKey,number>;
const LEGACY_CONTOUR_METHOD_VALUES=['eight-direction','scaled-boundary','historical-erosion'] as const;
const isLegacyContourMethod=(value:unknown)=>LEGACY_CONTOUR_METHOD_VALUES.includes(value as typeof LEGACY_CONTOUR_METHOD_VALUES[number]);
export const INK_VALUE_DOFS={
 contourApplication:{kind:'enum',values:['paint','offset'],initial:'paint',supports:['textContour'] as const},
} as const;
export type InkValueKey=keyof typeof INK_VALUE_DOFS;
export type InkValue={ [K in InkValueKey]: typeof INK_VALUE_DOFS[K]['values'][number] };
export type InkFilterEdit=Partial<ACInkMaterial&InkTuning&InkValue&GlowTuning>;
export type InkFilterDelta=ACInkDelta&Partial<InkTuning&InkValue&GlowTuning>;
export type InkDof=keyof InkFilterEdit;
export type InkFilterBinding={shared?:string;links?:Partial<Record<InkDof,string>>;local?:InkFilterDelta};
const materialDofs=acInkMaterial();
export function supportsInkDof(leaf:PaintLeaf,key:string):key is InkDof{
 return isGlowLeaf(leaf)
  ?GLOW_TUNING_SUPPORT[leaf].includes(key as GlowTuningKey)||Object.hasOwn(GLOW_VALUE_DOFS,key)&&(GLOW_VALUE_DOFS[key as GlowValueKey].supports as readonly GlowLeaf[]).includes(leaf)
  :Object.hasOwn(materialDofs,key)||Object.hasOwn(INK_TUNING_DOFS,key)&&supportsInkTuning(leaf,key as InkTuningKey)||Object.hasOwn(INK_VALUE_DOFS,key)&&supportsInkValue(leaf,key as InkValueKey);
}
/** Canonical DOF list for carrier capability filtering and contextual editors. */
export const INK_DOF_KEYS=[...new Set([
 ...Object.keys(materialDofs),...Object.keys(INK_TUNING_DOFS),...Object.keys(INK_VALUE_DOFS),
 ...Object.keys(GLOW_TUNING_DOFS),...Object.keys(GLOW_VALUE_DOFS),
])] as InkDof[];
/** A carrier may contain ink and glow subleaves. A DOF is available when
 * one subleaf in each selected carrier consumes it, and every selected carrier
 * supports it. */
export function supportedInkDofs(leaves:readonly PaintLeaf[]):InkDof[]{
 const groups=selectedPaintCarrierGroups(leaves);
 return groups.length?INK_DOF_KEYS.filter(key=>groups.every(group=>group.some(leaf=>supportsInkDof(leaf,key)))):[];
}
export function supportsGlowDof(leaf:GlowLeaf,key:GlowTuningKey|GlowValueKey):boolean{return supportsInkDof(leaf,key);}
function validGlowValue(key:GlowValueKey,value:unknown):boolean{
 return value!==undefined&&(key==='core'?validCoreDof(value):validACGlow({...DEFAULT_AC_GLOW,[key]:value} as ACGlowSettings));
}
function copyGlowValue<K extends GlowValueKey>(key:K,value:GlowTuning[K]):GlowTuning[K]{
 if(key==='neutralFilter'&&value)return {...(value as ACGlowNeutralFilter)} as GlowTuning[K];
 if(key==='core'&&value){const core=value as ACCoreDof;return (core.mode==='protectedCurrent'?{...core,protected:{...core.protected}}:{...core}) as GlowTuning[K];}
 return value;
}
export function inkBindingIds(binding?:InkFilterBinding):string[]{
 return binding?.shared?[binding.shared]:[...new Set(Object.values(binding?.links??{}))];
}
export function remapInkBinding(binding:InkFilterBinding,remap:ReadonlyMap<string,string>):InkFilterBinding{
 if(binding.shared)return {...binding,shared:remap.get(binding.shared)??binding.shared};
 if(binding.links)return {...binding,links:Object.fromEntries(Object.entries(binding.links).map(([key,id])=>[key,remap.get(id)??id]))};
 return binding;
}
const tuningKeys=Object.keys(scalarDofs) as ScalarDof[];
const inkValueKeys=Object.keys(INK_VALUE_DOFS) as InkValueKey[];
export function supportsInkTuning(leaf:InkLeaf,key:InkTuningKey){
 const contourWidthKey=key==='contourWidth'||(Object.values(CONTOUR_WIDTH_DOFS) as readonly string[]).includes(key);
 return !contourWidthKey||leaf==='textContour';
}
export function supportsInkValue(leaf:PaintLeaf,key:InkValueKey){const dof=INK_VALUE_DOFS[key];return !!dof&&(dof.supports as readonly PaintLeaf[]).includes(leaf);}
function validInkValue(key:InkValueKey,value:unknown){return (INK_VALUE_DOFS[key].values as readonly unknown[]).includes(value);}
function tuningValue(key:ScalarDof,base:number,delta:number){
 const {min,max}=scalarDofs[key];return Math.max(min,Math.min(max,base+delta));
}
export function validInkFilterDelta(value:unknown,leaf?:PaintLeaf):value is InkFilterDelta{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const material:Record<string,unknown>={};
 for(const [key,v] of Object.entries(value)){
  if(key==='contourMethod'){
   if(leaf&&leaf!=='textContour'||!isLegacyContourMethod(v))return false;
   continue;
  }
  if(leaf&&!supportsInkDof(leaf,key))return false;
  if(Object.hasOwn(INK_VALUE_DOFS,key)){if(!validInkValue(key as InkValueKey,v))return false;continue;}
  if(Object.hasOwn(GLOW_VALUE_DOFS,key)){if(!validGlowValue(key as GlowValueKey,v))return false;continue;}
  if(!Object.hasOwn(scalarDofs,key)){material[key]=v;continue;}
  const k=key as ScalarDof,{min,max}=scalarDofs[k];
  if(typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>max-min)return false;
 }
 return validACInkDelta(material);
}
function sharedTuning(delta:InkFilterDelta|undefined,key:ScalarDof){
 return tuningValue(key,scalarDofs[key].initial,delta?.[key]??0);
}
export function sharedInkFilterTuning(profiles:InkFilterProfiles|undefined,id:string,key:InkTuningKey){
 return sharedTuning(profiles?.shared[id]?.delta,key);
}
/** New renderer widths inherit an older shared contourWidth until individually authored. */
export function sharedInkFilterContourWidth(profiles:InkFilterProfiles|undefined,id:string,key:ContourWidthDof){
 const delta=profiles?.shared[id]?.delta;
 if(delta?.[key]!==undefined)return sharedTuning(delta,key);
 return delta?.contourWidth!==undefined?sharedTuning(delta,'contourWidth'):INK_TUNING_DOFS[key].initial;
}
function editFilterDelta(base:ACInkMaterial,previous:InkFilterDelta,edit:InkFilterEdit,scalarBase:(key:ScalarDof)=>number,leaf?:PaintLeaf):InkFilterDelta{
 const next:InkFilterDelta=leaf&&isGlowLeaf(leaf)?{...previous}:editACInkDelta(base,previous,edit,leaf===undefined);
 delete (next as unknown as Record<string,unknown>).contourMethod;
 for(const key of tuningKeys){
  const v=edit[key],{min,max}=scalarDofs[key];
  if(v===undefined||leaf&&!supportsInkDof(leaf,key)||!Number.isFinite(v)||v<min||v>max)continue;
  // Explicit zero distinguishes an authored default from an omitted DOF.
  next[key]=v-scalarBase(key);
 }
 for(const key of inkValueKeys){
  const v=edit[key];
  if(v===undefined||leaf&&!supportsInkDof(leaf,key)||!validInkValue(key,v))continue;
  next[key]=v as never;
 }
 for(const key of glowValueKeys){
  const v=edit[key];
  if(v===undefined||leaf&&!supportsInkDof(leaf,key)||!validGlowValue(key,v))continue;
  next[key]=copyGlowValue(key,v) as never;
 }
 return next;
}

/** One inherited owner per authored DOF, then local component parameters.
 * The old single shared ID remains a read-compatible representation. */
export type InkFilterProfiles={
 shared:Record<string,{name:string;delta:InkFilterDelta}>;
 components:Partial<Record<PaintLeaf,InkFilterBinding>>;
};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const validName=(v:unknown):v is string=>typeof v==='string'&&v.trim().length>0&&v.length<=100;
export const libraryInkId=(id:unknown):id is string=>typeof id==='string'&&/^g[1-9][0-9]*$/.test(id);
export function validInkFilterProfiles(value:unknown):value is InkFilterProfiles{
 if(!record(value)||Object.keys(value).length!==2||!record(value.shared)||!record(value.components))return false;
 const shared=value.shared,validId=(id:unknown)=>typeof id==='string'&&(Object.hasOwn(shared,id)||libraryInkId(id));
 return Object.entries(shared).every(([id,f])=>(/^f[1-9][0-9]*$/.test(id)||libraryInkId(id))&&record(f)&&Object.keys(f).length===2&&validName(f.name)&&validInkFilterDelta(f.delta))&&
 Object.entries(value.components).every(([leaf,b])=>PAINT_LEAVES.some(l=>l===leaf)&&record(b)&&Object.keys(b).every(k=>k==='shared'||k==='links'||k==='local')&&
  (b.shared===undefined||isInkLeaf(leaf as PaintLeaf)&&b.links===undefined&&validId(b.shared))&&
  (b.links===undefined||record(b.links)&&Object.keys(b.links).length>0&&Object.entries(b.links).every(([key,id])=>(key==='contourMethod'?leaf==='textContour':supportsInkDof(leaf as PaintLeaf,key))&&validId(id)))&&
  (b.local===undefined||validInkFilterDelta(b.local,leaf as PaintLeaf)));
}
export function sharedInkFilterMaterial(profiles:InkFilterProfiles|undefined,id:string):ACInkMaterial|undefined{
 const filter=profiles?.shared[id];return filter?resolveACInkDelta(acInkMaterial(),filter.delta):undefined;
}
function inheritedInkDelta(profiles:InkFilterProfiles,leaf:PaintLeaf):InkFilterDelta|undefined{
 const binding=profiles.components[leaf];if(binding?.shared)return profiles.shared[binding.shared]?.delta;
 if(!binding?.links)return;
 const delta:InkFilterDelta={};
 for(const [key,id] of Object.entries(binding.links)){
  if(key==='contourMethod')continue;
  const value=profiles.shared[id]?.delta[key as InkDof];
  if(value!==undefined)Object.assign(delta,{[key]:value});
 }
 return delta;
}
export function inkFilterBase(profiles:InkFilterProfiles,leaf:PaintLeaf):ACInkMaterial{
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
function resolveScalarFilter(profiles:InkFilterProfiles|undefined,leaf:PaintLeaf):Partial<InkTuning&InkValue&GlowTuning>|undefined{
 const binding=profiles?.components[leaf];if(!binding||!profiles)return;
 const shared=inheritedInkDelta(profiles,leaf),local=binding.local;
 const result:Partial<InkTuning&InkValue&GlowTuning>={};
 for(const key of tuningKeys)if(supportsInkDof(leaf,key)&&(shared?.[key]!==undefined||local?.[key]!==undefined))
  result[key]=tuningValue(key,sharedTuning(shared,key),local?.[key]??0);
 for(const key of inkValueKeys)if(supportsInkDof(leaf,key)){
  const value=local&&Object.hasOwn(local,key)?local[key]:shared?.[key];
  if(value!==undefined)result[key]=value as never;
 }
 for(const key of glowValueKeys)if(supportsInkDof(leaf,key)){
  const value=local&&Object.hasOwn(local,key)?local[key]:shared?.[key];
  if(value!==undefined)result[key]=copyGlowValue(key,value as GlowTuning[typeof key]) as never;
 }
 return result;
}
export function resolveInkFilterTuning(profiles:InkFilterProfiles|undefined,leaf:InkLeaf):Partial<InkTuning&InkValue>|undefined{
 return resolveScalarFilter(profiles,leaf);
}
export function resolveGlowFilterTuning(profiles:InkFilterProfiles|undefined,leaf:GlowLeaf):Partial<ACGlowSettings>|undefined{
 const resolved=resolveScalarFilter(profiles,leaf);if(!resolved)return;
 const {core,...settings}=resolved;
 return {...settings,...(core?applyCoreDof(core):{})};
}
export function sharedGlowTuning(profiles:InkFilterProfiles|undefined,id:string):Partial<ACGlowSettings>{
 const delta=profiles?.shared[id]?.delta,core=delta?.core as ACCoreDof|undefined;
 return {...Object.fromEntries(Object.keys(GLOW_TUNING_DOFS).map(key=>[key,sharedTuning(delta,key as GlowTuningKey)])),
  ...Object.fromEntries(glowValueKeys.filter(key=>key!=='core'&&delta?.[key]!==undefined).map(key=>[key,copyGlowValue(key,delta![key] as GlowTuning[typeof key])])),
  ...(core?applyCoreDof(core):{})};
}
/** Capture a complete carrier response in the existing local-config format.
 * Defaults are implicit for material DOFs and explicit for scalar overrides
 * that must supersede a historical route value. */
export function captureInkConfig(leaf:PaintLeaf,values:InkFilterEdit):InkFilterDelta{
 const config=editFilterDelta(acInkMaterial(),{},values,key=>scalarDofs[key].initial,leaf);
 // Null is an authored choice: restore the original image/backdrop source.
 if(Object.hasOwn(values,'color'))config.color=values.color??null;
 return config;
}
export function editInkConfig(previous:InkFilterDelta,edit:InkFilterEdit):InkFilterDelta{
 return editFilterDelta(acInkMaterial(),previous,edit,key=>scalarDofs[key].initial);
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
/** Both coupling and sparse recall retain the same unselected owners and
 * capture effective legacy fallbacks before changing a selected DOF. */
function editableInkBinding(profiles:InkFilterProfiles,leaf:PaintLeaf,current:InkFilterEdit){
 const binding=profiles.components[leaf],links:NonNullable<InkFilterBinding['links']>={...binding?.links};
 if(binding?.shared)for(const key of Object.keys(profiles.shared[binding.shared]?.delta??{}))
  if(supportsInkDof(leaf,key))links[key]=binding.shared;
 const local:InkFilterDelta=binding?{...binding.local}:captureInkConfig(leaf,current);
 delete (local as unknown as Record<string,unknown>).contourMethod;
 // Preserve a previously inherited legacy scalar that was not explicitly
 // stored in the old carrier response, unless this new preset supplies it.
 for(const key of tuningKeys)if(supportsInkDof(leaf,key)&&!links[key]&&local[key]===undefined&&current[key]!==undefined)
  local[key]=current[key]!-scalarDofs[key].initial;
 for(const key of inkValueKeys)if(supportsInkDof(leaf,key)&&!links[key]&&local[key]===undefined&&current[key]!==undefined)
  local[key]=current[key] as never;
 for(const key of glowValueKeys)if(supportsInkDof(leaf,key)&&!links[key]&&local[key]===undefined&&current[key]!==undefined)
  local[key]=copyGlowValue(key,current[key] as GlowTuning[typeof key]) as never;
 return {links,local};
}
function writeInkBinding(profiles:InkFilterProfiles,leaf:PaintLeaf,links:NonNullable<InkFilterBinding['links']>,local:InkFilterDelta):InkFilterProfiles{
 return {...profiles,components:{...profiles.components,[leaf]:{...(Object.keys(links).length?{links}:{}),...(Object.keys(local).length?{local}:{})}}};
}
/** Coupling selects authored DOFs, not the whole carrier. Previously
 * inherited local offsets survive replacing the source of the same DOF. */
export function coupleInkFilter(profiles:InkFilterProfiles,leaf:PaintLeaf,id:string,current:InkFilterEdit):InkFilterProfiles{
 const preset=profiles.shared[id];if(!preset)return profiles;
 const keys=Object.keys(preset.delta).filter(key=>supportsInkDof(leaf,key)) as InkDof[];
 if(!keys.length)return profiles;
 const {links,local}=editableInkBinding(profiles,leaf,current);
 for(const key of keys){
  if(!links[key])delete local[key];
  links[key]=id;
 }
 return writeInkBinding(profiles,leaf,links,local);
}
/** Recall is a detached snapshot of exactly the supplied DOFs. Saved deltas
 * are relative to canonical defaults, not to the destination's shared preset. */
export function recallInkConfig(profiles:InkFilterProfiles,leaf:PaintLeaf,saved:InkFilterDelta,current:InkFilterEdit):InkFilterProfiles{
 const keys=Object.keys(saved).filter(key=>supportsInkDof(leaf,key)) as InkDof[];
 if(!keys.length)return profiles;
 const {links,local}=editableInkBinding(profiles,leaf,current);
 for(const key of keys){delete links[key];Object.assign(local,{[key]:saved[key]});}
 return writeInkBinding(profiles,leaf,links,local);
}
export function editLocalInkFilter(profiles:InkFilterProfiles,leaves:readonly PaintLeaf[],edit:InkFilterEdit):InkFilterProfiles{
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
export function unlinkInkFilter(profiles:InkFilterProfiles,leaves:readonly PaintLeaf[]):InkFilterProfiles{
 const components={...profiles.components};
 for(const leaf of new Set(leaves))delete components[leaf];
 return {...profiles,components};
}

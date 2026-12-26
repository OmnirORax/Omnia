import {dropdown, setDropdownValue} from '../ui/dropdown.ts';
import {sameValue} from '../core/equality.ts';
import {captureAppearanceState,applyAppearanceState,appearanceStateConfig,appearanceStateView} from './appearanceStates.ts';
import type {AppearanceState} from './appearanceStateData.ts';
import {autoColorKey,configureImageColorRule,unlockedPaintCarrierKeys,paintKeyParts} from './autoColors.ts';
import {imageV2Palette,captureInkResponse,captureGlowResponse,glowLeafProfile,motifMapped,type ImageV2Settings} from './imageV2Settings.ts';
import {DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW,resolveACGlow,type UiEmissionSettings} from '../properties/uiEmission.ts';
import {authoredTextPaint,writePaint} from '../core/appearance.ts';
import {resolvedTextPaint,type Paint} from '../properties/visual.ts';
import {locate,type World,type Origin} from '../core/model.ts';
import {defaultScene} from './state.ts';
import {captureInkConfig,editInkConfig,recallInkConfig,type InkDof,type InkFilterEdit,type InkFilterProfiles,INK_DOF_KEYS,supportedInkDofs,supportsInkDof} from './inkFilterProfiles.ts';
import {isInkLeaf,isNativePaintLeaf,PAINT_LEAVES,NODE_PAINT_LEAVES,PAINT_CARRIERS,selectedPaintCarrierGroups,type PaintLeaf,type GlowLeaf} from './autoColorChannels.ts';
import type {GlowLeafProfiles} from '../properties/textPalette.ts';
import {resolvedInkSettings,snapshotInkFilters,inkPresetConsumers} from './presetInkLibrary.ts';
import {acGlowWorld,acApplyAppearance,acAssignInkFilterWorld,acEditableMaterialCarrierKeys,acEditableGlowCarrierKeys} from './acIntensity.ts';
import {AUTO_COLOR_PRESET_MODES,mergeAutoColorPresets,validAutoColorPresets,validPreset,type AutoColorPresetCollection,type AutoColorPreset,type AutoColorResponsePreset,type NamedAppearancePreset,type CarrierUiEmission,type AutoColorPresetMode} from './autoColorPresetData.ts';
export type {AutoColorPreset,AutoColorPresetMode} from './autoColorPresetData.ts';

const storageKey=(mode:AutoColorPresetMode)=>'omnia.autoColorPresets.'+mode;

const presetEmission=(uiEmission:UiEmissionSettings|undefined,enabled:boolean)=>({...DEFAULT_UI_EMISSION,...uiEmission,enabled,glow:{...DEFAULT_AC_GLOW,...uiEmission?.glow}});
// Renderer-only carrier state is propagation. Authored appearance DOFs
// are captured by the canonical carrier catalog.
function rendererGlowProfile(settings:ImageV2Settings,source:'ordinary'|'motif',leaf:GlowLeaf){
 const profile=glowLeafProfile(settings,source,leaf);
 return resolveACGlow({propagation:profile.propagation});
}
function presetResponseFilters(world:World,settings:ImageV2Settings):Pick<ImageV2Settings,'inkFilters'|'glowProfiles'>{
 const resolved=snapshotInkFilters(world,settings.inkFilters??{shared:{},components:{}}),components={...resolved.components},glowProfiles:GlowLeafProfiles={};
 for(const leaf of PAINT_LEAVES){
  if(isNativePaintLeaf(leaf)&&!components[leaf])continue;
  const source=motifMapped(settings,leaf)?'motif':'ordinary';
  const values=isInkLeaf(leaf)?captureInkResponse(settings,source,leaf):captureGlowResponse(settings,source,leaf);
  const binding=components[leaf],shared=binding?.shared?resolved.shared[binding.shared]?.delta:undefined;
  const missing=Object.fromEntries(Object.entries(values).filter(([key])=>{
   const dof=key as InkDof;
   return binding?.links?.[dof]===undefined&&shared?.[dof]===undefined&&binding?.local?.[dof]===undefined;
  })) as InkFilterEdit;
  const local=captureInkConfig(leaf,missing);
  if(Object.keys(local).length)components[leaf]={...(binding??{}),local:{...(binding?.local??{}),...local}};
  if(!isInkLeaf(leaf)){
   const renderer=rendererGlowProfile(settings,source,leaf);
   if(renderer.propagation!==DEFAULT_AC_GLOW.propagation)glowProfiles[leaf]=renderer;
  }
 }
 const inkFilters={shared:resolved.shared,components};
 return {
  ...(Object.keys(inkFilters.shared).length||Object.keys(inkFilters.components).length?{inkFilters}:{}),
  ...(Object.keys(glowProfiles).length?{glowProfiles}:{})
 };
}
function presetSettings(world:World,settings:ImageV2Settings,enabled:boolean):ImageV2Settings{
 return {uiEmission:presetEmission(settings.uiEmission,enabled),...presetResponseFilters(world,settings)};
}
const presetTypography=(paint:Paint)=>{const {font,fontName,fontSize,embolden}=resolvedTextPaint(paint);return {font,fontName,fontSize,embolden};};
/** Selected captures use the same local DOF configuration as reusable filters.
 * Raw glow snapshots are retained only for matching historical saved presets. */
function selectedCarrierUiEmission(current:ImageV2Settings,leaves:readonly PaintLeaf[]):CarrierUiEmission|undefined{
 const groups=selectedPaintCarrierGroups(leaves);
 if(!groups.length||!groups.every(group=>group.includes('text')))return;
 const emission=current.uiEmission??DEFAULT_UI_EMISSION;
 return {
  ...(emission.textEffect!==undefined?{textEffect:emission.textEffect}:{}),
  ...(emission.edgeThickness!==undefined?{edgeThickness:emission.edgeThickness}:{}),
  ...(emission.neutralEdgesOnly!==undefined?{neutralEdgesOnly:emission.neutralEdgesOnly}:{})
 };
}
function selectedPresetSettings(current:ImageV2Settings,leaves:readonly PaintLeaf[],saved?:ImageV2Settings):ImageV2Settings{
 const components:InkFilterProfiles['components']={},glowProfiles:GlowLeafProfiles={};
 for(const leaf of new Set(leaves)){
  const source=motifMapped(current,leaf)?'motif':'ordinary';
  const legacyOnly=!isInkLeaf(leaf)&&!!saved?.glowProfiles&&Object.hasOwn(saved.glowProfiles,leaf)&&!saved.inkFilters?.components[leaf];
  if(legacyOnly)glowProfiles[leaf]=glowLeafProfile(current,source,leaf);
  else{
   if(!isInkLeaf(leaf))glowProfiles[leaf]=rendererGlowProfile(current,source,leaf);
   const values=isInkLeaf(leaf)?captureInkResponse(current,source,leaf):captureGlowResponse(current,source,leaf);
   components[leaf]={local:captureInkConfig(leaf,values)};
  }
 }
 return {...(Object.keys(components).length?{inkFilters:{shared:{},components}}:{}),...(Object.keys(glowProfiles).length?{glowProfiles}:{})};
}
/** The map is a transient selection; only the selected delta keys are saved. */
export type PresetDofSelection=Partial<Record<PaintLeaf,readonly InkDof[]>>;
function sparsePresetSettings(current:ImageV2Settings,selection:PresetDofSelection):ImageV2Settings{
 const components:InkFilterProfiles['components']={};
 for(const leaf of PAINT_LEAVES){
  const keys=selection[leaf];if(!keys?.length)continue;
  const source=motifMapped(current,leaf)?'motif':'ordinary';
  const config=isInkLeaf(leaf)?captureInkResponse(current,source,leaf,keys):captureGlowResponse(current,source,leaf,keys);
  // Unlike historical whole-carrier snapshots, explicit default values must
  // survive so omission means outside the selected boundary.
  const local=editInkConfig({},config);
  if(Object.keys(local).length)components[leaf]={local};
 }
 return {inkFilters:{shared:{},components}};
}
function isCarrierSelection(value:readonly PaintLeaf[]|PresetDofSelection):value is readonly PaintLeaf[]{return Array.isArray(value);}
export function captureAutoColorPreset(world:World,origin:Origin|undefined,mode:AutoColorPresetMode,name:string,leaves?:readonly PaintLeaf[]|PresetDofSelection):AutoColorResponsePreset{
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],current=resolvedInkSettings(world,rule?.imageV2)??{};
 if(mode!=='image')throw Error('Retired auto-color presets are retained as data only.');
 if(leaves){
  if(!isCarrierSelection(leaves)){
   const settings=sparsePresetSettings(current,leaves);
   if(!Object.keys(settings.inkFilters!.components).length)throw Error('Select at least one supported DOF.');
   return structuredClone({name,partial:'dofs',enabled:false,manual:[],settings,paint:{}});
  }
  if(!leaves.length)throw Error('Unlock at least one carrier to save its configuration.');
  const settings=selectedPresetSettings(current,leaves),carrierUiEmission=selectedCarrierUiEmission(current,leaves);
  return structuredClone({name,partial:true,enabled:false,manual:[],settings,paint:{},...(carrierUiEmission?{carrierUiEmission}:{})});
 }
 const enabled=!!rule?.enabled&&!!rule.imageV2;
 const settings=presetSettings(world,current,enabled);
 return structuredClone({name,enabled,manual:rule?.manual??[],settings,paint:presetTypography(authoredTextPaint(world,origin))});
}

export function captureNamedAppearancePreset(world:World,origin:Origin|undefined,name:string):NamedAppearancePreset{
 return {name,appearance:captureAppearanceState(world,origin)};
}

/** The keys in the saved config are the boundary; no duplicate selection list. */
export function autoColorPresetLeaves(preset:AutoColorPreset):PaintLeaf[]{
 if(preset.appearance)return [];
 return [...new Set([...Object.keys(preset.settings.inkFilters?.components??{}),...Object.keys(preset.settings.glowProfiles??{})])] as PaintLeaf[];
}
const AUTO_CARRIER_PRESET_PREFIX='__carrier__:';
/** Stable internal key for an unnamed carrier preset; the visible label is its carrier icon set. */
function autoColorPresetCarrierIds(leaves:readonly PaintLeaf[]):string[]{
 return PAINT_CARRIERS.filter(carrier=>carrier.leaves.some(leaf=>leaves.includes(leaf))).map(carrier=>carrier.id);
}
export function autoCarrierPresetName(leaves:readonly PaintLeaf[]):string{
 const ids=autoColorPresetCarrierIds(leaves).sort();
 if(!ids.length)throw Error('Unlock at least one carrier to save its configuration.');
 return AUTO_CARRIER_PRESET_PREFIX+ids.join('.');
}
function isAutoCarrierPresetName(name:string){return name.startsWith(AUTO_CARRIER_PRESET_PREFIX);}
function isUnnamedCarrierPreset(preset:AutoColorPreset){return !!preset.partial&&isAutoCarrierPresetName(preset.name);}
export function filterAutoColorPresetsByCarriers(presets:readonly AutoColorPreset[],selected:readonly PaintLeaf[],available:readonly PaintLeaf[]=PAINT_LEAVES):AutoColorPreset[]{
 const required=autoColorPresetCarrierIds(selected),allowed=new Set(available);
 return presets.filter(preset=>{
  if(!preset.partial)return true;
  const leaves=autoColorPresetLeaves(preset);
  return leaves.every(leaf=>allowed.has(leaf))&&required.every(id=>autoColorPresetCarrierIds(leaves).includes(id));
 });
}
export function autoColorPresetOptionLabel(preset:AutoColorPreset):string{
 if(!preset.partial)return preset.name;
 const leaves=autoColorPresetLeaves(preset);
 const icons=PAINT_CARRIERS.filter(group=>group.leaves.some(leaf=>leaves.includes(leaf))).map(group=>group.icon).join(' ');
 const name=isUnnamedCarrierPreset(preset)?'':preset.name;
 return [icons,name].filter(Boolean).join(' ')||preset.name;
}
function autoColorPresetDescription(preset:AutoColorPreset):string{
 if(!preset.partial)return preset.name;
 const leaves=autoColorPresetLeaves(preset),groups=PAINT_CARRIERS.filter(group=>group.leaves.some(leaf=>leaves.includes(leaf))).map(group=>group.label);
 return [...groups,isUnnamedCarrierPreset(preset)?'':preset.name].filter(Boolean).join(' · ');
}
/** The dropdown reports the live authored values, never a separate history state. */
export function matchingAutoColorPreset(world:World,origin:Origin|undefined,mode:AutoColorPresetMode,presets:readonly AutoColorPreset[],preferred=''){
 let full:AutoColorResponsePreset|undefined,appearance:AppearanceState|undefined,settings:ImageV2Settings|undefined;
 const matches=(preset:AutoColorPreset)=>{
  if(preset.id)return false;
  if(preset.appearance)return sameValue(appearance??=appearanceStateView(world,origin),appearanceStateConfig(preset.appearance));
  if(preset.partial){
   settings??=resolvedInkSettings(world,world.appearance?.imageColors?.[autoColorKey(origin)]?.imageV2)??{};
   if(preset.partial==='dofs'){
    const selection=Object.fromEntries(Object.entries(preset.settings.inkFilters!.components).map(([leaf,b])=>[leaf,Object.keys(b!.local!)])) as PresetDofSelection;
    return sameValue(preset.settings,sparsePresetSettings(settings,selection));
   }
   const leaves=autoColorPresetLeaves(preset),carrierUiEmission=preset.carrierUiEmission===undefined?undefined:selectedCarrierUiEmission(settings,leaves);
   return sameValue(preset.settings,selectedPresetSettings(settings,leaves,preset.settings))&&sameValue(preset.carrierUiEmission,carrierUiEmission);
  }
  const current=full??=captureAutoColorPreset(world,origin,mode,'');
  return preset.enabled===current.enabled&&sameValue([...preset.manual].sort(),[...current.manual].sort())&&
   sameValue(presetSettings(world,preset.settings,preset.enabled),current.settings)&&sameValue(presetTypography(preset.paint),current.paint);
 };
 return (presets.find(p=>p.name===preferred&&matches(p))??presets.find(p=>p.name!==preferred&&matches(p)))?.name??'';
}

export function applyAutoColorPreset(world:World,origin:Origin|undefined,mode:AutoColorPresetMode,preset:AutoColorPreset){
 if(origin&&!locate(world,origin))throw Error('Auto-color destination no longer exists.');
 if(mode!=='image')throw Error('Retired auto-color presets are retained as data only.');
 if(preset.appearance){applyAppearanceState(world,preset.appearance,origin);return;}
 const key=autoColorKey(origin);
 if(preset.id){
  const keys=[...acEditableMaterialCarrierKeys(world,origin),...acEditableGlowCarrierKeys(world,origin)];if(!keys.length)throw Error('Unlock carriers to couple this reusable preset.');
  acApplyAppearance(world,acAssignInkFilterWorld(world,origin,keys,preset.id),origin);return;
 }
 if(preset.partial){
  if(!validPreset(preset,mode))throw Error('Invalid selected-carrier configuration.');
  // A capture is independent from its original shared filter. Restoring it
  // changes only the included carriers, not other links or source rules.
  if(!world.appearance?.imageColors?.[key]?.imageV2)configureImageColorRule(world,origin,{},false,true);
  const previous=world.appearance!.imageColors![key].imageV2!,saved=structuredClone(preset.settings);
  if(preset.partial==='dofs'){
   const resolved=resolvedInkSettings(world,previous)!;
   let profiles:InkFilterProfiles=resolved.inkFilters??{shared:{},components:{}};
   for(const leaf of PAINT_LEAVES){
    const local=saved.inkFilters?.components[leaf]?.local;if(!local)continue;
    const source=motifMapped(resolved,leaf)?'motif':'ordinary';
    const current=isInkLeaf(leaf)?captureInkResponse(resolved,source,leaf):captureGlowResponse(resolved,source,leaf);
    profiles=recallInkConfig(profiles,leaf,local,current);
   }
   acApplyAppearance(world,acGlowWorld(world,origin,previous.uiEmission??DEFAULT_UI_EMISSION,undefined,undefined,profiles),origin);
   return;
  }
  const inkFilters=saved.inkFilters||previous.inkFilters&&saved.glowProfiles?{shared:previous.inkFilters?.shared??{},components:{...previous.inkFilters?.components,...saved.inkFilters?.components}}:undefined;
  if(inkFilters&&saved.glowProfiles)for(const leaf of Object.keys(saved.glowProfiles))if(!saved.inkFilters?.components[leaf as PaintLeaf])delete inkFilters.components[leaf as PaintLeaf];
  const glowProfiles=saved.glowProfiles?{...previous.glowProfiles,...saved.glowProfiles}:undefined;
  let uiEmission=previous.uiEmission??DEFAULT_UI_EMISSION;
  if(preset.carrierUiEmission!==undefined){
   const retained={...uiEmission};delete retained.textEffect;delete retained.edgeThickness;delete retained.neutralEdgesOnly;
   uiEmission={...retained,...preset.carrierUiEmission};
  }
  acApplyAppearance(world,acGlowWorld(world,origin,uiEmission,glowProfiles,undefined,inkFilters),origin);
  return;
 }
 configureImageColorRule(world,origin,{uiEmission:structuredClone(preset.settings.uiEmission)},preset.enabled,true);
 const rule=world.appearance!.imageColors![key];
 // Replace the appearance snapshot, including absent overrides. Legacy presets
 // have only shared glow values; removing stale profiles restores inheritance.
 // Motif classification, hierarchy routing and edit locks remain independent.
 const {uiEmission:_emission,glowProfiles:_profiles,motifGlow:_motifGlow,paintTuning:_tuning,inkFilters:_filters,...retained}=rule.imageV2??{};
 const imageV2={...retained,...structuredClone(presetSettings(world,preset.settings,preset.enabled))};
 world.appearance!.imageColors={...world.appearance!.imageColors,[key]:{...rule,manual:[...preset.manual],imageV2}};
 const palette=origin?locate(world,origin)?.textAppearance?.palette:world.appearance?.text?.palette;
 // Synchronize already derived paint immediately; normal AC refresh remains authoritative.
 const paint:Paint={...preset.paint,...presetTypography(preset.paint)};
 if(palette){
  const {glowProfiles:_oldProfiles,motifGlow:_oldMotif,paintTuning:_oldTuning,inkFilters:_oldFilters,...retainedPalette}=palette;
  paint.palette={...retainedPalette,...imageV2Palette(imageV2)};
 }
 writePaint(world,origin?'nodeText':'text',origin?[origin]:[],paint,'automatic');
}

const emptyPresets:AutoColorPreset[]=[];
const readPresets=(world:World,mode:AutoColorPresetMode)=>world.scene?.autoColorPresets?.[mode]??emptyPresets;
function writePresets(world:World,mode:AutoColorPresetMode,presets:AutoColorPreset[]){
 world.scene??=defaultScene();
 world.scene.autoColorPresets={...world.scene.autoColorPresets,[mode]:presets};
}
/** Old preview origins are the only places that can read their own legacy data. */
export function readLegacyAutoColorPresets(storage:Pick<Storage,'getItem'>):AutoColorPresetCollection{
 const result:AutoColorPresetCollection={};
 for(const mode of AUTO_COLOR_PRESET_MODES){
  const raw=storage.getItem(storageKey(mode));if(raw===null)continue;
  const list:unknown=JSON.parse(raw);
  if(!Array.isArray(list)||!list.every(p=>validPreset(p,mode)))throw Error('Local auto-color presets could not be read. Existing data was preserved.');
  result[mode]=list;
 }
 if(!validAutoColorPresets(result))throw Error('Invalid local preset collection. Existing data was preserved.');
 return result;
}
export function recoverAutoColorPresets(world:World,legacy:AutoColorPresetCollection){
 if(!validAutoColorPresets(legacy))throw Error('Invalid local preset collection.');
 const current=world.scene?.autoColorPresets??{},merged=mergeAutoColorPresets(current,legacy);
 if(sameValue(current,merged))return;
 world.scene??=defaultScene();world.scene.autoColorPresets=merged;
}
/** Transfer just one mode's saved presets, independent of workspace compatibility. */
function transferableAutoColorPresets(world:World,mode:AutoColorPresetMode,storage?:Pick<Storage,'getItem'>){
 const raw=storage?.getItem(storageKey(mode));
 const legacy:unknown=raw==null?[]:JSON.parse(raw);
 if(!Array.isArray(legacy)||!legacy.every(p=>validPreset(p,mode)))throw Error('Local presets could not be read; original data is preserved.');
 const merged=mergeAutoColorPresets({[mode]:readPresets(world,mode)},{[mode]:legacy});
 return merged[mode]??[];
}
export function encodeAutoColorPresets(world:World,mode:AutoColorPresetMode,storage?:Pick<Storage,'getItem'>,names?:ReadonlySet<string>){
 const presets=transferableAutoColorPresets(world,mode,storage);
 return JSON.stringify({format:'omnia-auto-color-presets',version:1,mode,presets:names?presets.filter(p=>names.has(p.name)):presets});
}
export function importAutoColorPresets(world:World,mode:AutoColorPresetMode,source:string){
 const value=JSON.parse(source);
 if(value?.format!=='omnia-auto-color-presets'||value.version!==1||value.mode!==mode||!Array.isArray(value.presets)||
  !validAutoColorPresets({[mode]:value.presets}))throw Error('Incompatible preset file or mode. Nothing was imported.');
 recoverAutoColorPresets(world,{[mode]:value.presets});
}
type Host={read:()=>World;subscribe:(listener:()=>void)=>()=>void;change:(edit:(world:World)=>void)=>void;feedback:(message:string)=>void};
export function autoColorPresetControls(host:Host,body:HTMLElement,origin:Origin|undefined,mode:AutoColorPresetMode,
 attempt:(action:()=>void|Promise<void>)=>void){
 const row=document.createElement('div'),select=document.createElement('select'),name=document.createElement('input'),save=document.createElement('button'),remove=document.createElement('button'),recover=document.createElement('button'),copy=document.createElement('button'),paste=document.createElement('button');
 row.className='preset-row auto-color-preset-row';
 select.setAttribute('aria-label','Auto-color presets');const picker=dropdown(select);
 name.type='text';name.maxLength=100;name.placeholder='Optional name';name.setAttribute('aria-label','Preset name');
 save.type=remove.type='button';save.textContent='Save';remove.textContent='Delete';remove.title='Delete selected preset';remove.setAttribute('aria-label',remove.title);
 save.title='Save the underlined carrier combination; its name is optional.';
 const boundary=document.createElement('select');boundary.setAttribute('aria-label','Preset boundary');
 boundary.add(new Option('Underlined carriers','carriers'));boundary.add(new Option('Response','response'));boundary.add(new Option('Appearance','appearance'));boundary.value='carriers';
 const boundaryPicker=dropdown(boundary);
 const dofs=document.createElement('button'),dofPanel=document.createElement('div');dofs.type='button';dofs.textContent='DOFs…';dofs.setAttribute('aria-expanded','false');dofPanel.hidden=true;
 dofs.title='Choose the DOFs to capture, limited to those supported by every underlined carrier.';
 boundaryPicker.title='Save boundary: underlined carriers, whole response or whole appearance.';
 recover.type='button';recover.textContent='Recover local presets';
 recover.title='Import presets saved by older builds on this preview origin. Existing workspace presets are preserved.';
 let hasLegacy=false;try{hasLegacy=AUTO_COLOR_PRESET_MODES.some(mode=>localStorage.getItem(storageKey(mode))!==null);}catch{/* No access to old storage. */}
 recover.hidden=!hasLegacy;
 copy.type=paste.type='button';copy.textContent='Copy presets';paste.textContent='Paste presets';
 const copySelected=document.createElement('button'),copyPanel=document.createElement('div');
 copySelected.type='button';copySelected.textContent='Copy selected…';copySelected.setAttribute('aria-expanded','false');copyPanel.hidden=true;
 let presets:AutoColorPreset[]=[],visiblePresets:AutoColorPreset[]=[],shown='',shownInput='',previous:World|undefined,previousCarrierSignature='';
 const availableLeaves=origin?NODE_PAINT_LEAVES:PAINT_LEAVES;
 const unlocked=(world:World)=>[...new Set(unlockedPaintCarrierKeys(world.appearance?.imageColors?.[autoColorKey(origin)]).map(k=>paintKeyParts(k)[1]).filter(leaf=>availableLeaves.includes(leaf)))];
 let choices:{key:InkDof;input:HTMLInputElement;supported:boolean}[]=[],dofSelectionSignature='';
 function closeDofs(){
  choices=[];dofSelectionSignature='';dofPanel.replaceChildren();dofPanel.hidden=true;boundary.disabled=false;
  dofs.textContent='DOFs…';dofs.setAttribute('aria-expanded','false');
 }
 function sync(force=false,preferred=shown){
  const world=host.read(),next=readPresets(world,mode),leaves=unlocked(world),signature=[...leaves].sort().join('|');
  const listChanged=force||presets!==next||signature!==previousCarrierSignature;
  const modelChanged=!previous||previous.appearance!==world.appearance||!!origin&&previous.nodes!==world.nodes;
  if(!listChanged&&!modelChanged)return;
  previous=world;
  if(!dofPanel.hidden&&signature!==dofSelectionSignature)closeDofs();
  if(listChanged){
   presets=next;visiblePresets=filterAutoColorPresetsByCarriers(presets.filter(p=>!p.id),leaves,availableLeaves);
   select.replaceChildren(new Option('Presets… / Custom',''),...visiblePresets.map(p=>new Option(autoColorPresetOptionLabel(p),p.name)));
   previousCarrierSignature=signature;
  }
  const choice=matchingAutoColorPreset(world,origin,mode,visiblePresets,preferred),selected=visiblePresets.find(p=>p.name===choice);
  setDropdownValue(select,choice);picker.title=selected?autoColorPresetDescription(selected):'Presets… / Custom';
  // Do not discard an independently typed name on a model notification.
  if(name.value===shownInput)name.value=selected?(isUnnamedCarrierPreset(selected)?'':selected.name):'';
  shown=choice;shownInput=name.value;remove.disabled=!choice;dofs.disabled=!leaves.length;
  name.placeholder=dofPanel.hidden&&boundary.value==='carriers'?'Optional name':'Preset name';
  save.disabled=!dofPanel.hidden?!choices.some(choice=>choice.supported&&choice.input.checked):boundary.value==='carriers'&&!leaves.length;
  save.title=dofPanel.hidden&&boundary.value==='carriers'?'Save the underlined carrier combination; its name is optional.':'Save the selected preset boundary under this name.';
 }
 const transfer=document.createElement('div');transfer.className='auto-color-preset-transfer';
 transfer.append(recover,copy,copySelected,paste);
 row.append(picker,remove,name,save,boundaryPicker,dofs,transfer);body.append(row,dofPanel,copyPanel);
 sync(true);
 boundary.onchange=()=>{sync(true);name.value='';shownInput='';};
 dofs.onclick=()=>attempt(()=>{
  if(!dofPanel.hidden){closeDofs();sync(true);return;}
  const leaves=unlocked(host.read());
  if(!leaves.length)throw Error('Underline at least one carrier to select its DOFs.');
  const available=new Set(supportedInkDofs(leaves)),group=document.createElement('fieldset'),legend=document.createElement('legend');
  legend.textContent='DOFs supported by every underlined carrier';
  group.append(legend);group.style.display='flex';group.style.flexWrap='wrap';group.style.gap='.25rem .65rem';
  choices=[];
  for(const key of INK_DOF_KEYS){
   const input=document.createElement('input'),label=document.createElement('label');input.type='checkbox';
   const supported=available.has(key);
   const title=key==='stops'?'Proportional intensity':key==='uniform'?'Uniform intensity':key==='highlight'?'Khronos':key==='core'?'Core':key.replace(/([A-Z])/g,' $1').replace(/^./,c=>c.toUpperCase());
   input.disabled=!supported;label.style.opacity=supported?'':'0.38';
   label.append(input,title);group.append(label);choices.push({key,input,supported});
   input.onchange=()=>{save.disabled=!choices.some(choice=>choice.supported&&choice.input.checked);};
  }
  dofPanel.append(group);dofSelectionSignature=[...leaves].sort().join('|');
  boundary.disabled=true;dofPanel.hidden=false;dofs.textContent='Cancel DOFs';dofs.setAttribute('aria-expanded','true');
  name.placeholder='Preset name';save.disabled=true;
 });
 recover.onclick=()=>attempt(()=>{
  const legacy=readLegacyAutoColorPresets(localStorage);
  host.change(world=>recoverAutoColorPresets(world,legacy));
  sync(true);host.feedback('Local presets recovered into the workspace. Original local copies retained.');
 });
 copy.onclick=()=>attempt(async()=>{
  await navigator.clipboard.writeText(encodeAutoColorPresets(host.read(),mode,localStorage));
  host.feedback('Copied '+mode+' presets only.');
 });
 function closeCopyPanel(){
  copyPanel.replaceChildren();copyPanel.hidden=true;copySelected.setAttribute('aria-expanded','false');
 }
 copySelected.onclick=()=>attempt(()=>{
  if(!copyPanel.hidden){closeCopyPanel();return;}
  const list=transferableAutoColorPresets(host.read(),mode,localStorage);
  if(!list.length){host.feedback('No presets to copy.');return;}
  const group=document.createElement('fieldset'),legend=document.createElement('legend'),submit=document.createElement('button');
  legend.textContent='Select presets to copy';group.append(legend);
  group.style.display='flex';group.style.flexWrap='wrap';group.style.gap='.25rem .65rem';
  const names=new Set<string>();
  submit.type='button';
  const update=()=>{submit.textContent='Copy ('+names.size+')';submit.disabled=!names.size;};
  for(const preset of list){
   const label=document.createElement('label'),input=document.createElement('input');
   input.type='checkbox';label.append(input,autoColorPresetOptionLabel(preset));group.append(label);
   input.onchange=()=>{if(input.checked)names.add(preset.name);else names.delete(preset.name);update();};
  }
  submit.onclick=()=>attempt(async()=>{
   await navigator.clipboard.writeText(encodeAutoColorPresets(host.read(),mode,localStorage,names));
   closeCopyPanel();host.feedback('Selected presets copied.');
  });
  update();group.append(submit);copyPanel.append(group);copyPanel.hidden=false;copySelected.setAttribute('aria-expanded','true');
 });
 paste.onclick=()=>attempt(async()=>{
  const text=await navigator.clipboard.readText();
  host.change(world=>importAutoColorPresets(world,mode,text));
  sync(true);host.feedback('Presets imported. Other workspace data is unchanged.');
 });
 select.onchange=()=>attempt(()=>{
  const choice=select.value;
  if(!choice){sync(true);return;}
  const preset=readPresets(host.read(),mode).find(p=>p.name===choice);if(!preset)throw Error('Preset no longer exists.');
  try{host.change(world=>applyAutoColorPreset(world,origin,mode,preset));}
  finally{sync(true,choice);name.value=isUnnamedCarrierPreset(preset)?'':preset.name;shownInput=name.value;}
 });
 save.onclick=()=>attempt(()=>{
  const typedName=name.value.trim(),world=host.read(),carriers=unlocked(world);
  let label=typedName,leaves:readonly PaintLeaf[]|PresetDofSelection|undefined=undefined;
  if(!dofPanel.hidden){
   if(!typedName)throw Error('Enter a preset name for a DOF preset.');
   const selectedDofs=choices.filter(choice=>choice.supported&&choice.input.checked).map(choice=>choice.key);
   if(!selectedDofs.length)throw Error('Select at least one supported DOF.');
   const selection:Partial<Record<PaintLeaf,InkDof[]>>={};
   for(const leaf of carriers){const supported=selectedDofs.filter(key=>supportsInkDof(leaf,key));if(supported.length)selection[leaf]=supported;}
   leaves=selection;
  }else if(boundary.value==='carriers'){
   if(!carriers.length)throw Error('Underline at least one carrier to save its configuration.');
   leaves=carriers;
   if(!typedName)label=autoCarrierPresetName(carriers);
   else if(isAutoCarrierPresetName(typedName))throw Error('That name is reserved for unnamed carrier presets.');
  }else if(!typedName)throw Error('Enter a preset name.');
  const saved=[...readPresets(world,mode)],preset=dofPanel.hidden&&boundary.value==='appearance'?captureNamedAppearancePreset(world,origin,label):captureAutoColorPreset(world,origin,mode,label,leaves);
  if(!validPreset(preset,mode))throw Error('Current auto-color settings are invalid.');
  const index=saved.findIndex(p=>p.name===label);
  if(index>=0&&saved[index].id)throw Error('Edit the shared preset through Edit filter.');
  if(index>=0)saved[index]=preset;else saved.push(preset);
  host.change(world=>writePresets(world,mode,saved));closeDofs();sync(true,label);
  name.value=typedName;shownInput=name.value;
 });
 remove.onclick=()=>attempt(()=>{
  const choice=select.value,preset=readPresets(host.read(),mode).find(p=>p.name===choice);
  if(!preset||!choice||!confirm('Delete preset "'+autoColorPresetOptionLabel(preset)+'"?'))return;
  host.change(world=>{const current=readPresets(world,mode).find(p=>p.name===choice);if(current?.id&&inkPresetConsumers(world,current.id).length)throw Error('Uncouple this preset before deleting it.');writePresets(world,mode,readPresets(world,mode).filter(p=>p.name!==choice));});
  sync(true,'');
 });
 return host.subscribe(()=>sync());
}

import {DEFAULT_UI_EMISSION} from '../properties/uiEmission.ts';
import {imageV2Palette,type ImageV2Settings,type GlowEditTargets} from './imageV2Settings.ts';
import {resolvedInkSettings} from './presetInkLibrary.ts';
import type {PaletteSettings} from '../properties/textPalette.ts';
import {locate,type World,type Origin} from '../core/model.ts';
import {createInheritanceReader} from '../core/lattice.ts';
import {writePaint} from '../core/appearance.ts';
import {DEFAULT_BACKGROUND} from './defaultBackground.ts';
import type {SceneSignal} from './palette.ts';
import {imageColorCombo,matchedImageColors,comboPalette,type ImageColorCombo} from './colorCombo.ts';
import {AUTO_COLOR_CHANNELS,MOTIF_GLOW_CHANNELS,PAINT_LEAVES,isNativePaintLeaf,expandedMotifChannels,motifChannelSelected,motifAutoChannel,type MotifColorChannel,type AutoColorChannel,PAINT_SOURCES,paintSourceLeaves,paintLeafKey,type PaintLeaf,type PaintSource,type PaintLeafKey,type GlowLeaf} from './autoColorChannels.ts';
export type AutoColorRule={enabled:boolean;inherit?:boolean;manual:AutoColorChannel[];inactiveManual?:Partial<Record<'ac'|'motifs',AutoColorChannel[]>>;imageV2?:ImageV2Settings;acChannels?:readonly PaintLeaf[];paintLocks?:readonly PaintLeafKey[];paintLocksVersion?:1};
export function ruleAuto(rule:AutoColorRule|undefined,channel:AutoColorChannel){
 return !!rule?.enabled&&!!rule.imageV2&&!rule.manual.includes(channel)&&(channel!=='buttonBorder'||!rule.acChannels||rule.acChannels.includes(channel)||motifMappingChannel(rule,channel));
}
/** Effective activation is the union of the two sources. Legacy rules
 * retain their shared glow gate until the hierarchy is first edited. */
export function ruleAutoGlow(rule:AutoColorRule|undefined,leaf:GlowLeaf){
 if(isNativePaintLeaf(leaf)||!ruleAuto(rule,'textGlow'))return false;
 if(!rule?.acChannels)return true;
 return rule.acChannels.includes(leaf)||motifMappingChannel(rule,leaf);
}
export function paintLeafActive(rule:AutoColorRule|undefined,source:PaintSource,leaf:PaintLeaf){
 if(isNativePaintLeaf(leaf))return source==='ordinary'&&!!rule?.imageV2&&!!rule.acChannels?.includes(leaf);
 if(!rule?.enabled||!rule.imageV2)return false;
 const gate=motifAutoChannel(leaf);
 if(gate&&!ruleAuto(rule,gate))return false;
 const motif=motifMappingChannel(rule,leaf);
 return source==='motif'?motif:!motif&&(rule.acChannels?.includes(leaf)??(leaf==='checkbox'?ruleAuto(rule,'text'):!!gate));
}
export function textContourActive(rule?:AutoColorRule){return paintLeafActive(rule,'ordinary','textContour')||paintLeafActive(rule,'motif','textContour');}
export function paintLeafLocked(rule:AutoColorRule|undefined,source:PaintSource,leaf:PaintLeaf){
 // A legacy negative lock list predates the native carrier. It must not implicitly unlock it.
 if(isNativePaintLeaf(leaf)&&rule?.paintLocksVersion!==1)return true;
 return rule?.paintLocks?.includes(paintLeafKey(source,leaf))??!paintLeafActive(rule,source,leaf);
}
export function paintHierarchyKeys(source?:PaintSource,leaves?:readonly PaintLeaf[]):PaintLeafKey[]{
 return (source?[source]:PAINT_SOURCES).flatMap(s=>paintSourceLeaves(s).filter(c=>!leaves||leaves.includes(c)).map(c=>paintLeafKey(s,c)));
}
export function paintKeyParts(key:PaintLeafKey):[PaintSource,PaintLeaf]{return key.split(':') as [PaintSource,PaintLeaf];}
export function unlockedPaintKeys(rule?:AutoColorRule){return paintHierarchyKeys().filter(key=>!paintLeafLocked(rule,...paintKeyParts(key)));}
/** The unified AC editor treats both legacy source routes as one carrier. */
export function paintCarrierActive(rule:AutoColorRule|undefined,leaf:PaintLeaf){return paintLeafActive(rule,'ordinary',leaf)||paintLeafActive(rule,'motif',leaf);}
export function paintCarrierLocked(rule:AutoColorRule|undefined,leaf:PaintLeaf){
 if(isNativePaintLeaf(leaf))return paintLeafLocked(rule,'ordinary',leaf);
 if(rule?.paintLocks===undefined)return !paintCarrierActive(rule,leaf);
 const source=motifMappingChannel(rule,leaf)?'motif':'ordinary';return rule.paintLocks.includes(paintLeafKey(source,leaf));
}
/** One centered source field is shared by every active, unlocked AC carrier. */
export function patternSourceActive(rule:AutoColorRule|undefined,palette:Pick<PaletteSettings,'centerImagePixels'>|undefined,leaf:PaintLeaf){
 return !isNativePaintLeaf(leaf)&&!!palette?.centerImagePixels&&paintCarrierActive(rule,leaf)&&!paintCarrierLocked(rule,leaf);
}
export function patternSourceTargets(rule:AutoColorRule|undefined,palette:Pick<PaletteSettings,'centerImagePixels'>|undefined,leaves:readonly PaintLeaf[]=PAINT_LEAVES){
 return new Set(leaves.filter(leaf=>patternSourceActive(rule,palette,leaf)));
}
export function unlockedPaintCarrierKeys(rule?:AutoColorRule){return paintHierarchyKeys('ordinary').filter(key=>!paintCarrierLocked(rule,paintKeyParts(key)[1]));}
function installHierarchyRule(world:World,origin:Origin|undefined,ordinary:readonly PaintLeaf[],motif:readonly PaintLeaf[],locks:readonly PaintLeafKey[],enabledOverride?:boolean){
 const key=autoColorKey(origin),enabled=enabledOverride??(ordinary.some(leaf=>!isNativePaintLeaf(leaf))||motif.length>0);
 const motifChannels=motif.filter(leaf=>!isNativePaintLeaf(leaf));
 configureImageColorRule(world,origin,{motifMapping:motif.length>0,motifChannels},enabled,true);
 const rule=world.appearance!.imageColors![key];
 const nativeLocks=rule.paintLocksVersion===1||ordinary.some(isNativePaintLeaf);
 const automatic=new Set([...ordinary,...motif].map(motifAutoChannel));
 world.appearance!.imageColors={...world.appearance!.imageColors,[key]:{...rule,acChannels:ordinary,paintLocks:nativeLocks?locks:locks.filter(k=>!isNativePaintLeaf(paintKeyParts(k)[1])),...(nativeLocks?{paintLocksVersion:1 as const}:{}),manual:AUTO_COLOR_CHANNELS.filter(c=>!automatic.has(c))}};
 const palette=origin?locate(world,origin)?.textAppearance?.palette:world.appearance?.text?.palette;
 if(palette)writePaint(world,origin?'nodeText':'text',origin?[origin]:[],{palette:{...palette,motifMapping:motif.length>0,motifChannels,uiEmission:{...DEFAULT_UI_EMISSION,...palette.uiEmission,enabled}}},'automatic');
}
export function setPaintHierarchyActive(world:World,origin:Origin|undefined,keys:readonly PaintLeafKey[],on:boolean){
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)];
 if(!origin&&keys.length&&keys.every(k=>isNativePaintLeaf(paintKeyParts(k)[1]))){
  const key=autoColorKey(origin);
  if(!rule?.imageV2)configureImageColorRule(world,origin,{},false,true);
  const before=world.appearance!.imageColors![key];
  const current=before.acChannels??(rule?.imageV2?paintSourceLeaves('ordinary').filter(leaf=>paintLeafActive({...before,enabled:true},'ordinary',leaf)):[]);
  const active=new Set(current);
  for(const k of keys){const [source,leaf]=paintKeyParts(k);if(source==='ordinary'){if(on)active.add(leaf);else active.delete(leaf);}}
  const locks=paintHierarchyKeys().filter(k=>paintLeafLocked(rule,...paintKeyParts(k)));
  world.appearance!.imageColors={...world.appearance!.imageColors,[key]:{...before,acChannels:[...active],paintLocks:locks,paintLocksVersion:1}};
  return;
 }
 const ordinary=paintSourceLeaves('ordinary').filter(c=>paintLeafActive(rule,'ordinary',c)),motif=paintSourceLeaves('motif').filter(c=>paintLeafActive(rule,'motif',c));
 const edit=new Set(keys),locks=paintHierarchyKeys().filter(k=>paintLeafLocked(rule,...paintKeyParts(k)));
 // One active color source per paint leaf. Explicit activation transfers ownership;
 // deactivation only affects the requested source. Locks and saved profiles are independent.
 const next=(source:PaintSource,previous:PaintLeaf[])=>paintSourceLeaves(source).filter(c=>{
  const other=source==='ordinary'?'motif':'ordinary';
  if(on&&edit.has(paintLeafKey(other,c))&&(source==='ordinary'||!edit.has(paintLeafKey(source,c))))return false;
  if(edit.has(paintLeafKey(source,c)))return on;
  return previous.includes(c);
 });
 installHierarchyRule(world,origin,next('ordinary',ordinary),next('motif',motif),locks);
}
export function setPaintHierarchyLocked(world:World,origin:Origin|undefined,keys:readonly PaintLeafKey[],locked:boolean,exclusive=false){
 const key=autoColorKey(origin),before=world.appearance?.imageColors?.[key];
 if(!before?.imageV2)configureImageColorRule(world,origin,{},false,true);
 const rule=world.appearance!.imageColors![key],edit=new Set(keys);
 const nativeLocks=rule.paintLocksVersion===1||keys.some(k=>isNativePaintLeaf(paintKeyParts(k)[1]));
 const locks=paintHierarchyKeys().filter(k=>(nativeLocks||!isNativePaintLeaf(paintKeyParts(k)[1]))&&(edit.has(k)?locked:exclusive||paintLeafLocked(before,...paintKeyParts(k))));
 world.appearance!.imageColors={...world.appearance!.imageColors,[key]:{...rule,paintLocks:locks,...(nativeLocks?{paintLocksVersion:1 as const}:{})}};
}
/** Editing selection is independent of paint activation. Plain selection
 * isolates the requested subtree; additive selection toggles it in place. */
export function togglePaintHierarchyEditing(world:World,origin:Origin|undefined,keys:readonly PaintLeafKey[],additive=false){
 if(!keys.length)return;
 const before=world.appearance?.imageColors?.[autoColorKey(origin)],selected=new Set(unlockedPaintKeys(before));
 const allEditable=keys.every(k=>selected.has(k));
 const clear=allEditable&&(additive||selected.size===new Set(keys).size);
 setPaintHierarchyLocked(world,origin,keys,clear,!additive);
}
/** Activation and edit locks for the single AC carrier, including legacy M state. */
export function setPaintCarrierActive(world:World,origin:Origin|undefined,keys:readonly PaintLeafKey[],on:boolean){
 if(keys.length&&keys.every(k=>isNativePaintLeaf(paintKeyParts(k)[1]))){setPaintHierarchyActive(world,origin,keys,on);return;}
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],edit=new Set(keys);
 const locks=paintHierarchyKeys('ordinary').filter(k=>paintCarrierLocked(rule,paintKeyParts(k)[1]));
 const active=paintSourceLeaves('ordinary').filter(leaf=>edit.has(paintLeafKey('ordinary',leaf))?on:paintCarrierActive(rule,leaf));
 installHierarchyRule(world,origin,active,[],locks);
}
export function setPaintCarrierLocked(world:World,origin:Origin|undefined,keys:readonly PaintLeafKey[],locked:boolean,exclusive=false){
 if(keys.length&&keys.every(k=>isNativePaintLeaf(paintKeyParts(k)[1]))){setPaintHierarchyLocked(world,origin,keys,locked,exclusive);return;}
 const key=autoColorKey(origin),before=world.appearance?.imageColors?.[key];
 if(!before?.imageV2)configureImageColorRule(world,origin,{},false,true);
 const rule=world.appearance!.imageColors![key],edit=new Set(keys);
 const locks=paintHierarchyKeys('ordinary').filter(k=>edit.has(k)?locked:exclusive||paintCarrierLocked(before,paintKeyParts(k)[1]));
 const active=paintSourceLeaves('ordinary').filter(leaf=>paintCarrierActive(rule,leaf));
 installHierarchyRule(world,origin,active,[],locks,rule.enabled);
}
export function togglePaintCarrierEditing(world:World,origin:Origin|undefined,keys:readonly PaintLeafKey[],additive=false){
 if(!keys.length)return;
 const before=world.appearance?.imageColors?.[autoColorKey(origin)],selected=new Set(unlockedPaintCarrierKeys(before));
 const allEditable=keys.every(k=>selected.has(k)),clear=allEditable&&(additive||selected.size===new Set(keys).size);
 setPaintCarrierLocked(world,origin,keys,clear,!additive);
}
export function setAutoColorChannel(world:World,origin:Origin|undefined,channel:AutoColorChannel,automatic:boolean,exclusive=false){
 const key=autoColorKey(origin);
 if(world.appearance?.imageColors?.[key]?.acChannels){
  const keys=paintSourceLeaves('ordinary').filter(c=>motifAutoChannel(c)===channel).map(c=>paintLeafKey('ordinary',c));
  setPaintHierarchyActive(world,origin,keys,automatic);return;
 }
 if(!world.appearance?.imageColors?.[key]?.imageV2)configureImageV2(world,origin,{},automatic);
 const rule=world.appearance!.imageColors![key];
 world.appearance!.imageColors={...world.appearance!.imageColors,[key]:{
  ...rule,enabled:automatic||rule.enabled,
  manual:automatic?(exclusive?AUTO_COLOR_CHANNELS.filter(c=>c!==channel):rule.manual.filter(c=>c!==channel)):[...new Set([...rule.manual,channel])],
 }};
}
export const autoColorKey=(origin?:Origin)=>origin?JSON.stringify(origin):'default';
export function configureImageColorRule(world:World,origin:Origin|undefined,delta:ImageV2Settings={},enabled?:boolean,preserveChannels=false){
 if(origin&&!locate(world,origin))throw Error('Image V2 destination no longer exists.');
 const key=autoColorKey(origin),previous=world.appearance?.imageColors?.[key];
 const switching=!previous?.imageV2;
 const active=enabled??previous?.enabled??true;
 const imageV2={...previous?.imageV2,...delta,uiEmission:{...DEFAULT_UI_EMISSION,...previous?.imageV2?.uiEmission,...delta.uiEmission,enabled:active}};
 delete imageV2.uiEmissionV4;
 let manual=switching?[]:previous.manual;
 if(enabled===true&&!preserveChannels)manual=manual.filter(channel=>channel!=='text'&&channel!=='textGlow');
 if(switching)writePaint(world,origin?'nodeText':'text',origin?[origin]:[],{palette:undefined},'automatic');
 world.appearance??={};
 world.appearance.imageColors={...world.appearance.imageColors,[key]:{
  ...previous,enabled:active,manual,imageV2,
 }};
}
/** Existing V2 callers keep the same rule owner and persisted schema. */
export const configureImageV2=configureImageColorRule;
/** Motif classification is a source choice, never a renderer choice. */
export function motifMappingEnabled(rule?:AutoColorRule){return !!rule?.imageV2?.motifMapping;}
export function motifMappingChannel(rule:AutoColorRule|undefined,channel:MotifColorChannel|PaintLeaf){
 return motifMappingEnabled(rule)&&motifChannelSelected(rule?.imageV2?.motifChannels,channel);
}
export function configureMotifMapping(world:World,origin:Origin|undefined,delta:ImageV2Settings={},enabled?:boolean){
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],current=rule?.imageV2;
 if(rule?.acChannels){
  configureImageColorRule(world,origin,delta,rule.enabled,true);
  if(enabled!==undefined)setPaintHierarchyActive(world,origin,paintHierarchyKeys('motif'),enabled);
  return;
 }
 const channels=current?.motifChannels?.length?current.motifChannels:expandedMotifChannels();
 const activate=enabled===true||delta.repeatMotifs===true||delta.centerImagePixels===true;
 configureImageColorRule(world,origin,{...delta,...(enabled===undefined?{}:{motifMapping:enabled,motifChannels:channels})},activate?true:rule?.enabled??false,true);
}
export function setMotifMappingChannel(world:World,origin:Origin|undefined,channel:MotifColorChannel,automatic:boolean){
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],active=motifMappingEnabled(rule);
 if(rule?.acChannels){setPaintHierarchyActive(world,origin,paintHierarchyKeys('motif',channel==='textGlow'?MOTIF_GLOW_CHANNELS:[channel]),automatic);return;}
 if(!active&&!automatic)return;
 const previous=active?expandedMotifChannels(rule?.imageV2?.motifChannels):[];
 const targets:readonly MotifColorChannel[]=channel==='textGlow'?MOTIF_GLOW_CHANNELS:[channel];
 const channels=automatic?[...new Set([...previous,...targets])]:previous.filter(c=>!targets.includes(c));
 configureImageColorRule(world,origin,{motifMapping:channels.length>0,motifChannels:channels},automatic?true:rule?.enabled??false,true);
 if(automatic){
  if(channel==='checkbox'||channel==='textContour'){
   if(!rule?.enabled)world.appearance!.imageColors![autoColorKey(origin)].manual=[...AUTO_COLOR_CHANNELS];
  }else{
   const acChannel=motifAutoChannel(channel)!;
   setAutoColorChannel(world,origin,acChannel,true,!rule?.enabled);
  }
 }
}
/** The same target selection drives editing and participation. A mixed
 * checkbox reflects the selected consumers, never a new saved state. */
export type PaintRoute='enabled'|MotifColorChannel;
export function selectedPaintRouteValues(rule:AutoColorRule|undefined,targets:GlowEditTargets,route:PaintRoute):boolean[]{
 if(route==='enabled')return [...(targets.ordinary?[!!rule?.enabled&&!!rule.imageV2]:[]),...(targets.motif?[motifMappingEnabled(rule)]:[])];
 const auto=motifAutoChannel(route),motifRoutes=route==='textGlow'?MOTIF_GLOW_CHANNELS:[route];
 return [...(targets.ordinary&&auto&&(!MOTIF_GLOW_CHANNELS.some(c=>c===route))?[ruleAuto(rule,auto)]:[]),...(targets.motif?motifRoutes.map(c=>motifMappingChannel(rule,c)):[])];
}
export function setSelectedPaintRoute(world:World,origin:Origin|undefined,targets:GlowEditTargets,route:PaintRoute,on:boolean){
 if(route==='enabled'){
  // Motif mapping depends on AC being active; pause motifs before pausing
  // AC, and enable AC before restoring motif routes.
  if(on&&targets.ordinary)configureImageColorRule(world,origin,{},true,true);
  if(targets.motif)configureMotifMapping(world,origin,{},on);
  if(!on&&targets.ordinary)configureImageColorRule(world,origin,{},false,true);
  return;
 }
 // Motif selection already enables its prerequisite AC route. Do it first
 // so activation from a blank workspace does not enroll unrelated paint.
 if(targets.motif)setMotifMappingChannel(world,origin,route,on);
 const auto=motifAutoChannel(route);
 if(targets.ordinary&&auto&&!MOTIF_GLOW_CHANNELS.some(c=>c===route)){
  const rule=world.appearance?.imageColors?.[autoColorKey(origin)];
  if(on&&!rule?.enabled){
   configureImageColorRule(world,origin,{},true,true);
   setAutoColorChannel(world,origin,auto,true,true);
  }else if(rule?.imageV2)setAutoColorChannel(world,origin,auto,on);
 }
}
const ruleSettings=(world:World,rule?:AutoColorRule)=>imageV2Palette(resolvedInkSettings(world,rule?.imageV2));
function autoImageReader(world:World){let nodes:Map<string,World['nodes'][number]>|undefined;let inherit:ReturnType<typeof createInheritanceReader>|undefined;return(key:string)=>{if(key==='default')return world.scene?world.scene.image:DEFAULT_BACKGROUND.id;nodes??=new Map(world.nodes.map(node=>[JSON.stringify(node.origin),node]));const node=nodes.get(key);if(!node)return null;const actual=(inherit??=createInheritanceReader(world))(node);return actual.scene!==undefined?actual.scene:world.scene?world.scene.image:DEFAULT_BACKGROUND.id;};}
export const autoColorImage=(world:World,key:string)=>autoImageReader(world)(key);

/** AC wallpaper sampling and palette publication; crop-derived pattern selection is a separate consumer. */
/** One serial analysis queue, cached by source image; results are checked again before applying. */
export function createAutoColors(host:{read:()=>World;change:(edit:(world:World)=>void)=>void;sample:(image:string)=>Promise<SceneSignal>;error:(error:unknown)=>void}){
 let closed=false,queue=Promise.resolve();const wanted=new Map<string,string>(),cache=new Map<string,Promise<ImageColorCombo>&{resolved?:ImageColorCombo}>();
 function update(){if(closed)return;const world=host.read(),rules=world.appearance?.imageColors??{},imageFor=autoImageReader(world);
  for(const key of wanted.keys())if(!rules[key]?.enabled||!rules[key]?.imageV2)wanted.delete(key);
  for(const [key,rule]of Object.entries(rules)){if(!rule.enabled||!rule.imageV2)continue;const image=imageFor(key);if(!image){wanted.delete(key);continue;}const stamp=JSON.stringify([image,ruleSettings(world,rule)]);if(wanted.get(key)===stamp)continue;wanted.set(key,stamp);
   queue=queue.then(async()=>{if(closed||wanted.get(key)!==stamp)return;try{
    let pending=cache.get(image);if(!pending){pending=host.sample(image).then(imageColorCombo);cache.set(image,pending);if(cache.size>32)cache.delete(cache.keys().next().value!);}const sampled=await pending;const result=pending as Promise<ImageColorCombo>&{resolved?:ImageColorCombo};if(result.resolved!==sampled){result.resolved=sampled;}
    const current=host.read(),active=current.appearance?.imageColors?.[key];if(closed||wanted.get(key)!==stamp||!active?.enabled||!active.imageV2||autoColorImage(current,key)!==image)return;
    const settings=ruleSettings(current,active),combo=matchedImageColors(sampled,settings,image??undefined);
    const origin=key==='default'?undefined:JSON.parse(key) as Origin;if(origin&&!locate(current,origin))return;
    const palette=comboPalette(combo,settings),textTarget=origin?'nodeText' as const:'text' as const;
    if(JSON.stringify(origin?locate(current,origin)?.textAppearance?.palette:current.appearance?.text?.palette)===JSON.stringify(palette))return;
    host.change(next=>writePaint(next,textTarget,origin?[origin]:[],{palette},'automatic'));
   }catch(error){if(image&&!cache.get(image)?.resolved)cache.delete(image);if(!closed&&wanted.get(key)===stamp){wanted.delete(key);host.error(error);}}});
  }
 }
 const sampled=(world:World,origin:Origin|undefined)=>{const image=autoColorImage(world,autoColorKey(origin));return image?cache.get(image)?.resolved:undefined;};
 function preview(world:World,origin:Origin|undefined,settings:PaletteSettings){
  const manual=world.appearance?.imageColors?.[autoColorKey(origin)]?.manual;
  if(closed)return;
  const sample=sampled(world,origin);if(!sample)return;
  settings=resolvedInkSettings(world,settings)!;
  const combo=matchedImageColors(sample,settings,autoColorImage(world,autoColorKey(origin))??undefined);
  return {...(manual?.includes('text')?{}:{color:combo.text}),...(manual?.includes('textGlow')?{}:{glowColor:combo.textGlow}),palette:comboPalette(combo,settings)};
 }
 return {preview,update,settle:()=>queue,dispose(){closed=true;wanted.clear();cache.clear();}};
}

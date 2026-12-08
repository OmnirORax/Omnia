import {activeUiEmission} from '../properties/uiEmission.ts';
import {imageV2Palette,type ImageV2Settings} from './imageV2Settings.ts';
import type {PaletteSettings} from '../properties/textPalette.ts';
import {locate,type World,type Origin} from '../core/model.ts';
import {createInheritanceReader} from '../core/lattice.ts';
import {writePaint} from '../core/appearance.ts';
import {DEFAULT_BACKGROUND} from './defaultBackground.ts';
import type {SceneSignal} from './palette.ts';
import {motifCandidates,imageColorCombo,matchedImageColors,comboPalette,type ImageColorCombo} from './colorCombo.ts';
import {AUTO_COLOR_CHANNELS,type AutoColorChannel} from './autoColorChannels.ts';
type ColorMode='ac'|'motifs';
export type AutoColorRule={enabled:boolean;inherit?:boolean;manual:AutoColorChannel[];inactiveManual?:Partial<Record<ColorMode,AutoColorChannel[]>>;imageV2?:ImageV2Settings};
const colorMode=(settings?:ImageV2Settings):ColorMode=>activeUiEmission(settings)?'ac':'motifs';
export function ruleAuto(rule:AutoColorRule|undefined,channel:AutoColorChannel){
 return !!rule?.enabled&&!!rule.imageV2&&!rule.manual.includes(channel);
}
export function setAutoColorChannel(world:World,origin:Origin|undefined,channel:AutoColorChannel,automatic:boolean,exclusive=false){
 const key=autoColorKey(origin);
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
 const imageV2={...previous?.imageV2,...delta},beforeMode=colorMode(previous?.imageV2),afterMode=colorMode(imageV2);
 const modeChanged=!switching&&beforeMode!==afterMode;
 const inactiveManual=modeChanged?{...previous.inactiveManual,[beforeMode]:previous.manual}:previous?.inactiveManual;
 let manual=switching?[]:modeChanged?inactiveManual?.[afterMode]??[]:previous.manual;
 if(enabled===true&&!modeChanged&&!preserveChannels)manual=manual.filter(channel=>channel!=='text'&&channel!=='textGlow');
 if(switching)writePaint(world,origin?'nodeText':'text',origin?[origin]:[],{palette:undefined},'automatic');
 world.appearance??={};
 world.appearance.imageColors={...world.appearance.imageColors,[key]:{
  ...previous,enabled:enabled??previous?.enabled??true,manual,...(inactiveManual?{inactiveManual}:{}),imageV2,
 }};
}
/** Existing V2 callers keep the same rule owner and persisted schema. */
export const configureImageV2=configureImageColorRule;
/** The master and individual motif controls share the same mode transition. */
export function configureMotifMapping(world:World,origin:Origin|undefined,delta:ImageV2Settings={},enabled?:boolean){
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],current=rule?.imageV2;
 const switching=enabled===true&&!!activeUiEmission(current);
 configureImageColorRule(world,origin,switching?{...delta,...(current?.uiEmission?{uiEmission:{...current.uiEmission,enabled:false}}:{}),...(current?.uiEmissionV4?{uiEmissionV4:{...current.uiEmissionV4,enabled:false}}:{})}:delta,switching&&rule?.enabled?undefined:enabled,true);
}
export function motifMappingEnabled(rule?:AutoColorRule){return !!rule?.enabled&&!!rule.imageV2&&!activeUiEmission(rule.imageV2);}
export function setMotifMappingChannel(world:World,origin:Origin|undefined,channel:AutoColorChannel,automatic:boolean){
 const active=motifMappingEnabled(world.appearance?.imageColors?.[autoColorKey(origin)]);
 if(!active){if(!automatic)return;configureMotifMapping(world,origin,{},true);}
 setAutoColorChannel(world,origin,channel,automatic,!active);
}
const ruleSettings=(rule?:AutoColorRule)=>imageV2Palette(rule?.imageV2);
function autoImageReader(world:World){let nodes:Map<string,World['nodes'][number]>|undefined;let inherit:ReturnType<typeof createInheritanceReader>|undefined;return(key:string)=>{if(key==='default')return world.scene?world.scene.image:DEFAULT_BACKGROUND.id;nodes??=new Map(world.nodes.map(node=>[JSON.stringify(node.origin),node]));const node=nodes.get(key);if(!node)return null;const actual=(inherit??=createInheritanceReader(world))(node);return actual.scene!==undefined?actual.scene:world.scene?world.scene.image:DEFAULT_BACKGROUND.id;};}
export const autoColorImage=(world:World,key:string)=>autoImageReader(world)(key);

/** One serial analysis queue, cached by source image; results are checked again before applying. */
export function createAutoColors(host:{read:()=>World;change:(edit:(world:World)=>void)=>void;sample:(image:string)=>Promise<SceneSignal>;error:(error:unknown)=>void}){
 let closed=false,queue=Promise.resolve();const wanted=new Map<string,string>(),cache=new Map<string,Promise<ImageColorCombo>&{resolved?:ImageColorCombo}>(),listeners=new Set<()=>void>();
 function update(){if(closed)return;const world=host.read(),rules=world.appearance?.imageColors??{},imageFor=autoImageReader(world);
  for(const key of wanted.keys())if(!rules[key]?.enabled||!rules[key]?.imageV2)wanted.delete(key);
  for(const [key,rule]of Object.entries(rules)){if(!rule.enabled||!rule.imageV2)continue;const image=imageFor(key);if(!image){wanted.delete(key);continue;}const stamp=JSON.stringify([image,ruleSettings(rule)]);if(wanted.get(key)===stamp)continue;wanted.set(key,stamp);
   queue=queue.then(async()=>{if(closed||wanted.get(key)!==stamp)return;try{
    let pending=cache.get(image);if(!pending){pending=host.sample(image).then(imageColorCombo);cache.set(image,pending);if(cache.size>32)cache.delete(cache.keys().next().value!);}const sampled=await pending;const result=pending as Promise<ImageColorCombo>&{resolved?:ImageColorCombo};if(result.resolved!==sampled){result.resolved=sampled;if(!closed)for(const listener of listeners)listener();}
    const current=host.read(),active=current.appearance?.imageColors?.[key];if(closed||wanted.get(key)!==stamp||!active?.enabled||!active.imageV2||autoColorImage(current,key)!==image)return;
    const settings=ruleSettings(active),combo=matchedImageColors(sampled,settings,image??undefined);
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
  const combo=matchedImageColors(sample,settings,autoColorImage(world,autoColorKey(origin))??undefined);
  return {...(manual?.includes('text')?{}:{color:combo.text}),...(manual?.includes('textGlow')?{}:{glowColor:combo.textGlow}),palette:comboPalette(combo,settings)};
 }
 return {subscribe(listener:()=>void){listeners.add(listener);return()=>{listeners.delete(listener);};},motifs(world:World,origin?:Origin,override?:PaletteSettings){const settings=override??ruleSettings(world.appearance?.imageColors?.[autoColorKey(origin)]),sample=sampled(world,origin);return sample?motifCandidates(sample.source,settings):[];},preview,update,settle:()=>queue,dispose(){closed=true;wanted.clear();cache.clear();listeners.clear();}};
}

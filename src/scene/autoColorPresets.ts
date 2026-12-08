import {sameValue} from '../core/equality.ts';
import {autoColorKey,configureImageColorRule} from './autoColors.ts';
import {type ImageV2Settings} from './imageV2Settings.ts';
import {DEFAULT_UI_EMISSION,DEFAULT_AC_GLOW,activeUiEmission} from '../properties/uiEmission.ts';
import {DEFAULT_UI_EMISSION_V4} from '../properties/uiEmissionV4.ts';
import {authoredTextPaint,writePaint} from '../core/appearance.ts';
import {locate,type World,type Origin} from '../core/model.ts';
import type {Paint} from '../properties/visual.ts';
import {defaultScene} from './state.ts';
import {AUTO_COLOR_PRESET_MODES,mergeAutoColorPresets,validAutoColorPresets,validPreset,type AutoColorPresetCollection,type AutoColorPreset,type AutoColorPresetMode} from './autoColorPresetData.ts';
export type {AutoColorPreset,AutoColorPresetMode} from './autoColorPresetData.ts';

const storageKey=(mode:AutoColorPresetMode)=>'omnia.autoColorPresets.'+mode;

export function captureAutoColorPreset(world:World,origin:Origin|undefined,mode:AutoColorPresetMode,name:string):AutoColorPreset{
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],current=rule?.imageV2??{};
 const {uiEmission,uiEmissionV4,...v2}=current;
 const active=activeUiEmission(current);
 const enabled=!!rule?.enabled&&!!rule.imageV2&&(mode==='image-v2'?!active:mode==='image-v4'?!!active?.v4:!!active&&!active.v4);
 const settings:ImageV2Settings=mode==='image-v2'?v2:mode==='image-v4'?
  {uiEmissionV4:{...DEFAULT_UI_EMISSION_V4,...uiEmissionV4,enabled}}:
  {uiEmission:{...DEFAULT_UI_EMISSION,...uiEmission,enabled,glow:{...DEFAULT_AC_GLOW,...uiEmission?.glow}}};
 const {font,fontName,fontSize,embolden,color,glowColor,glow,glowSpread}=authoredTextPaint(world,origin);
 const paint:Paint={font,fontName,fontSize,embolden,...(mode==='image-v2'?{color,glowColor,glow,glowSpread}:{})};
 const modeKey=mode==='image-v2'?'motifs':'ac',activeKey=active?'ac':'motifs';
 return structuredClone({name,enabled,manual:(modeKey===activeKey?rule?.manual:rule?.inactiveManual?.[modeKey])??[],settings,paint});
}

/** The dropdown reports the live authored values, never a separate history state. */
export function matchingAutoColorPreset(world:World,origin:Origin|undefined,mode:AutoColorPresetMode,presets:readonly AutoColorPreset[],preferred=''){
 const current=captureAutoColorPreset(world,origin,mode,'');
 const matches=(preset:AutoColorPreset)=>preset.enabled===current.enabled&&
  sameValue([...preset.manual].sort(),[...current.manual].sort())&&
  sameValue(preset.settings,current.settings)&&sameValue(preset.paint,current.paint);
 return (presets.find(p=>p.name===preferred&&matches(p))??presets.find(matches))?.name??'';
}

export function applyAutoColorPreset(world:World,origin:Origin|undefined,mode:AutoColorPresetMode,preset:AutoColorPreset){
 if(origin&&!locate(world,origin))throw Error('Auto-color destination no longer exists.');
 const key=autoColorKey(origin),before=world.appearance?.imageColors?.[key],current=before?.imageV2??{};
 const {uiEmission,uiEmissionV4,...v2}=current;
 // Keep other versions' parameters, but deactivate their rendering when
 // restoring this version. Replace (not merge) the saved version's settings.
 const settings:ImageV2Settings={
  ...(mode==='image-v2'?preset.settings:v2),
  ...(mode==='image'?{uiEmission:preset.settings.uiEmission}:uiEmission?{uiEmission:{...uiEmission,enabled:false}}:{}),
  ...(mode==='image-v4'?{uiEmissionV4:preset.settings.uiEmissionV4}:uiEmissionV4?{uiEmissionV4:{...uiEmissionV4,enabled:false}}:{}),
 };
 configureImageColorRule(world,origin,settings);
 const rule=world.appearance!.imageColors![key];
 world.appearance!.imageColors={...world.appearance!.imageColors,[key]:{...rule,enabled:preset.enabled,manual:[...preset.manual],imageV2:structuredClone(settings)}};
 writePaint(world,origin?'nodeText':'text',origin?[origin]:[],{...preset.paint,fontName:preset.paint.fontName},'automatic');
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
export function encodeAutoColorPresets(world:World,mode:AutoColorPresetMode,storage?:Pick<Storage,'getItem'>){
 const raw=storage?.getItem(storageKey(mode));
 const legacy:unknown=raw==null?[]:JSON.parse(raw);
 if(!Array.isArray(legacy)||!legacy.every(p=>validPreset(p,mode)))throw Error('Local presets could not be read; original data is preserved.');
 const merged=mergeAutoColorPresets({[mode]:readPresets(world,mode)},{[mode]:legacy});
 return JSON.stringify({format:'omnia-auto-color-presets',version:1,mode,presets:merged[mode]??[]});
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
 row.className='preset-row';row.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:4px;width:100%';
 select.setAttribute('aria-label','Auto-color presets');select.style.cssText='flex:1;min-width:0';
 name.type='text';name.placeholder='Preset name';name.setAttribute('aria-label','Preset name');name.style.cssText='flex:1;min-width:0';
 save.type=remove.type='button';save.textContent='Save';remove.textContent='×';remove.title='Delete selected preset';remove.setAttribute('aria-label',remove.title);
 save.title='Save current scene auto-color settings under this name; an existing name updates that preset.';
 recover.type='button';recover.textContent='Recover local presets';
 recover.title='Import presets saved by older builds on this preview origin. Existing workspace presets are preserved.';
 let hasLegacy=false;try{hasLegacy=AUTO_COLOR_PRESET_MODES.some(mode=>localStorage.getItem(storageKey(mode))!==null);}catch{/* No access to old storage. */}
 recover.hidden=!hasLegacy;
 copy.type=paste.type='button';copy.textContent='Copy presets';paste.textContent='Paste presets';
 let presets:AutoColorPreset[]=[],shown='',previous:World|undefined;
 function sync(force=false,preferred=shown){
  const world=host.read();
  const next=readPresets(world,mode);
  if(!force&&previous&&previous.appearance===world.appearance&&(!origin||previous.nodes===world.nodes)&&presets===next)return;
  previous=world;
  if(presets!==next||force){presets=next;select.replaceChildren(new Option('Presets… / Custom',''),...presets.map(p=>new Option(p.name,p.name)));}
  const choice=matchingAutoColorPreset(world,origin,mode,presets,preferred);
  select.value=choice;
  // Do not discard an independently typed name on a model notification.
  if(name.value===shown)name.value=choice;
  shown=choice;remove.disabled=!choice;
 }
 row.append(select,name,save,remove,recover,copy,paste);body.append(row);sync(true);
 recover.onclick=()=>attempt(()=>{
  const legacy=readLegacyAutoColorPresets(localStorage);
  host.change(world=>recoverAutoColorPresets(world,legacy));
  sync(true);host.feedback('Local presets recovered into the workspace. Original local copies retained.');
 });
 copy.onclick=()=>attempt(async()=>{
  await navigator.clipboard.writeText(encodeAutoColorPresets(host.read(),mode,localStorage));
  host.feedback('Copied '+mode+' presets only.');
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
  finally{sync(true,choice);}
 });
 save.onclick=()=>attempt(()=>{
  const label=name.value.trim();if(!label)throw Error('Enter a preset name.');
  const saved=[...readPresets(host.read(),mode)],preset=captureAutoColorPreset(host.read(),origin,mode,label);
  if(!validPreset(preset,mode))throw Error('Current auto-color settings are invalid.');
  const index=saved.findIndex(p=>p.name===label);
  if(index>=0)saved[index]=preset;else saved.push(preset);
  host.change(world=>writePresets(world,mode,saved));sync(true,label);
 });
 remove.onclick=()=>attempt(()=>{
  const choice=select.value;if(!choice||!confirm('Delete preset "'+choice+'"?'))return;
  host.change(world=>writePresets(world,mode,readPresets(world,mode).filter(p=>p.name!==choice)));
  sync(true,'');
 });
 return host.subscribe(()=>sync());
}

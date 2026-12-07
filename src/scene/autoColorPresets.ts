import {sameValue} from '../core/equality.ts';
import {autoColorKey,configureImageColorRule} from './autoColors.ts';
import {AUTO_COLOR_CHANNELS,type AutoColorChannel} from './autoColorChannels.ts';
import {validImageV2Settings,type ImageV2Settings} from './imageV2Settings.ts';
import {DEFAULT_UI_EMISSION,DEFAULT_V3_GLOW,activeUiEmission} from '../properties/uiEmission.ts';
import {DEFAULT_UI_EMISSION_V4} from '../properties/uiEmissionV4.ts';
import {authoredTextPaint,writePaint} from '../core/appearance.ts';
import {locate,type World,type Origin} from '../core/model.ts';
import {validatePaint,type Paint} from '../properties/visual.ts';

export type AutoColorPresetMode='image'|'image-v2'|'image-v4';
export type AutoColorPreset={name:string;enabled:boolean;manual:AutoColorChannel[];settings:ImageV2Settings;paint:Paint};
const storageKey=(mode:AutoColorPresetMode)=>'omnia.autoColorPresets.'+mode;
const textKeys=['font','fontName','fontSize','embolden','color','glowColor','glow','glowSpread'] as const;

export function captureAutoColorPreset(world:World,origin:Origin|undefined,mode:AutoColorPresetMode,name:string):AutoColorPreset{
 const rule=world.appearance?.imageColors?.[autoColorKey(origin)],current=rule?.imageV2??{};
 const {uiEmission,uiEmissionV4,...v2}=current;
 const active=activeUiEmission(current);
 const enabled=!!rule?.enabled&&!!rule.imageV2&&(mode==='image-v2'?!active:mode==='image-v4'?!!active?.v4:!!active&&!active.v4);
 const settings:ImageV2Settings=mode==='image-v2'?v2:mode==='image-v4'?
  {uiEmissionV4:{...DEFAULT_UI_EMISSION_V4,...uiEmissionV4,enabled}}:
  {uiEmission:{...DEFAULT_UI_EMISSION,...uiEmission,enabled,glow:{...DEFAULT_V3_GLOW,...uiEmission?.glow}}};
 const {font,fontName,fontSize,embolden,color,glowColor,glow,glowSpread}=authoredTextPaint(world,origin);
 const paint:Paint={font,fontName,fontSize,embolden,...(mode==='image-v2'?{color,glowColor,glow,glowSpread}:{})};
 return structuredClone({name,enabled,manual:rule?.manual??[],settings,paint});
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
 configureImageColorRule(world,origin);
 const rule=world.appearance!.imageColors![key];
 world.appearance!.imageColors={...world.appearance!.imageColors,[key]:{...rule,enabled:preset.enabled,manual:[...preset.manual],imageV2:structuredClone(settings)}};
 writePaint(world,origin?'nodeText':'text',origin?[origin]:[],{...preset.paint,fontName:preset.paint.fontName},'automatic');
}

function validPreset(value:unknown,mode:AutoColorPresetMode):value is AutoColorPreset{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as AutoColorPreset;
 if(typeof p.name!=='string'||!p.name.trim()||typeof p.enabled!=='boolean'||!Array.isArray(p.manual)||
  p.manual.some(c=>!AUTO_COLOR_CHANNELS.includes(c))||new Set(p.manual).size!==p.manual.length||!validImageV2Settings(p.settings))return false;
 if(mode==='image'&&(!p.settings.uiEmission||p.settings.uiEmission.enabled!==p.enabled||Object.keys(p.settings).length!==1))return false;
 if(mode==='image-v4'&&(!p.settings.uiEmissionV4||p.settings.uiEmissionV4.enabled!==p.enabled||Object.keys(p.settings).length!==1))return false;
 if(mode==='image-v2'&&(p.settings.uiEmission||p.settings.uiEmissionV4))return false;
 if(!p.paint||typeof p.paint!=='object'||Array.isArray(p.paint)||Object.keys(p.paint).some(k=>!textKeys.some(key=>key===k)))return false;
 try{validatePaint(p.paint,true);return true;}catch{return false;}
}
function readPresets(mode:AutoColorPresetMode):AutoColorPreset[]{
 const raw=JSON.parse(localStorage.getItem(storageKey(mode))??'[]');
 if(!Array.isArray(raw)||!raw.every(p=>validPreset(p,mode)))throw Error('Saved auto-color presets could not be read. Existing data was preserved.');
 return raw;
}
type Host={read:()=>World;subscribe:(listener:()=>void)=>()=>void;change:(edit:(world:World)=>void)=>void;feedback:(message:string)=>void};
export function autoColorPresetControls(host:Host,body:HTMLElement,origin:Origin|undefined,mode:AutoColorPresetMode,
 attempt:(action:()=>void|Promise<void>)=>void){
 const row=document.createElement('div'),select=document.createElement('select'),name=document.createElement('input'),save=document.createElement('button'),remove=document.createElement('button');
 row.className='preset-row';row.style.cssText='display:flex;flex-wrap:wrap;align-items:center;gap:4px;width:100%';
 select.setAttribute('aria-label','Auto-color presets');select.style.cssText='flex:1;min-width:0';
 name.type='text';name.placeholder='Preset name';name.setAttribute('aria-label','Preset name');name.style.cssText='flex:1;min-width:0';
 save.type=remove.type='button';save.textContent='Save';remove.textContent='×';remove.title='Delete selected preset';remove.setAttribute('aria-label',remove.title);
 save.title='Save current scene auto-color settings under this name; an existing name updates that preset.';
 let presets:AutoColorPreset[]=[],shown='',previous:World|undefined;
 function sync(force=false,preferred=shown){
  const world=host.read();
  if(!force&&previous&&previous.appearance===world.appearance&&(!origin||previous.nodes===world.nodes))return;
  previous=world;
  const choice=matchingAutoColorPreset(world,origin,mode,presets,preferred);
  select.value=choice;
  // Do not discard an independently typed name on a model notification.
  if(name.value===shown)name.value=choice;
  shown=choice;remove.disabled=!choice;
 }
 function refresh(preferred=shown){
  presets=readPresets(mode);
  select.replaceChildren(new Option('Presets… / Custom',''),...presets.map(p=>new Option(p.name,p.name)));
  sync(true,preferred);
 }
 row.append(select,name,save,remove);body.append(row);
 try{refresh();}catch(error){save.disabled=remove.disabled=select.disabled=true;host.feedback(String(error));return()=>{};}
 select.onchange=()=>attempt(()=>{
  const choice=select.value;
  if(!choice){sync(true);return;}
  const preset=readPresets(mode).find(p=>p.name===choice);if(!preset)throw Error('Preset no longer exists.');
  try{host.change(world=>applyAutoColorPreset(world,origin,mode,preset));}
  finally{sync(true,choice);}
 });
 save.onclick=()=>attempt(()=>{
  const label=name.value.trim();if(!label)throw Error('Enter a preset name.');
  const saved=readPresets(mode),preset=captureAutoColorPreset(host.read(),origin,mode,label);
  if(!validPreset(preset,mode))throw Error('Current auto-color settings are invalid.');
  const index=saved.findIndex(p=>p.name===label);
  if(index>=0)saved[index]=preset;else saved.push(preset);
  localStorage.setItem(storageKey(mode),JSON.stringify(saved));refresh(label);
 });
 remove.onclick=()=>attempt(()=>{
  const choice=select.value;if(!choice||!confirm('Delete preset "'+choice+'"?'))return;
  localStorage.setItem(storageKey(mode),JSON.stringify(readPresets(mode).filter(p=>p.name!==choice)));
  refresh('');
 });
 return host.subscribe(()=>sync());
}

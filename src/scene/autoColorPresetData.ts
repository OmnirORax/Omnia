import {sameValue} from '../core/equality.ts';
import {AUTO_COLOR_CHANNELS,MOTIF_GLOW_CHANNELS,type AutoColorChannel} from './autoColorChannels.ts';
import {validImageV2Settings,type ImageV2Settings} from './imageV2Settings.ts';
import {validatePaint,type Paint} from '../properties/visual.ts';

export const AUTO_COLOR_PRESET_MODES=['image','image-v2','image-v4'] as const;
export type AutoColorPresetMode=typeof AUTO_COLOR_PRESET_MODES[number];
export type AutoColorPreset={name:string;partial?:true;enabled:boolean;manual:AutoColorChannel[];settings:ImageV2Settings;paint:Paint};
export type AutoColorPresetCollection=Partial<Record<AutoColorPresetMode,AutoColorPreset[]>>;
const textKeys=['font','fontName','fontSize','embolden','color','glowColor','glow','glowSpread'] as const;

export function validPreset(value:unknown,mode:AutoColorPresetMode):value is AutoColorPreset{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as AutoColorPreset;
 if(typeof p.name!=='string'||!p.name.trim()||typeof p.enabled!=='boolean'||!Array.isArray(p.manual)||
  p.manual.some(c=>!AUTO_COLOR_CHANNELS.includes(c))||new Set(p.manual).size!==p.manual.length||!validImageV2Settings(p.settings))return false;
 if(p.partial!==undefined){
  if(p.partial!==true||mode!=='image'||p.enabled||p.manual.length||!p.paint||typeof p.paint!=='object'||Array.isArray(p.paint)||Object.keys(p.paint).length)return false;
  const {inkFilters,glowProfiles}=p.settings;
  return Object.keys(p.settings).every(k=>k==='inkFilters'||k==='glowProfiles')&&
   (!inkFilters||!Object.keys(inkFilters.shared).length&&Object.values(inkFilters.components).every(b=>b&&b.shared===undefined&&b.local!==undefined))&&
   (!glowProfiles||Object.keys(glowProfiles).every(k=>MOTIF_GLOW_CHANNELS.some(c=>c===k)))&&
   Object.keys(inkFilters?.components??{}).length+Object.keys(glowProfiles??{}).length>0;
 }
 if(mode==='image'&&(!p.settings.uiEmission||p.settings.uiEmission.enabled!==p.enabled||Object.keys(p.settings).some(k=>!['uiEmission','glowProfiles','motifGlow','paintTuning','inkFilters'].includes(k))))return false;
 if(mode==='image-v4'&&(!p.settings.uiEmissionV4||p.settings.uiEmissionV4.enabled!==p.enabled||Object.keys(p.settings).length!==1))return false;
 if(mode==='image-v2'&&(p.settings.uiEmission||p.settings.uiEmissionV4))return false;
 if(!p.paint||typeof p.paint!=='object'||Array.isArray(p.paint)||Object.keys(p.paint).some(k=>!textKeys.some(key=>key===k)))return false;
 try{validatePaint(p.paint,true);return true;}catch{return false;}
}

export function validAutoColorPresets(value:unknown):value is AutoColorPresetCollection{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 return Object.entries(value).every(([mode,list])=>AUTO_COLOR_PRESET_MODES.some(m=>m===mode)&&Array.isArray(list)&&
  list.every(p=>validPreset(p,mode as AutoColorPresetMode))&&new Set(list.map(p=>p.name)).size===list.length);
}

/** Recover local presets without overwriting authored workspace presets. */
export function mergeAutoColorPresets(current:AutoColorPresetCollection,legacy:AutoColorPresetCollection):AutoColorPresetCollection{
 const next={...current};
 for(const mode of AUTO_COLOR_PRESET_MODES){
  const incoming=legacy[mode];if(!incoming?.length)continue;
  const list=[...(current[mode]??[])];
  for(const preset of incoming){
   let name=preset.name,index=1;
   while(true){
    const existing=list.find(p=>p.name===name);
    if(!existing){list.push(structuredClone({...preset,name}));break;}
    if(sameValue(existing,{...preset,name}))break;
    name=preset.name+' (recovered'+(index===1?'':' '+index)+')';index++;
   }
  }
  next[mode]=list;
 }
 return next;
}

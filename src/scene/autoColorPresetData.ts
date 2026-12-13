import {sameValue} from '../core/equality.ts';
import {validateAppearanceState,type AppearanceState} from './appearanceStateData.ts';
import {AUTO_COLOR_CHANNELS,MOTIF_GLOW_CHANNELS,selectedPaintCarrierGroups,type AutoColorChannel,type PaintLeaf} from './autoColorChannels.ts';
import {validImageV2Settings,type ImageV2Settings} from './imageV2Settings.ts';
import {validatePaint,type Paint} from '../properties/visual.ts';
import {libraryInkId,inkBindingIds,validInkFilterDelta,type InkFilterDelta} from './inkFilterProfiles.ts';
import {DEFAULT_UI_EMISSION,validUiEmission,type UiEmissionSettings} from '../properties/uiEmission.ts';

export const AUTO_COLOR_PRESET_MODES=['image','image-v2','image-v4'] as const;
export type AutoColorPresetMode=typeof AUTO_COLOR_PRESET_MODES[number];
export type CarrierUiEmission=Partial<Pick<UiEmissionSettings,'textEffect'|'edgeThickness'|'neutralEdgesOnly'>>;
export type AutoColorResponsePreset={name:string;appearance?:never;partial?:true|'dofs';id?:string;config?:InkFilterDelta;carrierUiEmission?:CarrierUiEmission;enabled:boolean;manual:AutoColorChannel[];settings:ImageV2Settings;paint:Paint};
// Whole appearance uses the same payload as a saved appearance node, not a second schema.
export type NamedAppearancePreset={name:string;appearance:AppearanceState;partial?:never;id?:never;config?:never;carrierUiEmission?:never;enabled?:never;manual?:never;settings?:never;paint?:never};
export type AutoColorPreset=AutoColorResponsePreset|NamedAppearancePreset;
export type AutoColorPresetCollection=Partial<Record<AutoColorPresetMode,AutoColorPreset[]>>;
export const nextLibraryInkId=(list:readonly AutoColorPreset[])=>{let n=1;while(list.some(p=>p.id==='g'+n))n++;return 'g'+n;};
const textKeys=['font','fontName','fontSize','embolden','color','glowColor','glow','glowSpread'] as const;
function validCarrierUiEmission(value:unknown):value is CarrierUiEmission{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const allowed=new Set(['textEffect','edgeThickness','neutralEdgesOnly']);
 return Object.keys(value).every(key=>allowed.has(key))&&validUiEmission({...DEFAULT_UI_EMISSION,...(value as Partial<UiEmissionSettings>)});
}


export function validPreset(value:unknown,mode:AutoColorPresetMode):value is AutoColorPreset{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const candidate=value as AutoColorPreset;
 if(Object.hasOwn(candidate,'appearance')){
  if(mode!=='image'||typeof candidate.name!=='string'||!candidate.name.trim()||Object.keys(candidate).length!==2)return false;
  try{validateAppearanceState(candidate.appearance);return true;}catch{return false;}
 }
 const p=value as AutoColorResponsePreset;
 if(typeof p.name!=='string'||!p.name.trim()||typeof p.enabled!=='boolean'||!Array.isArray(p.manual)||
  p.manual.some(c=>!AUTO_COLOR_CHANNELS.includes(c))||new Set(p.manual).size!==p.manual.length||!validImageV2Settings(p.settings))return false;
 if(p.id!==undefined||p.config!==undefined)return mode==='image'&&p.partial===true&&p.carrierUiEmission===undefined&&libraryInkId(p.id)&&p.name.length<=100&&validInkFilterDelta(p.config)&&!p.enabled&&!p.manual.length&&!Object.keys(p.settings).length&&!!p.paint&&typeof p.paint==='object'&&!Array.isArray(p.paint)&&!Object.keys(p.paint).length;
 const filters=p.settings.inkFilters;
 if(filters&&(Object.keys(filters.shared).some(libraryInkId)||Object.values(filters.components).flatMap(inkBindingIds).some(libraryInkId)))return false;
 if(p.partial!==undefined){
  if((p.partial!==true&&p.partial!=='dofs')||mode!=='image'||p.enabled||p.manual.length||!p.paint||typeof p.paint!=='object'||Array.isArray(p.paint)||Object.keys(p.paint).length)return false;
  const {inkFilters,glowProfiles}=p.settings;
  if(p.partial==='dofs'&&(glowProfiles||!inkFilters||Object.values(inkFilters.components).some(b=>!b?.local||!Object.keys(b.local).length)))return false;
  const carrierLeaves=[...Object.keys(inkFilters?.components??{}),...Object.keys(glowProfiles??{})] as PaintLeaf[];
  const textCarrierOnly=carrierLeaves.includes('text')&&selectedPaintCarrierGroups(carrierLeaves).every(group=>group.includes('text'));
  if(p.carrierUiEmission!==undefined&&(p.partial!==true||!textCarrierOnly||!validCarrierUiEmission(p.carrierUiEmission)))return false;
  return Object.keys(p.settings).every(k=>k==='inkFilters'||k==='glowProfiles')&&
   (!inkFilters||!Object.keys(inkFilters.shared).length&&Object.values(inkFilters.components).every(b=>b&&!inkBindingIds(b).length&&b.local!==undefined))&&
   (!glowProfiles||Object.keys(glowProfiles).every(k=>MOTIF_GLOW_CHANNELS.some(c=>c===k)))&&
   Object.keys(inkFilters?.components??{}).length+Object.keys(glowProfiles??{}).length>0;
 }
 if(p.carrierUiEmission!==undefined)return false;
 if(mode==='image'&&(!p.settings.uiEmission||p.settings.uiEmission.enabled!==p.enabled||Object.keys(p.settings).some(k=>!['uiEmission','glowProfiles','motifGlow','paintTuning','inkFilters'].includes(k))))return false;
 if(mode==='image-v4'&&(!p.settings.uiEmissionV4||p.settings.uiEmissionV4.enabled!==p.enabled||Object.keys(p.settings).length!==1))return false;
 if(mode==='image-v2'&&(p.settings.uiEmission||p.settings.uiEmissionV4))return false;
 if(!p.paint||typeof p.paint!=='object'||Array.isArray(p.paint)||Object.keys(p.paint).some(k=>!textKeys.some(key=>key===k)))return false;
 try{validatePaint(p.paint,true);return true;}catch{return false;}
}

export function validAutoColorPresets(value:unknown):value is AutoColorPresetCollection{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 return Object.entries(value).every(([mode,list])=>AUTO_COLOR_PRESET_MODES.some(m=>m===mode)&&Array.isArray(list)&&
  list.every(p=>validPreset(p,mode as AutoColorPresetMode))&&new Set(list.map(p=>p.name)).size===list.length&&new Set(list.flatMap(p=>p.id?[p.id]:[])).size===list.filter(p=>p.id).length);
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
    if(!existing){const copy=structuredClone({...preset,name});if(copy.id&&list.some(p=>p.id===copy.id))copy.id=nextLibraryInkId(list);list.push(copy);break;}
    if(sameValue(existing,{...preset,name,...(preset.id&&existing.id?{id:existing.id}:{})}))break;
    name=preset.name+' (recovered'+(index===1?'':' '+index)+')';index++;
   }
  }
  next[mode]=list;
 }
 return next;
}

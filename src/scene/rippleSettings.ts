/** Temporal wallpaper VFX settings; click is available by default, movement is opt-in. */
export const RIPPLE_CONTROLS=[
 {key:'speed',label:'Expansion speed',min:40,max:900,step:10},
 {key:'life',label:'Lifetime (s)',min:.15,max:3,step:.05},
 {key:'width',label:'Wave width',min:.1,max:100,step:.1},
 {key:'waves',label:'Wave count',min:1,max:5,step:1},
 {key:'wavelength',label:'Wave spacing',min:5,max:120,step:1},
 {key:'dissipation',label:'Dissipation',min:.25,max:4,step:.05},
 {key:'distortion',label:'Refraction (px)',min:0,max:50,step:.5},
 {key:'spread',label:'Glow spread',min:0,max:180,step:1},
 {key:'stops',label:'Emission (stops)',min:-4,max:5,step:.1},
 {key:'distribution',label:'Distribution',min:-1,max:1,step:.05},
 {key:'highlight',label:'Highlight desaturation',min:0,max:1,step:.05},
 {key:'spacing',label:'Movement spacing',min:8,max:180,step:1},
 {key:'velocity',label:'Velocity influence',min:0,max:1,step:.05},
] as const;
export type RippleKey=typeof RIPPLE_CONTROLS[number]['key'];
export const REFRACTION_TIMING_KEYS=['speed','life','waves','wavelength','dissipation'] as const;
export type RefractionTimingKey=typeof REFRACTION_TIMING_KEYS[number];
export const REFRACTION_MOTION_KEYS=['spacing','velocity'] as const;
export type RefractionMotionKey=typeof REFRACTION_MOTION_KEYS[number];
export type RefractionMotion=Record<RefractionMotionKey,number>;
export type RefractionSharedKey=RefractionTimingKey|RefractionMotionKey;
export type RefractionControlKey=RefractionSharedKey|'width'|'distortion';
export const isRefractionSharedKey=(key:RippleKey):key is RefractionSharedKey=>(REFRACTION_TIMING_KEYS as readonly RippleKey[]).includes(key)||(REFRACTION_MOTION_KEYS as readonly RippleKey[]).includes(key);
export const isRefractionControlKey=(key:RippleKey):key is RefractionControlKey=>key==='width'||key==='distortion'||isRefractionSharedKey(key);
export type RippleShape=Pick<Record<RippleKey,number>,RefractionTimingKey|'width'>;
export type RefractionConfig={mode:'linked'|'independent';width?:number;timing?:Record<RefractionTimingKey,number>;motion?:RefractionMotion};
export type RipplePreset=Record<RippleKey,number>&{enabled:boolean;refraction:boolean;emission:boolean;refractionConfig?:RefractionConfig};
export type RippleSettings={movement:RipplePreset;click:RipplePreset};
const movement:RipplePreset={enabled:false,refraction:true,emission:true,speed:260,life:.85,width:17,waves:1,wavelength:32,dissipation:1.3,distortion:10,spread:22,stops:-.5,distribution:-.6,highlight:.15,spacing:45,velocity:.45};
const click:RipplePreset={...movement,enabled:true,speed:340,life:1.1,width:24,waves:3,wavelength:35,distortion:19,spread:32,stops:.4,highlight:.2,velocity:0};
function normalizePreset(raw:unknown,defaults:RipplePreset):RipplePreset{
 const result={...defaults},r=raw&&typeof raw==='object'?raw as Partial<RipplePreset>:{};
 for(const {key,min,max} of RIPPLE_CONTROLS){const n=r[key];if(typeof n==='number'&&Number.isFinite(n))result[key]=key==='waves'?Math.round(Math.max(min,Math.min(max,n))):Math.max(min,Math.min(max,n));}
 for(const key of ['enabled','refraction','emission'] as const)if(typeof r[key]==='boolean')result[key]=r[key];
 const config=r.refractionConfig;
 if(config&&typeof config==='object'){
  const mode=config.mode==='independent'?'independent':'linked';
  const bounded=(key:RefractionSharedKey|'width',n:unknown)=>{
   const {min,max}=RIPPLE_CONTROLS.find(control=>control.key===key)!;
   return typeof n==='number'&&Number.isFinite(n)?key==='waves'?Math.round(Math.max(min,Math.min(max,n))):Math.max(min,Math.min(max,n)):result[key];
  };
  const width=typeof config.width==='number'&&Number.isFinite(config.width)?bounded('width',config.width):mode==='independent'?result.width:undefined;
  const timing=mode==='independent'||config.timing?Object.fromEntries(REFRACTION_TIMING_KEYS.map(key=>[key,bounded(key,config.timing?.[key])])) as Record<RefractionTimingKey,number>:undefined;
  const motion=mode==='independent'||config.motion?Object.fromEntries(REFRACTION_MOTION_KEYS.map(key=>[key,bounded(key,config.motion?.[key])])) as RefractionMotion:undefined;
  result.refractionConfig={mode,...(width===undefined?{}:{width}),...(timing?{timing}:{}),...(motion?{motion}:{})};
 }
 return result;
}
export function normalizeRipples(raw:unknown):RippleSettings{
 const r=raw&&typeof raw==='object'?raw as Partial<RippleSettings>:{};
 return {movement:normalizePreset(r.movement,movement),click:normalizePreset(r.click,click)};
}

export function refractionShape(p:RipplePreset):RippleShape{
 const config=p.refractionConfig;
 return {speed:p.speed,life:p.life,waves:p.waves,wavelength:p.wavelength,dissipation:p.dissipation,...(config?.mode==='independent'?config.timing:undefined),width:config?.width??p.width};
}
export function refractionMotion(p:RipplePreset):RefractionMotion{
 const motion=p.refractionConfig?.mode==='independent'?p.refractionConfig.motion:undefined;
 return {spacing:motion?.spacing??p.spacing,velocity:motion?.velocity??p.velocity};
}
export function refractionControlValue(p:RipplePreset,key:RefractionControlKey){
 if(key==='distortion')return p.distortion;
 if(key==='spacing'||key==='velocity')return refractionMotion(p)[key];
 return refractionShape(p)[key];
}
export function setRefractionMode(p:RipplePreset,mode:RefractionConfig['mode']){
 const previous=p.refractionConfig;
 if(mode==='linked'&&!previous)return;
 const timing=previous?.timing??(mode==='independent'?Object.fromEntries(REFRACTION_TIMING_KEYS.map(key=>[key,p[key]])) as Record<RefractionTimingKey,number>:undefined);
 const motion=previous?.motion??(mode==='independent'?Object.fromEntries(REFRACTION_MOTION_KEYS.map(key=>[key,p[key]])) as RefractionMotion:undefined);
 p.refractionConfig={...previous,mode,...(mode==='independent'&&previous?.width===undefined?{width:p.width}:{}),...(timing?{timing}:{}),...(motion?{motion}:{})};
}
export function setRefractionValue(p:RipplePreset,key:RefractionControlKey,value:number){
 if(key==='distortion'){p.distortion=value;return;}
 if(key==='width'){p.refractionConfig={mode:'linked',...p.refractionConfig,width:value};return;}
 setRefractionMode(p,'independent');
 if(key==='spacing'||key==='velocity')p.refractionConfig!.motion![key]=value;
 else p.refractionConfig!.timing![key]=value;
}
/** The panel's link selector applies to the whole effect, including both
 * trigger types. Preserve each trigger's own retained independent settings. */
export function setRippleLinkMode(settings:RippleSettings,mode:RefractionConfig['mode']){
 for(const p of [settings.movement,settings.click])setRefractionMode(p,mode);
}
export function rippleLinkMode(settings:RippleSettings){
 const movement=settings.movement.refractionConfig?.mode??'linked',click=settings.click.refractionConfig?.mode??'linked';
 return movement===click?movement:'mixed';
}
/** Shared authoring path for preview and commit. Linked mode shares timing
 * and sampling only; each effect always owns its width. */
export function setRippleControl(p:RipplePreset,effect:'emission'|'refraction',key:RippleKey,value:number){
 if(effect==='refraction'){
  if(!isRefractionControlKey(key)||isRefractionSharedKey(key)&&p.refractionConfig?.mode!=='independent')return false;
  setRefractionValue(p,key,value);return true;
 }
 if(key==='distortion')return false;
 // Legacy/default saves may not yet have a width override. Freeze the
 // visible refraction width before changing emission, not on every read.
 if(key==='width'&&p.refractionConfig?.width===undefined)setRefractionValue(p,'width',p.width);
 p[key]=value;return true;
}
export function setRippleEffectEnabled(p:RipplePreset,effect:'emission'|'refraction',enabled:boolean){
 if(enabled&&!p.enabled){p[effect==='emission'?'refraction':'emission']=false;p.enabled=true;}
 p[effect]=enabled;
 if(!p.refraction&&!p.emission)p.enabled=false;
}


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
export type RipplePreset=Record<RippleKey,number>&{enabled:boolean;refraction:boolean;emission:boolean};
export type RippleSettings={movement:RipplePreset;click:RipplePreset};
const movement:RipplePreset={enabled:false,refraction:true,emission:true,speed:260,life:.85,width:17,waves:1,wavelength:32,dissipation:1.3,distortion:10,spread:22,stops:-.5,distribution:-.6,highlight:.15,spacing:45,velocity:.45};
const click:RipplePreset={...movement,enabled:true,speed:340,life:1.1,width:24,waves:3,wavelength:35,distortion:19,spread:32,stops:.4,highlight:.2,velocity:0};
function normalizePreset(raw:unknown,defaults:RipplePreset):RipplePreset{
 const result={...defaults},r=raw&&typeof raw==='object'?raw as Partial<RipplePreset>:{};
 for(const {key,min,max} of RIPPLE_CONTROLS){const n=r[key];if(typeof n==='number'&&Number.isFinite(n))result[key]=key==='waves'?Math.round(Math.max(min,Math.min(max,n))):Math.max(min,Math.min(max,n));}
 for(const key of ['enabled','refraction','emission'] as const)if(typeof r[key]==='boolean')result[key]=r[key];
 return result;
}
export function normalizeRipples(raw:unknown):RippleSettings{
 const r=raw&&typeof raw==='object'?raw as Partial<RippleSettings>:{};
 return {movement:normalizePreset(r.movement,movement),click:normalizePreset(r.click,click)};
}

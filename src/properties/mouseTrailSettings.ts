export type MouseTrailSettings={enabled:boolean;thickness:number;lifetime:number;taper:number;fade:number;opacity:number};
export const MOUSE_TRAIL_LIMITS={thickness:[1,200],lifetime:[50,2000],taper:[0,1],fade:[0,4],opacity:[0,1]} as const;
export const DEFAULT_MOUSE_TRAIL:Readonly<MouseTrailSettings>=Object.freeze({enabled:false,thickness:36,lifetime:400,taper:.75,fade:1,opacity:1});
export function resolveMouseTrailSettings(value?:MouseTrailSettings):MouseTrailSettings{return {...DEFAULT_MOUSE_TRAIL,...value};}
export function validMouseTrailSettings(value:unknown):value is MouseTrailSettings{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const settings=value as MouseTrailSettings;
 return Object.keys(settings).length===6&&typeof settings.enabled==='boolean'&&
  Object.entries(MOUSE_TRAIL_LIMITS).every(([key,[min,max]])=>{
   const n=settings[key as keyof typeof MOUSE_TRAIL_LIMITS];return Number.isFinite(n)&&n>=min&&n<=max;
  });
}

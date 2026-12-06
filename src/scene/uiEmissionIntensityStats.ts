import type {V3IntensityStats} from '../properties/uiEmission.ts';
// Stats already produced by the worker, never a second GPU readback.
// Aggregate the active glyph surfaces; all-black surfaces impose no
// proportional ceiling. Position changes reuse the settled statistics.
const active=new Map<object,V3IntensityStats>(),listeners=new Set<()=>void>();
function publish(){for(const f of listeners)f();}
export function setV3IntensityStats(owner:object,stats?:V3IntensityStats){
 const old=active.get(owner);
 if(!stats){if(active.delete(owner))publish();return;}
 if(old&&old.minSource===stats.minSource&&old.minRadiance===stats.minRadiance&&old.maxRadiance===stats.maxRadiance&&old.maxUniform===stats.maxUniform)return;
 active.set(owner,stats);publish();
}
export function readV3IntensityStats():V3IntensityStats|undefined{
 if(!active.size)return;
 let source=Infinity,radiance=Infinity,maxRadiance=0,maxUniform=0;
 for(const s of active.values()){
  if(s.minSource>0)source=Math.min(source,s.minSource);
  if(s.minRadiance>0)radiance=Math.min(radiance,s.minRadiance);
  maxRadiance=Math.max(maxRadiance,s.maxRadiance);maxUniform=Math.max(maxUniform,s.maxUniform);
 }
 return {minSource:Number.isFinite(source)?source:0,minRadiance:Number.isFinite(radiance)?radiance:0,maxRadiance,maxUniform};
}
export function subscribeV3IntensityStats(f:()=>void){listeners.add(f);return()=>{listeners.delete(f);};}

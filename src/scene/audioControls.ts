import {sceneSlider,type SceneValueBoxBinding} from './sceneSlider.ts';
import { property } from '../properties/pool.ts';
import type { AudioResponse } from './audioResponse.ts';
export const definitions=[
 {key:'lightMax',property:property({key:'audio.lightMax',label:'Light max (%)',kind:'number',min:0,max:200}),scale:100},
 {key:'bounceMax',property:property({key:'audio.bounceMax',label:'Bounce max (%)',kind:'number',min:0,max:50}),scale:100},
 {key:'cooldownMs',property:property({key:'audio.cooldownMs',label:'Cooldown (ms)',kind:'number',min:0,max:10000}),scale:1},
] as const;
export function audioControls(host:{read:()=>AudioResponse;write:(value:AudioResponse)=>void;preview:(value?:AudioResponse)=>void;subscribe:(listener:()=>void)=>()=>void;error:(error:unknown)=>void;loadDial:SceneValueBoxBinding['loadDial']}){
 const root=document.createElement('form'),subscriptions:(()=>void)[]=[],syncs:(()=>void)[]=[];
 const slider=sceneSlider(root,subscriptions,action=>{try{action();}catch(error){host.error(error);}},syncs,()=>{},()=>false,{feedback:host.error,loadDial:host.loadDial});
 for(const {key,property:p,scale} of definitions){
  const next=(n:number)=>({...host.read(),[key]:n/scale});
  slider(p.label,p.min!,p.max!,()=>host.read()[key]*scale,n=>host.write(next(n)),{step:p.step??1,preview:n=>host.preview(n===undefined?undefined:next(n))});
 }
 const sync=()=>{for(const update of syncs)update();};subscriptions.push(host.subscribe(sync));sync();
 return{root,dispose(){for(const stop of subscriptions)stop();}};
}

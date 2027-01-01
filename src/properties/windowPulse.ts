export const windowPulseControls=[
 {key:'strength',label:'Window pulse strength (%)',min:0,max:200,step:1},
 {key:'speed',label:'Window pulse speed (Hz)',min:.1,max:2,step:.05}
] as const;
export type WindowPulse=Record<typeof windowPulseControls[number]['key'],number>;
export const defaultWindowPulse:WindowPulse={strength:75,speed:1.25};

export function validWindowPulse(value:unknown):value is WindowPulse{
 if(!value||typeof value!=='object')return false;
 return windowPulseControls.every(({key,min,max})=>{
  const n=(value as Partial<WindowPulse>)[key];
  return typeof n==='number'&&n>=min&&n<=max;
 });
}

export function pulseWindow(surface:HTMLElement,{strength,speed}=defaultWindowPulse){
 if(!strength||typeof surface.animate!=='function'||globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
 return surface.animate(
  [{filter:'brightness(1)'},{filter:'brightness('+(1+strength/100)+')'}],
  {duration:500/speed,direction:'alternate',iterations:Infinity,easing:'ease-in-out',composite:'add'}
 );
}

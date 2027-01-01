export const windowPulseControls=[
 {key:'strength',label:'Window pulse strength',min:0,max:200,step:1},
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

// Keep the original strength range for saved workspaces. At 75 the window
// fades to 40% of its usual opacity, and even at 200 it retains 20%.
export function pulseWindow(surface:HTMLElement,{strength,speed}=defaultWindowPulse,previous?:Animation){
 if(!strength||typeof surface.animate!=='function'||globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
  previous?.cancel();
  return;
 }
 const effect=previous?.effect as KeyframeEffect|null|undefined;
 const base=Number(effect?.getKeyframes()[0]?.opacity??globalThis.getComputedStyle?.(surface).opacity??1);
 const frames=[{opacity:base},{opacity:base*50/(50+strength)},{opacity:base}];
 if(previous&&effect){
  effect.setKeyframes(frames);
  previous.updatePlaybackRate(speed);
  return previous;
 }
 const animation=surface.animate(frames,{duration:1000,iterations:Infinity,easing:'linear'});
 animation.playbackRate=speed;
 return animation;
}

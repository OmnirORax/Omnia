import {translucentOpacity} from '../properties/translucency.ts';
import {nativeAppearance} from '../composer/runtime/historyBridge.ts';
import {createValueResolver} from '../composer/runtime/appearance/resolve.ts';
import {TARGETS} from '../composer/runtime/appearance/registry.ts';
import {defaultSettings} from '../composer/runtime/workspaceActions.ts';

export const colorOption=(options:URLSearchParams,key:string)=>{
  const value=options.get(key);
  return value&&/^#[\da-f]{6}$/i.test(value)?value:'';
};

const inheritedBase=defaultSettings().appearance;
const contourTarget=TARGETS.find(target=>target.id==='ui.windows.contour')!;
const buttonTarget=TARGETS.find(target=>target.id==='ui.buttons.background')!;
const backgroundTarget=TARGETS.find(target=>target.id==='ui.windows.background')!;
let lastController:ReturnType<typeof nativeAppearance.getSnapshot>;
let read:ReturnType<typeof createValueResolver>|undefined;
export function spatialChromePaintChannels(){
  const controller=nativeAppearance.getSnapshot();
  if(controller!==lastController){
    lastController=controller;
    read=controller?createValueResolver(inheritedBase,controller):undefined;
  }
  return [contourTarget,buttonTarget,backgroundTarget].map(target=>({
    color:String((target!==backgroundTarget||controller?.values[target.id]?.color!==undefined?read?.(target,'color'):undefined)??''),
    brightness:Number(read?.(target,'brightness')??1),
    alpha:translucentOpacity(Number(read?.(target,'opacity')??1),Number(read?.(target,'translucency')??0)),
  }));
}

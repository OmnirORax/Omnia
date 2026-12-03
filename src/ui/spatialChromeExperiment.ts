import './spatialChromeExperiment.css';
import {createSpatialFillSource} from './spatialFillSource.ts';
import {spatialHaloMask} from './spatialHaloMask.ts';
import {translucentOpacity} from '../properties/translucency.ts';
import {hasTextEmission,TEXT_GLOW_SPREAD} from '../properties/textGlow.ts';
import {nativeAppearance} from '../composer/runtime/historyBridge.ts';
import {createValueResolver} from '../composer/runtime/appearance/resolve.ts';
import {TARGETS} from '../composer/runtime/appearance/registry.ts';
import {defaultSettings} from '../composer/runtime/workspaceActions.ts';
import type {ResolvedPaint} from '../properties/visual.ts';

let sequence=0;
const colorOption=(options:URLSearchParams,key:string)=>{
  const value=options.get(key);
  return value&&/^#[\da-f]{6}$/i.test(value)?value:'';
};
const colorImage=(color:string)=>color?`linear-gradient(${color},${color})`:'';

const inheritedBase=defaultSettings().appearance;
const contourTarget=TARGETS.find(target=>target.id==='ui.windows.contour')!;
const buttonTarget=TARGETS.find(target=>target.id==='ui.buttons.background')!;
let lastController:ReturnType<typeof nativeAppearance.getSnapshot>;
let read:ReturnType<typeof createValueResolver>|undefined;
function paintChannels(){
  const controller=nativeAppearance.getSnapshot();
  if(controller!==lastController){
    lastController=controller;
    read=controller?createValueResolver(inheritedBase,controller):undefined;
  }
  return [contourTarget,buttonTarget].map(target=>({
    brightness:Number(read?.(target,'brightness')??1),
    alpha:translucentOpacity(Number(read?.(target,'opacity')??1),Number(read?.(target,'translucency')??0)),
  }));
}

export function spatialChromeExperiment(root:HTMLElement,paint:()=>ResolvedPaint){
  if(!CSS.supports('background-clip','border-area')||!CSS.supports('top','anchor(top)')||
     !CSS.supports('-webkit-mask-box-image','url("x") 20 fill / 20px stretch'))return;
  const options=new URLSearchParams(location.search);
  const border=colorImage(colorOption(options,'spatial-border-manual'));
  const button=colorImage(colorOption(options,'spatial-button-manual'));
  const manualGlow=colorOption(options,'spatial-glow-manual');
  // The paint rule lives outside the panel's serialized inline geometry.
  const paintRule=document.createElement('style');
  document.head.append(paintRule);
  const id=String(++sequence);
  root.dataset.spatialChrome=id;
  const controls=[...root.querySelectorAll<HTMLElement>(':scope > header button')];
  for(const [index,element] of controls.entries())element.dataset.spatialChromeButton=String(index);
  const surfaces=[root,...controls];
  let fillImage='',glowImage='',resolved=paint(),lastCss='',radii:(number[]|undefined)[]=[];
  function measure(){
    radii=surfaces.map(element=>{
      const style=getComputedStyle(element);
      const corners=[style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomRightRadius,style.borderBottomLeftRadius];
      // The reusable tile covers circular corners. Leave other geometries
      // with their native shadow until the prototype supports them.
      if(corners.some(value=>!/^\d+(?:\.\d+)?px$/.test(value)))return;
      return corners.map(parseFloat);
    });
  }
  function publish(){
    const fixed=manualGlow||(resolved.fixedGlow?resolved.glowColor:'')||'';
    const halo=fixed?(hasTextEmission(fixed)?colorImage(fixed):''):glowImage;
    const strength=resolved.glow??0;
    const prefix=`[data-spatial-chrome="${id}"]`;
    root.toggleAttribute('data-spatial-border',!!(border||fillImage));
    root.toggleAttribute('data-spatial-button',!!(button||fillImage));
    const [windowChannels,buttonChannels]=paintChannels();
    const declarations=[`${prefix}{
      --spatial-border-image:${border||fillImage||'none'};
      --spatial-button-image:${button||fillImage||'none'};
      --spatial-glow-image:${halo||'none'};
    }`];
    for(const [index,element] of surfaces.entries()){
      const corners=radii[index];
      const tile=halo&&corners?spatialHaloMask(corners,strength,resolved.glowSpread??TEXT_GLOW_SPREAD.initial):undefined;
      const enabled=!!tile||!!(fixed&&!halo);
      const channels=index===0?windowChannels:buttonChannels;
      element.toggleAttribute('data-spatial-glow-replaced',enabled);
      element.toggleAttribute('data-spatial-glow',!!tile);
      const selector=index===0?prefix:`${prefix} [data-spatial-chrome-button="${index-1}"]`;
      declarations.push(`${selector}{--spatial-anchor:--spatial-${id}-${index};
        --spatial-brightness:${channels.brightness};--spatial-alpha:${channels.alpha};
        ${tile?`--spatial-halo-image:${tile.image};--spatial-halo-pad:${tile.pad}px;
        --spatial-halo-slice:${tile.slice}px;--spatial-halo-texels:${tile.texels};`:''}
      }`);
    }
    const css=declarations.join('\n');
    if(css!==lastCss){lastCss=css;paintRule.textContent=css;}
  }
  const field=createSpatialFillSource((fill,glow)=>{
    fillImage=fill;glowImage=glow;publish();
  });
  const resize=new ResizeObserver(()=>{measure();publish();});
  for(const element of surfaces)resize.observe(element);
  function update(){
    resolved=paint();
    const automaticGlow=!manualGlow&&!resolved.fixedGlow&&(resolved.glow??0)>0&&(resolved.glowSpread??TEXT_GLOW_SPREAD.initial)>0;
    field.update(border&&button&&!automaticGlow?undefined:resolved.palette,automaticGlow);
    measure();publish();
  }
  const unsubscribe=nativeAppearance.subscribe(update);
  update();
  return {update,stop(){
    unsubscribe();
    field.stop();resize.disconnect();paintRule.remove();
    for(const element of surfaces)for(const name of [
      'data-spatial-chrome','data-spatial-border','data-spatial-button','data-spatial-chrome-button',
      'data-spatial-glow','data-spatial-glow-replaced',
    ])element.removeAttribute(name);
  }};
}

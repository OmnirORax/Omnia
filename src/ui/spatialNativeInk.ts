import {TARGETS} from '../composer/runtime/appearance/registry.ts';
import {ruleAuto,type AutoColorRule} from '../scene/autoColors.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import {createSpatialFillSource} from './spatialFillSource.ts';

const textSelectors=TARGETS.flatMap(target=>target.binding?.text&&target.binding.selector&&!target.binding.selector.includes('::')?[target.binding.selector]:[]);
const iconMask=TARGETS.find(target=>target.id==='symbols.ui')?.binding?.animation?.selector?.split(',').find(selector=>selector.trim()==='.appearance-icon-mask');
const candidates=[...textSelectors,...(iconMask?[iconMask]:[])].join(',');
const nativeContent='[contenteditable],.cm-editor,[data-spatial-exclude],[data-ui-paint-owner],input,textarea,select';
const colorGlyph=/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3\uFE0F]/u;

/** Use native glyph/background clipping and existing monochrome artwork masks. */
export function createSpatialNativeInk(){
 const root=document.documentElement;
 const source=createSpatialFillSource(image=>{
  root.toggleAttribute('data-spatial-native-field',!!image);
  if(image)root.style.setProperty('--omnium-native-spatial-field',image);
  else root.style.removeProperty('--omnium-native-spatial-field');
 });
 const painted=new Set<HTMLElement>();
 const runs=new Map<HTMLElement,{owner:HTMLElement;ink:HTMLElement}>();
 const placements=new Map<HTMLElement,readonly [number,number]>();
 const pending=new Set<HTMLElement>();
 const inline='span,strong,small,em,b,i,code';
 let currentRule:AutoColorRule|undefined,palette:TextPalette|undefined,frame=0,placementFrame=0;
 function align(){
  placementFrame=0;
  // Collect geometry before writing styles to avoid repeated layouts.
  const positions=[...pending].filter(element=>painted.has(element)&&element.isConnected).map(element=>{
   const {left,top}=element.getBoundingClientRect();return {element,left,top};
  });
  pending.clear();
  for(const {element,left,top} of positions){
   const previous=placements.get(element);
   if(previous?.[0]===left&&previous[1]===top)continue;
   placements.set(element,[left,top]);
   element.style.setProperty('--omnium-native-spatial-x',`${-left}px`);
   element.style.setProperty('--omnium-native-spatial-y',`${-top}px`);
  }
 }
 function requestAlignment(target?:Element){
  for(const element of painted)if(!target||target!==element&&target.contains(element))pending.add(element);
  if(pending.size&&!placementFrame)placementFrame=requestAnimationFrame(align);
 }
 const scroll=(event:Event)=>requestAlignment(event.target instanceof Element?event.target:undefined);
 const resize=()=>requestAlignment();
 const sizes=new ResizeObserver(()=>requestAlignment());
 function refresh(){
  frame=0;
  const text=ruleAuto(currentRule,'text'),icons=ruleAuto(currentRule,'icon');
  const next=new Set<HTMLElement>(),textOwners=new Set<HTMLElement>();
  function enroll(element:HTMLElement,icon=false){
   const style=getComputedStyle(element);
   if(style.getPropertyValue('--omnium-native-spatial-manual').trim()==='yes'||
    !painted.has(element)&&style.backgroundImage!=='none'||icon&&style.maskImage==='none')return;
   const ink=icon?style.backgroundColor:style.color;
   if(!/^rgb\(\s*\d+,\s*\d+,\s*\d+\)$/.test(ink))return;
   next.add(element);element.setAttribute('data-spatial-native-ink',icon?'icon':'text');
   if(!painted.has(element))sizes.observe(element);
  }
  function inkText(element:HTMLElement){
   if(element.closest(nativeContent)||getComputedStyle(element).getPropertyValue('--omnium-native-spatial-manual').trim()==='yes')return;
   textOwners.add(element);
   for(const node of [...element.childNodes]){
    if(node instanceof HTMLElement){
     const existing=runs.get(node);
     if(existing){
      const value=existing.ink.textContent??'';
      if(node.dataset.spatialTextRun!==value)node.dataset.spatialTextRun=value;
      if(value.trim()&&!colorGlyph.test(value))enroll(existing.ink);
     }else if(node.matches(inline)&&!node.matches(candidates))inkText(node);
     continue;
    }
    if(!(node instanceof Text)||!node.data.trim()||colorGlyph.test(node.data))continue;
    const run=document.createElement('span'),ink=document.createElement('span');
    run.dataset.spatialTextRun=node.data;
    node.replaceWith(run);run.append(ink);ink.append(node);
    runs.set(run,{owner:element,ink});
    enroll(ink);
   }
  }
  if(palette&&!palette.debugPattern&&(text||icons))for(const element of document.querySelectorAll<HTMLElement>(candidates)){
   if(!(element instanceof HTMLElement)||element.closest(nativeContent))continue;
   if(iconMask&&element.matches(iconMask)){if(icons)enroll(element,true);}
   else if(text)inkText(element);
  }
  for(const old of painted)if(!next.has(old)){
   old.removeAttribute('data-spatial-native-ink');
   old.style.removeProperty('--omnium-native-spatial-x');old.style.removeProperty('--omnium-native-spatial-y');
   sizes.unobserve(old);placements.delete(old);
  }
  for(const [run,{owner,ink}] of runs)if(!textOwners.has(owner)||run.parentElement!==owner){
   runs.delete(run);
   if(run.parentElement===owner)run.replaceWith(...ink.childNodes);
  }
  painted.clear();for(const element of next)painted.add(element);
  requestAlignment();
  source.update(next.size?palette:undefined);
 }
 const schedule=()=>{if(!frame)frame=requestAnimationFrame(refresh);};
 const observer=new MutationObserver(records=>{
  for(const {target,addedNodes,removedNodes,type,attributeName} of records){
   const element=target instanceof Element?target:target.parentElement;
   if(!element||element.closest('#world,.cm-editor,.spatial-gpu-window-paint'))continue;
   if(attributeName==='style'){
    if(!(element instanceof HTMLElement)||!painted.has(element))requestAlignment(element);
    continue;
   }
   if(type!=='childList'||element.closest(candidates)||[...addedNodes,...removedNodes].some(node=>
    node instanceof Element&&(node.matches(candidates)||!!node.querySelector(candidates))))schedule();
  }
 });
 let observing=false;
 return {
  update(rule?:AutoColorRule,value?:TextPalette){
   currentRule=rule;palette=value;
   const enabled=!!value&&(ruleAuto(rule,'text')||ruleAuto(rule,'icon'));
   if(enabled&&!observing){
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['style','class','data-spatial-exclude','data-ui-paint-owner']});
    document.addEventListener('scroll',scroll,{capture:true,passive:true});
    window.addEventListener('resize',resize);
    observing=true;
   }else if(!enabled&&observing){observer.disconnect();
    document.removeEventListener('scroll',scroll,true);window.removeEventListener('resize',resize);
    observing=false;}
   schedule();
  },
 };
}

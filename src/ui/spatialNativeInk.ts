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
 let currentRule:AutoColorRule|undefined,palette:TextPalette|undefined,frame=0;
 function refresh(){
  frame=0;
  const text=ruleAuto(currentRule,'text'),icons=ruleAuto(currentRule,'icon');
  const next=new Set<HTMLElement>();
  if(palette&&!palette.debugPattern&&(text||icons))for(const element of document.querySelectorAll<HTMLElement>(candidates)){
   if(!(element instanceof HTMLElement)||element.closest(nativeContent))continue;
   const icon=!!iconMask&&element.matches(iconMask);
   if(icon?!icons:!text||element.children.length!==0||!element.textContent?.trim()||colorGlyph.test(element.textContent))continue;
   const style=getComputedStyle(element);
   if(style.getPropertyValue('--omnium-native-spatial-manual').trim()==='yes'||
    !painted.has(element)&&style.backgroundImage!=='none'||icon&&style.maskImage==='none')continue;
   const ink=icon?style.backgroundColor:style.color;
   if(!/^rgb\(\s*\d+,\s*\d+,\s*\d+\)$/.test(ink))continue;
   next.add(element);element.setAttribute('data-spatial-native-ink',icon?'icon':'text');
  }
  for(const old of painted)if(!next.has(old))old.removeAttribute('data-spatial-native-ink');
  painted.clear();for(const element of next)painted.add(element);
  source.update(next.size?palette:undefined);
 }
 const schedule=()=>{if(!frame)frame=requestAnimationFrame(refresh);};
 const observer=new MutationObserver(records=>{
  if(records.some(({target,addedNodes,removedNodes,type})=>{
   const element=target instanceof Element?target:target.parentElement;
   if(!element||element.closest('#world,.cm-editor,.spatial-gpu-window-paint'))return false;
   if(type!=='childList'||element.closest(candidates))return true;
   return [...addedNodes,...removedNodes].some(node=>
    node instanceof Element&&(node.matches(candidates)||!!node.querySelector(candidates)));
  }))schedule();
 });
 let observing=false;
 return {
  update(rule?:AutoColorRule,value?:TextPalette){
   currentRule=rule;palette=value;
   const enabled=!!value&&(ruleAuto(rule,'text')||ruleAuto(rule,'icon'));
   if(enabled&&!observing){
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','data-spatial-exclude','data-ui-paint-owner']});
    observing=true;
   }else if(!enabled&&observing){observer.disconnect();observing=false;}
   schedule();
  },
 };
}

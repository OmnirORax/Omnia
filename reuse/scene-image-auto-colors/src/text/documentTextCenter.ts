import type {EditorView} from '@codemirror/view';
import {observeDocumentViewport} from './documentViewport.ts';
import {mergeVisibleTextBounds,visibleTextCenter,type ScreenTextBounds} from './visibleTextCenter.ts';
import {createIdleTextWork} from './idleTextWork.ts';

const MAX_CARRIER_RUNS=384;
function visibleDocumentText(view:EditorView){
 const width=window.innerWidth,height=window.innerHeight;
 if(!width||!height)return;
 const clip=view.scrollDOM.getBoundingClientRect(),range=document.createRange();
 let bounds:ScreenTextBounds|undefined,runs=0;
 const regions:ScreenTextBounds[]|undefined=visibleTextCenter.carrierEnabled?[]:undefined;
 const clipped=(rect:DOMRect)=>mergeVisibleTextBounds(undefined,{
  left:Math.max(rect.left,clip.left)/width,top:Math.max(rect.top,clip.top)/height,
  right:Math.min(rect.right,clip.right)/width,bottom:Math.min(rect.bottom,clip.bottom)/height,
 });
 for(const line of view.contentDOM.querySelectorAll<HTMLElement>('.cm-line')){
  const hasText=!!line.textContent?.trim();
  if(!hasText&&!line.querySelector('img, svg, canvas'))continue;
  range.selectNodeContents(line);
  const lineRegions:ScreenTextBounds[]|undefined=regions?[]:undefined;
  for(const rect of range.getClientRects()){
   const box=clipped(rect);if(!box)continue;
   bounds=mergeVisibleTextBounds(bounds,box);
   lineRegions?.push(box);
  }
  if(!regions||!lineRegions?.length)continue;
  if(!hasText||runs>=MAX_CARRIER_RUNS){regions.push(...lineRegions);continue;}
  const walker=document.createTreeWalker(line,NodeFilter.SHOW_TEXT);
  let node:Node|null;
  scan:while((node=walker.nextNode())){
   for(const word of (node.textContent??'').matchAll(/\S+/gu)){
    if(runs++>=MAX_CARRIER_RUNS){regions.push(...lineRegions);break scan;}
    range.setStart(node,word.index);range.setEnd(node,word.index+word[0].length);
    for(const rect of range.getClientRects()){const box=clipped(rect);if(box)regions.push(box);}
   }
  }
  for(const glyph of line.querySelectorAll('img, svg, canvas')){
   const box=clipped(glyph.getBoundingClientRect());if(box)regions.push(box);
  }
 }
 return {bounds,regions};
}

export function observeDocumentTextCenter(view:EditorView){
 const key={};
 let closed=false,stopViewport:(()=>void)|undefined;
 const work=createIdleTextWork(()=>{
  if(closed||!visibleTextCenter.enabled||!view.dom.isConnected)return;
  view.requestMeasure({key,read:view=>!closed&&visibleTextCenter.enabled?visibleDocumentText(view):undefined,write:extent=>{
   if(!closed)visibleTextCenter.updateDocument(key,extent?.bounds,extent?.regions);
  }});
 });
 const refresh=()=>{if(visibleTextCenter.enabled)work.request(visibleTextCenter.waitForIdle);};
 function demand(){
  if(visibleTextCenter.enabled){stopViewport??=observeDocumentViewport(view,refresh);refresh();}
  else {work.cancel();stopViewport?.();stopViewport=undefined;}
 }
 const stopDemand=visibleTextCenter.onDemand(demand);
 demand();
 return {refresh,dispose(){closed=true;work.dispose();stopDemand();stopViewport?.();visibleTextCenter.updateDocument(key);}};
}

import {ruleAuto,type AutoColorRule} from '../scene/autoColors.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import {createSpatialUiGlyphs} from './spatialUiGlyphs.ts';
import {screenSpatialPalette} from '../scene/documentWallpaper.ts';
import type {ResolvedPaint} from '../properties/visual.ts';
import {createSpatialFillSource} from './spatialFillSource.ts';
import {nativeArtwork,spatialOutput,type createSpatialPaintDiscovery,type PaintReporter} from './spatialPaintDiscovery.ts';

export function createSpatialNativeInk(discovery:ReturnType<typeof createSpatialPaintDiscovery>){
 const root=document.documentElement;
 const source=createSpatialFillSource(image=>{
  root.toggleAttribute('data-spatial-native-field',!!image);
  if(image)root.style.setProperty('--omnium-native-spatial-field',image);
  else root.style.removeProperty('--omnium-native-spatial-field');
 });
 const icons=new Set<HTMLElement>();
 const placements=new Map<HTMLElement,readonly [number,number]>();
 const pending=new Set<HTMLElement>();
 const manualText=new Set<Element>(),manualSymbols=new Set<Element>();
 const symbolReason=new Map<Element,string>(),textReason=new Map<Element,string>();
 let currentRule:AutoColorRule|undefined,palette:TextPalette|undefined,placementFrame=0;
 let paint:ResolvedPaint={},paletteKey='';
 const glyphs=createSpatialUiGlyphs(()=>requestAlignment(),()=>{glyphs.invalidate();requestAlignment();});
 const autoText=()=>ruleAuto(currentRule,'text'),autoGlow=()=>ruleAuto(currentRule,'textGlow');
 const enabled=()=>!!currentRule?.enabled&&!!currentRule.imageV2&&!!palette;

 function align(){
  placementFrame=0;
  const positions=[...pending].filter(element=>icons.has(element)&&element.isConnected).map(element=>{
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
  glyphs.render(paint,autoText(),autoGlow());
 }
 function requestAlignment(target?:Element){
  for(const element of icons)if(!target||target.contains(element))pending.add(element);
  if(!placementFrame)placementFrame=requestAnimationFrame(align);
 }
 const sizes=new ResizeObserver(()=>requestAlignment());
 const scroll=(event:Event)=>requestAlignment(event.target instanceof Element?event.target:undefined);
 document.addEventListener('scroll',scroll,{capture:true,passive:true});
 window.addEventListener('resize',()=>{glyphs.invalidate();requestAlignment();});
 document.fonts.addEventListener('loadingdone',()=>{glyphs.invalidate(true);requestAlignment();});
 discovery.onPlacement(requestAlignment);
 discovery.subscribe(refresh);

 function refresh(){
  const nextIcons=new Set<HTMLElement>(),glyphRuns:HTMLElement[]=[];
  manualText.clear();manualSymbols.clear();symbolReason.clear();textReason.clear();
  if(enabled())for(const entry of discovery.snapshot.elements){
   const {element,text,parts,maskedSymbol,manualInk,solidSymbol,nativeShadow}=entry;
   if(!(element instanceof HTMLElement))continue;
   if(!parts.some(part=>!part.reason))continue;
   if(maskedSymbol&&parts.some(part=>part.source==='CSS mask'&&!part.reason)){
    if(manualInk)manualSymbols.add(element);
    else if(ruleAuto(currentRule,'icon')){
     if(!solidSymbol)
      symbolReason.set(element,'The mask is painted by an image, translucent ink or a color format the icon path cannot preserve.');
     else nextIcons.add(element);
    }
   }
   if(!parts.some(part=>part.source==='DOM glyphs'&&!part.reason))continue;
   if(manualInk){manualText.add(element);continue;}
   if(nativeShadow){
    textReason.set(element,'The text uses a native shadow setting the shared glyph layer cannot preserve.');
    continue;
   }
   if(text.some(node=>nativeArtwork.test(node.data))){
    textReason.set(element,'The text contains native multicolor glyphs.');
    continue;
   }
   // Hiding direct glyphs must not suppress a child's independent native paint.
   // Native fields keep their own ink; arbitrary mixed child paint stays native.
   if([...element.children].some(child=>!spatialOutput(child)&&!child.matches('br,wbr,input,select,textarea,img,svg,[hidden]'))){
    textReason.set(element,'This mixed inline content has no independently replaceable native text run.');
    continue;
   }
   glyphRuns.push(element);
  }
  for(const element of icons)if(!nextIcons.has(element)){
   element.removeAttribute('data-spatial-native-ink');
   element.style.removeProperty('--omnium-native-spatial-x');element.style.removeProperty('--omnium-native-spatial-y');
   sizes.unobserve(element);placements.delete(element);
  }
  for(const element of nextIcons)if(!icons.has(element)){element.setAttribute('data-spatial-native-ink','icon');sizes.observe(element);}
  icons.clear();for(const element of nextIcons)icons.add(element);
  source.update(icons.size?palette:undefined);
  if(glyphRuns.length){glyphs.enroll(glyphRuns,discovery.snapshot.changed);glyphs.update(palette);}
  else glyphs.clear();
  requestAlignment();
 }
 const report:PaintReporter=({element},part)=>{
  if(part.source==='CSS mask'){
   if(!ruleAuto(currentRule,'icon')||manualSymbols.has(element))return {status:'manual',reason:'Auto icons is off or this symbol has explicit ink.'};
   if(icons.has(element as HTMLElement)&&root.hasAttribute('data-spatial-native-field'))return {status:'automatic',reason:'Native CSS mask samples the shared field.'};
   return {status:'unsupported',reason:symbolReason.get(element)??'The symbol color field is unavailable.'};
  }
  if(part.source!=='DOM glyphs'&&part.source!=='text-shadow')return;
  const glow=part.source==='text-shadow';
  if(!(glow?autoGlow():autoText())||manualText.has(element))return {status:'manual',reason:'This text paint channel is off or explicitly overridden.'};
  if(element.hasAttribute('data-spatial-gpu-glyph')&&(!glow||glyphs.glowApplied))
   return {status:'automatic',reason:'Shared GPU glyph compositor.'};
  return {status:'unsupported',reason:textReason.get(element)??(glow&&!glyphs.glowApplied?'The native shadow has no compatible resolved text glow profile.':
   (element instanceof HTMLElement?glyphs.reason(element):undefined)??'Glyph coverage or color field is unavailable.')};
 };
 return {report,
  update(rule:AutoColorRule|undefined,value:TextPalette|undefined,appearance:ResolvedPaint){
   const before=[enabled(),ruleAuto(currentRule,'icon'),paletteKey,paint.font,paint.fontSize,paint.embolden];
   currentRule=rule;paint=appearance;
   const screen=screenSpatialPalette(value),key=JSON.stringify(screen)??'';
   if(key!==paletteKey){paletteKey=key;palette=screen;}
   const after=[enabled(),ruleAuto(rule,'icon'),paletteKey,paint.font,paint.fontSize,paint.embolden];
   if(before.some((item,i)=>item!==after[i]))refresh();
   else requestAlignment();
  },
 };
}

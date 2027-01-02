import {sameValue} from '../core/equality.ts';
import {patternSourceTargets,ruleAuto,ruleAutoGlow,textContourActive,type AutoColorRule} from '../scene/autoColors.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import type {PaintLeaf} from '../scene/autoColorChannels.ts';
import {createSpatialUiGlyphs} from './spatialUiGlyphs.ts';
import {screenSpatialPalette} from '../scene/documentWallpaper.ts';
import type {ResolvedPaint} from '../properties/visual.ts';
import {createSpatialPlacementIndex} from './spatialPresentation.ts';
import {createSpatialFillSource} from './spatialFillSource.ts';
import {nativeArtwork,type createSpatialPaintDiscovery,type PaintChange,type PaintReporter} from './spatialPaintDiscovery.ts';

export function createSpatialNativeInk(discovery:ReturnType<typeof createSpatialPaintDiscovery>){
 const root=document.documentElement;
 const source=createSpatialFillSource(image=>{
  root.toggleAttribute('data-spatial-native-field',!!image);
  if(image)root.style.setProperty('--omnium-native-spatial-field',image);
  else root.style.removeProperty('--omnium-native-spatial-field');
 });
 const icons=new Set<HTMLElement>();
 // Native scrollbar pseudo-elements have no discovery entry of their own.
 const scrollbarOwners=new Set<HTMLElement>();
 function updateField(){
  const needed=icons.size||scrollbarOwners.size;
  source.update(needed?palette:undefined,false,selectedPatterns.has('icon'));
 }
 const iconPlacement=createSpatialPlacementIndex();
 const placements=new Map<HTMLElement,readonly [number,number]>();
 const pending=new Set<HTMLElement>();
 const manualText=new Set<Element>(),manualSymbols=new Set<Element>();
 const symbolReason=new Map<Element,string>(),textReason=new Map<Element,string>();
 let currentRule:AutoColorRule|undefined,palette:TextPalette|undefined,screenPalette:TextPalette|undefined,selectedPatterns:ReadonlySet<PaintLeaf>=new Set(),placementFrame=0;
 let paint:ResolvedPaint={};
 const glyphs=createSpatialUiGlyphs(schedule);
 const autoIcon=()=>ruleAuto(currentRule,'icon');
 const autoText=()=>ruleAuto(currentRule,'text'),autoGlow=()=>ruleAutoGlow(currentRule,'glyphGlow');
 const enabled=()=>!!currentRule?.enabled&&!!currentRule.imageV2&&!!palette;
 const readPatternTargets=()=>patternSourceTargets(currentRule,palette,['text','icon','textContour','glyphGlow']);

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
  glyphs.render(paint,autoText(),autoGlow(),autoIcon(),textContourActive(currentRule),selectedPatterns);
 }
 function schedule(){
  if(!placementFrame)placementFrame=requestAnimationFrame(align);
 }
 function requestAlignment(target:Element){
  glyphs.repositionWithin(target);
  for(const element of iconPlacement.within(target))pending.add(element);
  if(pending.size)schedule();
 }
 const sizes=new ResizeObserver(records=>{
  for(const {target} of records)if(icons.has(target as HTMLElement))pending.add(target as HTMLElement);
  if(pending.size)schedule();
 });
 const scroll=(event:Event)=>requestAlignment(event.target instanceof Element?event.target:root);
 document.addEventListener('scroll',scroll,{capture:true,passive:true});
 window.addEventListener('resize',()=>{glyphs.invalidate();requestAlignment(root);});
 document.fonts.addEventListener('loadingdone',()=>{glyphs.invalidate(true);requestAlignment(root);});
 discovery.onPlacement(requestAlignment);
 discovery.subscribe(refresh);

 function refresh(changes:Iterable<PaintChange>){
  const hadConsumers=!!(icons.size||scrollbarOwners.size);
  let touched=false;
  for(const {element,entry,geometry} of changes){
   if(element instanceof SVGSVGElement){
    const symbol=entry?.parts.find(part=>part.source==='SVG'&&!part.reason&&!part.excluded);
    if(enabled()&&autoIcon()&&symbol&&!entry?.manualInk){glyphs.enroll(element,geometry);touched=true;}
    else glyphs.withdraw(element);
    continue;
   }
   if(!(element instanceof HTMLElement))continue;
   if(geometry)glyphs.invalidateNear(element);
   if(entry&&autoIcon()&&(element.dataset.uiPaintOwner==='document'||element.classList.contains('panel')||element.id==='tools'))scrollbarOwners.add(element);
   else scrollbarOwners.delete(element);
   const hadIcon=icons.has(element);
   manualText.delete(element);manualSymbols.delete(element);symbolReason.delete(element);textReason.delete(element);
   const parts=enabled()?entry?.parts:undefined;
   let icon=false,glyph=false;
   if(parts?.some(part=>part.source==='CSS mask'&&!part.reason)){
    if(entry!.manualInk)manualSymbols.add(element);
    else if(ruleAuto(currentRule,'icon')){
     if(entry!.solidSymbol)icon=true;
     else symbolReason.set(element,'The mask is painted by an image, translucent ink or a color format the icon path cannot preserve.');
    }
   }
   if(parts?.some(part=>part.source==='DOM glyphs'&&!part.reason)){
    if(entry!.manualInk)manualText.add(element);
    else if(entry!.nativeShadow&&!autoGlow())textReason.set(element,'The text uses an independent native shadow while automatic glow is off.');
    else if(entry!.text.some(node=>nativeArtwork.test(node.data)))textReason.set(element,'The text contains native multicolor glyphs.');
    // The mask contains only direct text nodes. Unmarked child elements retain
    // native ink through the replacement CSS; their own coverage remains independent.
    else glyph=true;
   }
   if(glyph){glyphs.enroll(element,geometry);touched=true;}
   else glyphs.withdraw(element);
   if(icon&&(!hadIcon||geometry))iconPlacement.track(element);
   if(icon&&!hadIcon){
    icons.add(element);element.setAttribute('data-spatial-native-ink','icon');sizes.observe(element);
    pending.add(element);
   }else if(!icon&&hadIcon){
    icons.delete(element);iconPlacement.remove(element);element.removeAttribute('data-spatial-native-ink');
    element.style.removeProperty('--omnium-native-spatial-x');element.style.removeProperty('--omnium-native-spatial-y');
    sizes.unobserve(element);placements.delete(element);
   }else if(icon&&geometry)pending.add(element);
  }
  if(hadConsumers!==!!(icons.size||scrollbarOwners.size))updateField();
  if(touched)glyphs.update(palette,selectedPatterns);
  if(pending.size)schedule();
 }
 const report:PaintReporter=({element,manualInk},part)=>{
  if(part.source==='SVG'&&element instanceof SVGSVGElement){
   if(!autoIcon()||manualInk)return {status:'manual',reason:'Auto icons is off or this SVG uses explicit ink.'};
   if(element.hasAttribute('data-spatial-gpu-svg'))return {status:'automatic',reason:'Native SVG coverage in the shared AC glyph compositor.'};
   return {status:'unsupported',reason:glyphs.reason(element)??'A valid SVG coverage snapshot or field is unavailable.'};
  }
  if(part.source==='CSS mask'){
   if(!ruleAuto(currentRule,'icon')||manualSymbols.has(element))return {status:'manual',reason:'Auto icons is off or this symbol has explicit ink.'};
   if(icons.has(element as HTMLElement)&&root.hasAttribute('data-spatial-native-field'))return {status:'automatic',reason:'Native CSS mask samples the shared field.'};
   return {status:'unsupported',reason:symbolReason.get(element)??'The symbol color field is unavailable.'};
  }
  if(part.source!=='DOM glyphs'&&part.source!=='text-shadow')return;
  const glow=part.source==='text-shadow';
  if(!(glow?autoGlow():autoText())||manualText.has(element))return {status:'manual',reason:'This text paint channel is off or explicitly overridden.'};
  if(element.hasAttribute('data-spatial-gpu-glyph')&&(!glow||glyphs.glowApplied(element)))
   return {status:'automatic',reason:'Shared GPU glyph compositor.'};
  return {status:'unsupported',reason:textReason.get(element)??(glow&&!glyphs.glowApplied(element)?'The native shadow has no compatible resolved text glow profile.':
   (element instanceof HTMLElement?glyphs.reason(element):undefined)??'Glyph coverage or color field is unavailable.')};
 };
 const glyphInputs=()=>[enabled(),autoIcon(),autoText(),autoGlow(),textContourActive(currentRule),[...selectedPatterns],paint.glow,paint.glowSpread,paint.fieldGlowTechnique,
  autoText()?undefined:paint.color,autoGlow()?undefined:paint.glowColor];
 return {report,get metrics(){return glyphs.metrics;},
  update(rule:AutoColorRule|undefined,value:TextPalette|undefined,appearance:ResolvedPaint){
   const before=glyphInputs(),wasEnabled=enabled(),iconsEnabled=ruleAuto(currentRule,'icon'),wasAutoGlow=autoGlow();
   const fontChanged=paint.font!==appearance.font||paint.fontSize!==appearance.fontSize||paint.embolden!==appearance.embolden;
   currentRule=rule;paint=appearance;palette=value;
   const nextPatterns=readPatternTargets(),nextScreen=screenSpatialPalette(value,nextPatterns.size>0);
   const fieldChanged=!sameValue([nextScreen,[...nextPatterns]],[screenPalette,[...selectedPatterns]]);
   screenPalette=nextScreen;selectedPatterns=nextPatterns;
   if(wasEnabled!==enabled()||iconsEnabled!==ruleAuto(rule,'icon')||wasAutoGlow!==autoGlow()){
    refresh(Array.from(discovery.elements,entry=>({element:entry.element,entry,geometry:false})));
    if(!enabled())glyphs.clear();
   }
   if(fieldChanged&&enabled()){
    updateField();
    glyphs.update(palette,selectedPatterns);
   }
   if(fontChanged)glyphs.invalidate();
   else if(!sameValue(before,glyphInputs()))glyphs.invalidatePaint();
  },
 };
}

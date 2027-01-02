import {withoutRootPresentationPaint,spatialStyleChanges} from './spatialPresentationStyle.ts';
import {BUTTON_CONTOUR_SELECTOR,UI_BORDER_SELECTOR} from '../composer/runtime/appearance/registry.ts';
import {nativeAppearance} from '../composer/runtime/historyBridge.ts';

export type PaintKind='text'|'fill'|'contour'|'symbol'|'glow';
export type PaintPart={kind:PaintKind;source:string;reason?:string;excluded?:boolean};
export type PaintElement={
 element:Element;parts:PaintPart[];text:Text[];owner?:HTMLElement;
 background:'button'|'background';contour:'border'|'buttonBorder';managedGlow:boolean;maskedSymbol:boolean;
 manualInk:boolean;solidSymbol:boolean;nativeShadow:boolean;
};
export type NativePaint={
 backgroundColor:string;backgroundImage:string;borderColors:string[];
 backgroundBrightness:number;borderBrightness:number;
};
export type PaintChange={element:Element;entry?:PaintElement;geometry:boolean};
const geometryProperties=[
 'display','visibility','position','zIndex','isolation','contain','contentVisibility','overflowX','overflowY','transform','translate','rotate','scale',
 'perspective','opacity','clipPath','maskImage','mixBlendMode','filter','backdropFilter','appearance','backgroundClip','borderImageSource',
 'width','height','boxSizing','minWidth','maxWidth','minHeight','maxHeight','padding','margin','gap','alignItems','justifyContent','gridTemplateColumns','gridTemplateRows','flex',
 'borderTopWidth','borderRightWidth','borderBottomWidth','borderLeftWidth','borderTopStyle','borderRightStyle','borderBottomStyle','borderLeftStyle',
 'borderTopLeftRadius','borderTopRightRadius','borderBottomRightRadius','borderBottomLeftRadius',
 'font','lineHeight','fontKerning','fontFeatureSettings','fontVariationSettings','fontVariantCaps','letterSpacing','wordSpacing','whiteSpace',
 'textTransform','textAlign','direction','writingMode','webkitTextStrokeWidth',
] as const;
const replacementAttributes=['data-spatial-native-surface','data-spatial-gpu-background','data-spatial-gpu-border','data-spatial-glow-replaced','data-spatial-native-ink','data-spatial-gpu-glyph','data-spatial-gpu-svg'];
const exclusionReason='An explicit paint owner or exclusion controls this subtree.';
function outerSvg(element:SVGElement){
 let svg=element instanceof SVGSVGElement?element:element.ownerSVGElement;
 while(svg?.ownerSVGElement)svg=svg.ownerSVGElement;
 return svg;
}
export type PaintReporter=(entry:PaintElement,part:PaintPart)=>{status:'automatic'|'manual'|'excluded'|'unsupported';reason:string}|undefined;

const withoutOutputStyles=(style:string)=>style.replace(/--omnium-native-spatial-(?:x|y|field|background-ink|button-ink|icon-opacity|icon-brightness):[^;]*;?/g,'').trim();
export const spatialOutput=(node:Node)=>node instanceof Element&&node.hasAttribute('data-spatial-presentation');
export const nativeArtwork=/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3\uFE0F]/u;

// color-mix(in srgb, ...) can serialize as color(srgb ...) rather than rgb().
// Both forms supply the same coverage alpha; no conversion or raster is needed.
const legacyInk=/^rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\s*\)$/;
const srgbInk=/^color\(srgb\s+([+\-.\deE]+)\s+([+\-.\deE]+)\s+([+\-.\deE]+)(?:\s*\/\s*([+\-.\deE]+))?\s*\)$/;
export function parseSpatialInk(value:string):readonly [number,number,number,number]|undefined{
 if(value==='transparent')return [0,0,0,0];
 const legacy=legacyInk.exec(value);
 if(legacy)return [Number(legacy[1])/255,Number(legacy[2])/255,Number(legacy[3])/255,Number(legacy[4]??1)];
 const srgb=srgbInk.exec(value);
 if(!srgb)return;
 const ink=[Number(srgb[1]),Number(srgb[2]),Number(srgb[3]),Number(srgb[4]??1)] as const;
 return ink.every(Number.isFinite)?ink:undefined;
}
const visibleInk=(color:string)=>(parseSpatialInk(color)?.[3]??1)>0;
const borderSides=['top','right','bottom','left'];
const transparentShadow='rgba(0, 0, 0, 0) 0px 0px 0px 0px';
const boxGlowProfile=(textShadow:string)=>textShadow==='none'?'':textShadow.split(/, (?![^()]*\))/).map(layer=>layer+' 0px').join(', ');
function decoration(style:CSSStyleDeclaration):PaintPart[]{
 const parts:PaintPart[]=[];
 if(visibleInk(style.backgroundColor))parts.push({kind:'fill',source:'background-color'});
 if(style.backgroundImage!=='none')parts.push({kind:'fill',source:'background-image',reason:'Image and gradient backgrounds keep their native paint.',excluded:true});
 if(borderSides.some(side=>parseFloat(style.getPropertyValue(`border-${side}-width`))>0&&visibleInk(style.getPropertyValue(`border-${side}-color`)))||style.borderImageSource!=='none')
  parts.push({kind:'contour',source:'border'});
 if(parseFloat(style.outlineWidth)>0&&style.outlineStyle!=='none'&&visibleInk(style.outlineColor))
  parts.push({kind:'contour',source:'outline',reason:'CSS outlines have no coverage mask.'});
 if(style.boxShadow!=='none'&&style.boxShadow!==transparentShadow)parts.push({kind:'glow',source:'box-shadow'});
 if(style.filter.includes('drop-shadow('))parts.push({kind:'glow',source:'drop-shadow',reason:'Filter shadows keep their native effect stack.'});
 return parts;
}
function fixedPaintOwner(element:HTMLElement,style:CSSStyleDeclaration){
 if(style.position==='fixed')return element;
 // A separate canvas needs a stacking context to keep it behind its own children.
 if(style.position==='absolute'&&(style.zIndex!=='auto'||style.isolation==='isolate'))return element;
 return undefined;
}

const documentPaintOwner=(element:Element)=>element.getAttribute('data-ui-paint-owner')==='document';
const owned=(element:Element)=>element.hasAttribute('data-spatial-exclude')||element.hasAttribute('data-ui-paint-owner')&&!documentPaintOwner(element);

// Document-owned buttons suppress UI chrome, but their inline symbols still
// belong to the same SVG renderer as the surrounding role header.
export function visitDocumentSymbols(node:Node,visit:(svg:SVGSVGElement)=>void){
 if(!(node instanceof Element)||spatialOutput(node)||owned(node))return;
 if(node instanceof SVGSVGElement){visit(node);return;}
 if(node.matches('img,video,canvas,iframe,object,embed'))return;
 for(const child of node.children)visitDocumentSymbols(child,visit);
}

export function createSpatialPaintDiscovery(){
 const root=document.documentElement;
 const inventory=new Map<Element,PaintElement>();
 const styles=new WeakMap<Element,{native:NativePaint;geometry:string;paint:string;owner?:HTMLElement}>();
 const structural=new Set<Element>(),subtrees=new Set<Element>(),refresh=new Map<Element,boolean>(),removed=new Set<Element>();
 const listeners=new Set<(changes:readonly PaintChange[])=>void>();
 const placements=new Set<(element:Element)=>void>();
 let unsubscribeAppearance:(()=>void)|undefined;
 let queued=false,enabled=false;
 let scans=0,visited=0,paintReads=0,localRestores=0,updates=0;
 const changes=new Map<Element,PaintChange>();
 type Context={owner?:HTMLElement;excluded:boolean;blocked:boolean};
 const contexts=new Map<Element,Context>();
 const openContext:Context={excluded:false,blocked:false};
 function context(element:Element|null):Context{
  if(!element)return openContext;
  const cached=contexts.get(element);if(cached)return cached;
  const inherited=context(element.parentElement),style=getComputedStyle(element);
  const own=element instanceof HTMLElement?fixedPaintOwner(element,style):undefined;
  const result={owner:own??inherited.owner,excluded:inherited.excluded||owned(element),
   blocked:inherited.blocked||style.display==='none'||style.contentVisibility==='hidden'||style.opacity==='0'||
    spatialOutput(element)||element.hasAttribute('data-ui-paint-owner')&&!documentPaintOwner(element)||element instanceof SVGElement||
    element.matches('img,video,canvas,iframe,object,embed')};
  contexts.set(element,result);return result;
 }
 let standardShadow='',standardBoxGlow='',standardFillAlpha=1;

 function changed(element:Element,entry:PaintElement|undefined,geometry:boolean){
  if(entry)inventory.set(element,entry);else inventory.delete(element);
  changes.set(element,{element,entry,geometry:geometry||!!changes.get(element)?.geometry});
 }
 function forget(element:Element){
  if(element.hasAttribute('data-spatial-native-surface')&&element instanceof HTMLElement){element.removeAttribute('data-spatial-native-surface');}
  styles.delete(element);
  if(inventory.has(element))changed(element,undefined,true);
 }
 function unmark(element:Element,attribute:string,restore:(()=>void)[]){
  const value=element.getAttribute(attribute);
  if(value!==null){element.removeAttribute(attribute);restore.push(()=>element.setAttribute(attribute,value));}
 }
 function read(element:Element,forceGeometry:boolean){
  const restore:(()=>void)[]=[];
  if(replacementAttributes.some(attribute=>element.hasAttribute(attribute))||root.hasAttribute('data-spatial-contour-alpha')&&element.matches(UI_BORDER_SELECTOR)){
   element.setAttribute('data-spatial-native-read','');
   restore.push(()=>element.removeAttribute('data-spatial-native-read'));
  }
  // Glyph concealment inherits. Recover that paint only along this element's ancestor chain.
  for(let parent=element.parentElement;parent;parent=parent.parentElement)unmark(parent,'data-spatial-gpu-glyph',restore);
  if(restore.length)localRestores++;
  paintReads++;
  try{return readNative(element,getComputedStyle(element),forceGeometry);}
  finally{for(let i=restore.length-1;i>=0;i--)restore[i]();}
 }
 function readNative(element:Element,style:CSSStyleDeclaration,forceGeometry:boolean){
   const old=styles.get(element);
   const inherited=context(element.parentElement);
   if(inherited.blocked||style.display==='none'||style.contentVisibility==='hidden'||style.opacity==='0'){forget(element);return;}
   const html=element instanceof HTMLElement;
   const owner=(html?fixedPaintOwner(element,style):undefined)??inherited.owner;
   const excluded=inherited.excluded||owned(element);
   const visible=style.visibility==='visible';
   const parts=visible?decoration(style):[];
   if(visible&&element.hasAttribute('data-ui-paint-owner'))
    parts.push({kind:'fill',source:'owned paint subtree',excluded:true,reason:'A separate appearance renderer owns the subtree.'});
   const text:Text[]=[];
   const mask=style.maskImage!=='none';
   const maskedSymbol=visible&&html&&mask&&(visibleInk(style.backgroundColor)||style.backgroundImage!=='none');
   let replacedElement=false;
   if(visible){
    if(maskedSymbol){
     // The fill is the symbol’s source paint. It is not a second box.
     for(let i=parts.length-1;i>=0;i--)if(parts[i].kind==='fill')parts.splice(i,1);
     parts.push({kind:'symbol',source:'CSS mask'});
    }
    if(element instanceof SVGElement){
     if(element.localName==='svg')parts.push({kind:'symbol',source:'SVG'});
     replacedElement=true;
    }
    if(element.matches('img,video,canvas,iframe,object,embed')){
     parts.push({kind:'fill',source:element.localName,excluded:true,reason:'Image, embedded content or a separate renderer owns these pixels.'});
     replacedElement=true;
    }
    if(element.shadowRoot)parts.push({kind:'symbol',source:'shadow root',reason:'Shadow-tree paint requires a separate discovery boundary.'});
    if(element.matches('select,textarea,input:not([type]),input:is([type=text],[type=search],[type=email],[type=url],[type=tel],[type=password],[type=number],[type=date],[type=time],[type=datetime-local],[type=month],[type=week],[type=file],[type=button],[type=submit],[type=reset])'))
     parts.push({kind:'text',source:'native field',reason:'Browser-owned control value or placeholder has no DOM glyph coverage.'});
    if(element.matches('input[type=checkbox],input[type=radio],input[type=range],input[type=color]')&&style.appearance!=='none')
     parts.push({kind:'symbol',source:'native control',reason:'The browser owns this control’s internal geometry.'});
    if(!replacedElement)for(const node of element.childNodes)if(node instanceof Text&&node.data.trim())text.push(node);
    const nativeText=element.matches('textarea,select,option')||element instanceof HTMLElement&&element.isContentEditable;
    if(text.length&&!nativeText){
     const fillAlpha=parseSpatialInk(style.webkitTextFillColor)?.[3];
     const reason=!html?'Non-HTML text has no reconstructed glyph mask.':
      style.backgroundClip.split(',').some(clip=>clip.trim()==='text')?'A background image or fill already paints the native glyphs.':
      fillAlpha!==undefined&&fillAlpha<1&&(Math.abs(fillAlpha-standardFillAlpha)>1/255||style.getPropertyValue('--omnium-native-spatial-manual').trim()==='yes')?'The glyph compositor cannot preserve independent authored text fill alpha.':undefined;
     parts.push({kind:'text',source:'DOM glyphs',reason});
     if(style.textDecorationLine!=='none')parts.push({kind:'contour',source:'text decoration',reason:'Decorations such as underlines have no glyph or box mask.'});
     if(style.textShadow!=='none')parts.push({kind:'glow',source:'text-shadow',reason});
    }else if(text.length&&element instanceof HTMLElement&&element.isContentEditable){
     parts.push({kind:'text',source:'editable glyphs',reason:'Editable text stays native to preserve selection and caret behavior.'});
     if(style.textShadow!=='none')parts.push({kind:'glow',source:'text-shadow',reason:'Editable text stays native to preserve selection and caret behavior.'});
    }
   }
   const backgroundRoute=style.getPropertyValue('--omnium-spatial-background').trim();
   const background=backgroundRoute==='button'||element.matches('button,[role=button]')?'button':'background';
   const sharedEmitter=backgroundRoute==='checkbox';
   if(visible&&sharedEmitter&&parts.some(part=>part.source==='background-color'))parts.push({kind:'glow',source:'shared solid emitter'});
   const contour=background==='button'||element.matches(BUTTON_CONTOUR_SELECTOR)?'buttonBorder':'border';
   // AC contour glow is owned by the contour carrier, not by the glyph CSS shadow.
   const automaticContourGlow=visible&&html&&element.matches(UI_BORDER_SELECTOR)&&!element.matches('.panel-edge')&&
    parts.some(part=>part.source==='border')&&element.style.getPropertyPriority('box-shadow')!=='important'&&
    root.hasAttribute(contour==='border'?'data-spatial-auto-window-contour-glow':'data-spatial-auto-button-contour-glow');
   const managedGlow=automaticContourGlow||!!standardBoxGlow&&(style.boxShadow===standardBoxGlow||style.boxShadow===`${transparentShadow}, ${standardBoxGlow}`);
   if(automaticContourGlow&&!parts.some(part=>part.source==='box-shadow'))parts.push({kind:'glow',source:'box-shadow'});
   if(excluded)for(const part of parts){part.excluded=true;part.reason=exclusionReason;}
   const manualInk=style.getPropertyValue('--omnium-native-spatial-manual').trim()==='yes';
   const solidSymbol=maskedSymbol&&style.backgroundImage==='none'&&parseSpatialInk(style.backgroundColor)?.[3]===1;
   const nativeShadow=style.textShadow!==standardShadow;
   const native:NativePaint={
    backgroundColor:style.backgroundColor,backgroundImage:style.backgroundImage,
    borderColors:borderSides.map(side=>style.getPropertyValue(`border-${side}-color`)),
    backgroundBrightness:Number(style.getPropertyValue('--omnium-spatial-background-brightness')||1),
    borderBrightness:Number(style.getPropertyValue('--omnium-spatial-border-brightness')||1),
   };
   // Native fallback uses the discovered paint itself; no extra masks or geometry.
   if(html&&element!==root&&element!==document.body){
    const alpha=parseSpatialInk(native.backgroundColor)?.[3];
    const solid=!sharedEmitter&&!excluded&&parts.some(p=>p.source==='background-color'&&!p.reason)&&native.backgroundImage==='none'&&alpha!==undefined&&alpha>0&&element.style.getPropertyPriority('background-color')!=='important';
    if(solid){
     if(element.getAttribute('data-spatial-native-surface')!==background)element.setAttribute('data-spatial-native-surface',background);
    }else if(element.hasAttribute('data-spatial-native-surface')){
     element.removeAttribute('data-spatial-native-surface');
    }
   }
   const geometry=geometryProperties.map(key=>style[key]).join('\0');
   const paint=JSON.stringify([parts,background,contour,managedGlow,maskedSymbol,manualInk,solidSymbol,nativeShadow,native]);
   styles.set(element,{native,geometry,paint,owner});
   const geometryChanged=forceGeometry||!old||old.geometry!==geometry||old.owner!==owner;
   if(!geometryChanged&&old.paint===paint&&!(element instanceof SVGSVGElement))return;
   if(parts.length||inventory.has(element)||geometryChanged&&old)changed(element,parts.length?{
    element,parts,text,owner,background,contour,managedGlow,maskedSymbol,manualInk,solidSymbol,nativeShadow,
   }:undefined,geometryChanged);
 }
 function tree(branch:Element,visit:(element:Element)=>void){
  if(spatialOutput(branch))return;
  visit(branch);
  if(documentPaintOwner(branch)){
   visitDocumentSymbols(branch,visit);
   return;
  }
  if(branch.hasAttribute('data-ui-paint-owner')||branch.hasAttribute('data-spatial-exclude')||branch instanceof SVGElement||branch.matches('img,video,canvas,iframe,object,embed'))return;
  for(const child of branch.children)tree(child,visit);
 }
 function flush(){
  queued=false;
  if(!enabled)return;
  const rootStyle=getComputedStyle(root);
  standardFillAlpha=parseSpatialInk(rootStyle.webkitTextFillColor)?.[3]??1;
  standardShadow=rootStyle.textShadow;
  standardBoxGlow=boxGlowProfile(standardShadow);
  for(const branch of removed)tree(branch,forget);
  if(structural.size)scans++;
  for(const branch of structural)if(branch.isConnected)tree(branch,element=>{
   visited++;refresh.set(element,true);
  });
  for(const branch of subtrees)if(branch.isConnected)tree(branch,element=>{
   if(!refresh.has(element))refresh.set(element,false);
  });
  for(const [element,geometry] of refresh)if(element.isConnected)read(element,geometry);
  structural.clear();removed.clear();subtrees.clear();refresh.clear();contexts.clear();
  if(changes.size){
   updates+=changes.size;
   const batch=[...changes.values()];changes.clear();
   for(const listener of listeners)listener(batch);
  }
 }
 function schedule(){
  if(enabled&&!queued){queued=true;queueMicrotask(flush);}
 }
 function invalidateStyles(branch:Element=root){
  subtrees.add(branch);schedule();
 }
 function invalidateElement(element:Element,geometry=false){
  refresh.set(element,geometry||!!refresh.get(element));schedule();
 }
 const dispatchPlacement=(target:Element)=>{for(const listener of placements)listener(target);};
 const observer=new MutationObserver(records=>{
  const moved=new Set<Element>();
  for(const record of records){
   const target=record.target instanceof Element?record.target:record.target.parentElement;
   if(!target||spatialOutput(target))continue;
   const attribute=record.attributeName;
   // Excluded artwork is a stable paint boundary. Its internal DOM and pointer
   // activity cannot change the containing UI window's AC geometry.
   const excluded=target.closest('[data-spatial-exclude]');
   if(excluded&&(excluded!==target||record.type==='childList'||record.type==='characterData'))continue;
   // Range input already publishes its actual visual interaction through input.
   // Its accessibility readout is not a second geometry change.
   if(attribute==='aria-valuetext'&&target.matches('input[type=range]'))continue;
   if(target===root&&(attribute==='data-spatial-paint-revision'||attribute==='data-spatial-auto-window-contour-glow'||attribute==='data-spatial-auto-button-contour-glow')){invalidateStyles();continue;}
   if(attribute?.startsWith('data-spatial-')&&attribute!=='data-spatial-exclude')continue;
   if(attribute&&record.oldValue===target.getAttribute(attribute))continue;
   const owner=target.closest('[data-ui-paint-owner]');
   if(owner&&(owner!==target||record.type!=='attributes')){
    // CodeMirror mounts and recycles widgets without changing the editor root.
    // Follow only added/removed symbols, never rediscover the document text.
    if(documentPaintOwner(owner)&&record.type==='childList'){
     for(const node of record.removedNodes)visitDocumentSymbols(node,svg=>removed.add(svg));
     for(const node of record.addedNodes)visitDocumentSymbols(node,svg=>structural.add(svg));
     if(removed.size||structural.size)schedule();
    }
    continue;
   }
   if(document.head.contains(target)){invalidateStyles();continue;}
   if(target instanceof SVGElement&&target.ownerSVGElement){
    invalidateElement(outerSvg(target)!);
    continue;
   }
   if(record.type==='childList'){
    const nodes=[...record.addedNodes,...record.removedNodes];
    if(nodes.every(spatialOutput))continue;
    for(const node of record.removedNodes)if(node instanceof Element&&!spatialOutput(node))removed.add(node);
    for(const node of record.addedNodes)if(node instanceof Element&&!spatialOutput(node))structural.add(node);
    invalidateElement(target,true);
    // Keep sibling-driven layout and paint current without enrolling existing siblings again.
    for(const sibling of target.children)if(!spatialOutput(sibling)&&!structural.has(sibling))invalidateElement(sibling);
    continue;
   }
   if(record.type==='characterData'){
    if(record.oldValue!==record.target.nodeValue)invalidateElement(target,true);
    continue;
   }
   if(attribute==='style'&&(target instanceof HTMLElement||target instanceof SVGSVGElement)){
    let before=withoutOutputStyles(record.oldValue??''),after=withoutOutputStyles(target.style.cssText);
    if(target===root){before=withoutRootPresentationPaint(before);after=withoutRootPresentationPaint(after);}
    if(before===after)continue;
    const change=spatialStyleChanges(before,after);
    if(change.placement&&!moved.has(target)){moved.add(target);dispatchPlacement(target);}
    if(!change.other)continue;
   }
   if(attribute==='data-ui-paint-owner'){
    // A changed ownership boundary can reveal or withdraw a whole previously owned subtree.
    if(target.hasAttribute(attribute))for(const child of target.children)removed.add(child);
    else for(const child of target.children)structural.add(child);
   }
   invalidateStyles(target);
   if(target.parentElement)invalidateElement(target.parentElement);
  }
 });
 const onViewport=()=>invalidateStyles();
 const onInteraction=(event:Event)=>{
  const related=event instanceof MouseEvent?event.relatedTarget:null;
  const crossing=event.type==='pointerover'||event.type==='pointerout';
  for(const target of [event.target,related])if(target instanceof Element){
   if(target.closest('[data-spatial-exclude]'))continue;
   if(target.closest('[data-ui-paint-owner]')){
    // A scaled press or feedback icon can temporarily require native paint.
    if(event.type==='transitionend'&&documentPaintOwner(target))
     visitDocumentSymbols(target,svg=>invalidateElement(svg,true));
    continue;
   }
   if(event.type==='pointerover'&&target instanceof SVGElement&&related instanceof SVGElement&&target===event.target){
    const svg=outerSvg(target);
    // Hover can change between controls even when the pointer never leaves the SVG.
    const control='a,[role="button"],[tabindex]';
    if(svg?.contains(related)&&target.closest(control)!==related.closest(control))invalidateElement(svg);
   }
   for(let p:Element|null=target;p&&p!==document.body;p=p.parentElement){
    if(crossing&&related instanceof Node&&p.contains(related))break;
    if(!(p instanceof SVGElement)||p instanceof SVGSVGElement&&!p.ownerSVGElement)invalidateElement(p);
   }
  }
 };
 const interactions=['pointerover','pointerout','pointerdown','pointerup','focusin','focusout','input','change','transitionend','animationend'];
 return {
  get elements(){return inventory.values();},
  nativePaint(element:Element){return styles.get(element)?.native;},
  get metrics(){return {scans,visited,paintReads,localRestores,updates};},
  subscribe(listener:(changes:readonly PaintChange[])=>void){listeners.add(listener);return()=>listeners.delete(listener);},
  onPlacement(listener:(element:Element)=>void){placements.add(listener);return()=>placements.delete(listener);},
  start(){
   if(enabled)return;
   enabled=true;
   observer.observe(root,{subtree:true,childList:true,characterData:true,characterDataOldValue:true,attributes:true,attributeOldValue:true});
   for(const event of interactions)document.addEventListener(event,onInteraction,true);
   window.addEventListener('resize',onViewport);
   unsubscribeAppearance=nativeAppearance.subscribe(onViewport);
   structural.add(root);schedule();
  },
  stop(){
   if(!enabled)return;
   enabled=false;observer.disconnect();structural.clear();subtrees.clear();removed.clear();refresh.clear();
   for(const element of inventory.keys())forget(element);
   for(const event of interactions)document.removeEventListener(event,onInteraction,true);
   window.removeEventListener('resize',onViewport);
   unsubscribeAppearance?.();unsubscribeAppearance=undefined;
   const batch=[...changes.values()];changes.clear();
   for(const listener of listeners)listener(batch);
  },
 };
}

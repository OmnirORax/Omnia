import {nativeAppearance} from '../composer/runtime/historyBridge.ts';

export type PaintKind='text'|'fill'|'contour'|'symbol'|'glow';
export type PaintPart={kind:PaintKind;source:string;reason?:string;excluded?:boolean};
export type PaintElement={
 element:Element;parts:PaintPart[];text:Text[];owner?:HTMLElement;
 background:'button'|'background';managedGlow:boolean;maskedSymbol:boolean;
 manualInk:boolean;solidSymbol:boolean;nativeShadow:boolean;
};
export type PaintSnapshot={elements:readonly PaintElement[];changed:ReadonlySet<Element>};
export type PaintReporter=(entry:PaintElement,part:PaintPart)=>{status:'automatic'|'manual'|'excluded'|'unsupported';reason:string}|undefined;

const positionOnly=/^(left|right|top|bottom):/;
const translation=/^transform:\s*translate(?:3d|X|Y)?\(\s*[-.\d]+px(?:,\s*[-.\d]+px){0,2}\)$/;
const withoutOutputStyles=(style:string)=>style.replace(/--omnium-native-spatial-(?:x|y|field):[^;]*;?/g,'').trim();
const withoutPlacement=(style:string)=>style.split(';').map(part=>part.trim()).filter(part=>part&&!positionOnly.test(part))
 .map(part=>translation.test(part)?'transform:translate':part).join(';');
export const spatialOutput=(node:Node)=>node instanceof Element&&node.hasAttribute('data-spatial-presentation');
export const nativeArtwork=/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20E3\uFE0F]/u;

export function parseSpatialInk(value:string):readonly [number,number,number,number]|undefined{
 if(value==='transparent')return [0,0,0,0];
 const match=value.match(/^rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\s*\)$/);
 return match?[Number(match[1])/255,Number(match[2])/255,Number(match[3])/255,Number(match[4]??1)]:undefined;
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
function fixedPaintOwner(element:HTMLElement,style:CSSStyleDeclaration,parent?:HTMLElement){
 if(style.position==='fixed')return element;
 // A separate canvas needs a stacking context to keep it behind its own children.
 if(style.position==='absolute'&&(style.zIndex!=='auto'||style.isolation==='isolate'))return element;
 return parent;
}

export function createSpatialPaintDiscovery(){
 const root=document.documentElement;
 const inventory=new Map<Element,PaintElement>();
 const dirty=new Set<Element>();
 const listeners=new Set<(snapshot:PaintSnapshot)=>void>();
 let unsubscribeAppearance:(()=>void)|undefined;
 let queued=false,enabled=false,snapshot:PaintSnapshot={elements:[],changed:new Set()};
 let scans=0,visited=0;
 const owned=(element:Element)=>element.hasAttribute('data-ui-paint-owner')||element.hasAttribute('data-spatial-exclude');

 function scan(branch:Element,changed:Set<Element>,standardShadow:string,standardBoxGlow:string){
  for(const element of inventory.keys())if(!element.isConnected||element===branch||branch.contains(element)){
   inventory.delete(element);changed.add(element);
  }
  if(!branch.isConnected)return;
  let inheritedOwner:HTMLElement|undefined,inheritedExclusion:string|undefined;
  const parents:Element[]=[];
  for(let parent=branch.parentElement;parent;parent=parent.parentElement)parents.unshift(parent);
  for(const parent of parents){
   const style=getComputedStyle(parent);
   if(style.display==='none'||style.contentVisibility==='hidden'||style.opacity==='0'||spatialOutput(parent)||parent.hasAttribute('data-ui-paint-owner'))return;
   if(parent instanceof HTMLElement)inheritedOwner=fixedPaintOwner(parent,style,inheritedOwner);
   if(owned(parent))inheritedExclusion='An explicit paint owner or exclusion controls this subtree.';
  }
  function visit(element:Element,parentOwner?:HTMLElement,exclusion?:string){
   if(spatialOutput(element))return;
   const style=getComputedStyle(element);
   visited++;
   if(style.display==='none'||style.contentVisibility==='hidden'||style.opacity==='0')return;
   const html=element instanceof HTMLElement,owner=html?fixedPaintOwner(element,style,parentOwner):parentOwner;
   if(owned(element))exclusion='An explicit paint owner or exclusion controls this subtree.';
   const visible=style.visibility==='visible';
   const parts=visible?decoration(style):[];
   if(visible&&element.hasAttribute('data-ui-paint-owner'))
    parts.push({kind:'fill',source:'owned paint subtree',excluded:true,reason:'A separate appearance renderer owns the subtree.'});
   const text:Text[]=[];
   const mask=style.maskImage!=='none';
   const maskedSymbol=visible&&html&&mask&&(visibleInk(style.backgroundColor)||style.backgroundImage!=='none');
   let native=false;
   if(visible){
    if(maskedSymbol){
     // The fill is the symbol’s source paint. It is not a second box.
     for(let i=parts.length-1;i>=0;i--)if(parts[i].kind==='fill')parts.splice(i,1);
     parts.push({kind:'symbol',source:'CSS mask'});
    }
    if(element instanceof SVGElement){
     if(element.localName==='svg')parts.push({kind:'symbol',source:'SVG',reason:'SVG fill and stroke coverage use the native renderer.'});
     native=true;
    }
    if(element.matches('img,video,canvas,iframe,object,embed')){
     parts.push({kind:'fill',source:element.localName,excluded:true,reason:'Image, embedded content or a separate renderer owns these pixels.'});
     native=true;
    }
    if(element.shadowRoot)parts.push({kind:'symbol',source:'shadow root',reason:'Shadow-tree paint requires a separate discovery boundary.'});
    if(element.matches('select,textarea,input:not([type]),input:is([type=text],[type=search],[type=email],[type=url],[type=tel],[type=password],[type=number],[type=date],[type=time],[type=datetime-local],[type=month],[type=week],[type=file],[type=button],[type=submit],[type=reset])'))
     parts.push({kind:'text',source:'native field',reason:'Browser-owned control value or placeholder has no DOM glyph coverage.'});
    if(element.matches('input[type=checkbox],input[type=radio],input[type=range],input[type=color]')&&style.appearance!=='none')
     parts.push({kind:'symbol',source:'native control',reason:'The browser owns this control’s internal geometry.'});
    if(!native)for(const node of element.childNodes)if(node instanceof Text&&node.data.trim())text.push(node);
    const nativeText=element.matches('textarea,select,option')||element instanceof HTMLElement&&element.isContentEditable;
    if(text.length&&!nativeText){
     const fillAlpha=parseSpatialInk(style.webkitTextFillColor)?.[3];
     const reason=!html?'Non-HTML text has no reconstructed glyph mask.':
      style.backgroundClip.split(',').some(clip=>clip.trim()==='text')?'A background image or fill already paints the native glyphs.':
      fillAlpha!==undefined&&fillAlpha<1?'The glyph compositor cannot preserve this text fill alpha.':undefined;
     parts.push({kind:'text',source:'DOM glyphs',reason});
     if(style.textDecorationLine!=='none')parts.push({kind:'contour',source:'text decoration',reason:'Decorations such as underlines have no glyph or box mask.'});
     if(style.textShadow!=='none')parts.push({kind:'glow',source:'text-shadow',reason});
    }else if(text.length&&element instanceof HTMLElement&&element.isContentEditable){
     parts.push({kind:'text',source:'editable glyphs',reason:'Editable text stays native to preserve selection and caret behavior.'});
     if(style.textShadow!=='none')parts.push({kind:'glow',source:'text-shadow',reason:'Editable text stays native to preserve selection and caret behavior.'});
    }
   }
   const background=style.getPropertyValue('--omnium-spatial-background').trim()==='button'?'button':'background';
   const managedGlow=!!standardBoxGlow&&(style.boxShadow===standardBoxGlow||style.boxShadow===`${transparentShadow}, ${standardBoxGlow}`);
   if(parts.length){
    if(exclusion)for(const part of parts){part.excluded=true;part.reason=exclusion;}
    const manualInk=style.getPropertyValue('--omnium-native-spatial-manual').trim()==='yes';
    const solidSymbol=maskedSymbol&&style.backgroundImage==='none'&&parseSpatialInk(style.backgroundColor)?.[3]===1;
    inventory.set(element,{element,parts,text,owner,background,managedGlow,maskedSymbol,manualInk,solidSymbol,
     nativeShadow:style.textShadow!==standardShadow});changed.add(element);
   }
   if(!native&&!element.hasAttribute('data-ui-paint-owner'))for(const child of element.children)visit(child,owner,exclusion);
  }
  visit(branch,inheritedOwner,inheritedExclusion);
 }
 function flush(){
  queued=false;
  if(!enabled)return;
  const changed=new Set<Element>();
  root.setAttribute('data-spatial-measuring','');
  try{
   const standardShadow=getComputedStyle(root).textShadow,standardBoxGlow=boxGlowProfile(standardShadow);
   for(const branch of dirty)scan(branch,changed,standardShadow,standardBoxGlow);
  }
  finally{root.removeAttribute('data-spatial-measuring');dirty.clear();}
  scans++;
  // Reestablish document paint order after replacing cached subtrees.
  const elements=[...inventory.values()].sort((a,b)=>a.element===b.element?0:a.element.compareDocumentPosition(b.element)&Node.DOCUMENT_POSITION_FOLLOWING?-1:1);
  snapshot={elements,changed};
  for(const listener of listeners)listener(snapshot);
 }
 function invalidate(branch:Element=root){
  if(!enabled)return;
  for(const other of dirty){
   if(other.contains(branch))return;
   if(branch.contains(other))dirty.delete(other);
  }
  dirty.add(branch);
  if(!queued){queued=true;queueMicrotask(flush);}
 }
 const dispatchPlacement=(target:Element)=>{for(const listener of placements)listener(target);};
 const placements=new Set<(element:Element)=>void>();
 const observer=new MutationObserver(records=>{
  for(const record of records){
   const target=record.target instanceof Element?record.target:record.target.parentElement;
   if(!target||spatialOutput(target))continue;
   const attribute=record.attributeName;
   if(attribute?.startsWith('data-spatial-')&&attribute!=='data-spatial-exclude')continue;
   if(attribute&&record.oldValue===target.getAttribute(attribute))continue;
   const owner=target.closest('[data-ui-paint-owner]');
   if(owner&&(owner!==target||record.type!=='attributes'))continue;
   if(record.type==='childList'){
    const nodes=[...record.addedNodes,...record.removedNodes];
    if(nodes.every(spatialOutput))continue;
   }
   if(attribute==='style'&&target instanceof HTMLElement){
    const before=withoutOutputStyles(record.oldValue??''),after=withoutOutputStyles(target.style.cssText);
    if(before===after)continue;
    if(withoutPlacement(before)===withoutPlacement(after)){dispatchPlacement(target);continue;}
   }
   if(root===target||document.head.contains(target)){invalidate();continue;}
   // Include the parent for sibling-dependent CSS. A stylesheet change invalidates all paint.
   invalidate(target.parentElement??root);
  }
 });
 const onViewport=()=>invalidate();
 const onInteraction=(event:Event)=>{
  for(const target of [event.target,event instanceof MouseEvent?event.relatedTarget:null])if(target instanceof Element){
   let owner:HTMLElement|undefined;
   for(let p:Element|null=target;p&&!owner;p=p.parentElement)owner=inventory.get(p)?.owner;
   if(target.closest('[data-ui-paint-owner]'))continue;
   invalidate(owner??target.parentElement??target);
  }
 };
 const interactions=['pointerover','pointerout','pointerdown','pointerup','focusin','focusout','input','change','transitionend','animationend'];
 return {
  get snapshot(){return snapshot;},
  get metrics(){return {scans,visited};},
  subscribe(listener:(snapshot:PaintSnapshot)=>void){listeners.add(listener);return()=>listeners.delete(listener);},
  onPlacement(listener:(element:Element)=>void){placements.add(listener);return()=>placements.delete(listener);},
  start(){
   if(enabled)return;
   enabled=true;
   observer.observe(root,{subtree:true,childList:true,characterData:true,attributes:true,attributeOldValue:true});
   for(const event of interactions)document.addEventListener(event,onInteraction,true);
   window.addEventListener('resize',onViewport);
   unsubscribeAppearance=nativeAppearance.subscribe(onViewport);
   invalidate();
  },
  stop(){
   if(!enabled)return;
   enabled=false;observer.disconnect();dirty.clear();inventory.clear();
   for(const event of interactions)document.removeEventListener(event,onInteraction,true);
   window.removeEventListener('resize',onViewport);
   unsubscribeAppearance?.();unsubscribeAppearance=undefined;
   snapshot={elements:[],changed:new Set()};
   for(const listener of listeners)listener(snapshot);
  },
 };
}

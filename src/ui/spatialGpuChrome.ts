import './spatialGpuChrome.css';
import {acquireSpatialRenderer} from './spatialRenderer.ts';
import {createDocumentColorFields,screenSpatialPalette,useDocumentWallpaper} from '../scene/documentWallpaper.ts';
import {createSpatialGeometryBatch,type BoxCoverage,type DisplayInk,type GeometryPaint} from '../text/spatialGeometryBatch.ts';
import {TEXT_GLOW_SPREAD} from '../properties/textGlow.ts';
import type {ResolvedPaint} from '../properties/visual.ts';
import type {TextPalette} from '../properties/textPalette.ts';
import {nativeAppearance} from '../composer/runtime/historyBridge.ts';
import {TARGETS,UI_BORDER_SELECTOR,UI_SURFACE_SELECTOR} from '../composer/runtime/appearance/registry.ts';
import {createWindowPaintSurface,packWindowPaint} from './spatialPresentation.ts';
import {ruleAuto,type AutoColorRule} from '../scene/autoColors.ts';

type LocalBox=GeometryPaint&{element:HTMLElement;channel:'background'|'border'|'button';ancestors?:HTMLElement[];glowOnly?:boolean};
type ColorSource={rule?:AutoColorRule;palette?:TextPalette};
type Entry={
 root:HTMLElement;elements:HTMLElement[];
 presentation:ReturnType<typeof createWindowPaintSurface>;rect?:DOMRect;local:LocalBox[];dirty:boolean;position:boolean;
 active:LocalBox[];localOrigin?:{left:number;top:number};
};
const windowSelector=TARGETS.find(target=>target.id==='ui.windows.background')!.binding!.selector!;
const candidateSelector=`:is(${UI_BORDER_SELECTOR},${UI_SURFACE_SELECTOR})`;
const inlineTranslation=/^transform:\s*translate\(\s*-?(?:\d*\.)?\d+px,\s*-?(?:\d*\.)?\d+px\)$/;
const positionalStyle=(value:string)=>value.split(';').map(part=>part.trim()).filter(part=>part&&!/^(left|right|top|bottom|z-index):/.test(part))
 .map(part=>inlineTranslation.test(part)?'transform:translate':part).join(';');
const translationMatrix=/^matrix\(1, 0, 0, 1, -?(?:\d*\.)?\d+, -?(?:\d*\.)?\d+\)$/;
const backdropHasEffect=(value:string)=>value!=='none'&&value!=='blur(0px)';
const excluded='[data-spatial-exclude],[data-ui-paint-owner],.panel-edge,.floating-window.is-collapsed > .floating-window-content,.function-frame.collapsed > .ui-frame-root';
const boxAttr=(channel:LocalBox['channel'])=>channel==='border'?'data-spatial-gpu-border':'data-spatial-gpu-background';
const px=(v:string)=>/^\d+(?:\.\d+)?px$/.test(v)?parseFloat(v):NaN;
const quantize=(n:number)=>Math.round(n*64)/64;
function parseInk(value:string):DisplayInk|undefined{
 if(/^#[\da-f]{6}$/i.test(value))return [...(value.slice(1).match(/../g)!.map(v=>parseInt(v,16)/255) as [number,number,number]),1];
 if(value==='transparent')return [0,0,0,0];
 const match=value.match(/^rgba?\(\s*([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\s*\)$/);
 return match?[Number(match[1])/255,Number(match[2])/255,Number(match[3])/255,Number(match[4]??1)]:undefined;
}
function shape(rect:DOMRect,style:CSSStyleDeclaration):(BoxCoverage&{uniform:boolean})|undefined{
 const radii=[style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomRightRadius,style.borderBottomLeftRadius].map(px);
 const borders=[style.borderTopWidth,style.borderRightWidth,style.borderBottomWidth,style.borderLeftWidth].map(px);
 if(radii.some(n=>!Number.isFinite(n))||!(rect.width>0&&rect.height>0))return;
 const uniform=borders.every(border=>border===borders[0]);
 return {width:quantize(rect.width),height:quantize(rect.height),radii,border:uniform?borders[0]:0,uniform};
}
function createLayer(readSource:()=>ColorSource,readPaint:()=>ResolvedPaint){
 const {renderer,release}=acquireSpatialRenderer(fail);
 const canvas=renderer.domElement;

 const fieldHost=document.createElement('span'),batch=createSpatialGeometryBatch(renderer);
 const entries=new Map<Element,Entry>();
 let field:ReturnType<ReturnType<typeof createDocumentColorFields>['update']>;
 let frame=0,fieldDirty=true,fieldKey='',closed=false,failed=false;
 let width=0,height=0,measurements=0,geometryDirty=true;
 let geometryShapes:BoxCoverage[]=[];
 let layout:ReturnType<typeof packWindowPaint>,layoutKey='';
 let presentationMs=0;
 const metrics={get draws(){return batch.metrics.draws;},get bakes(){return batch.metrics.bakes;},get measurements(){return measurements;},get presentationMs(){return presentationMs;}};
 const colors=createDocumentColorFields(renderer,fieldHost,()=>{fieldDirty=true;schedule();});
 function schedule(){if(!frame&&!closed&&!failed)frame=requestAnimationFrame(render);}
 function presentPaint(entry:Entry,active:LocalBox[]){
  if(entry.active.length!==active.length||entry.active.some((box,index)=>
   box.element!==active[index].element||box.channel!==active[index].channel||box.glow!==active[index].glow||box.glowOnly!==active[index].glowOnly)){
   for(const box of entry.active){
    if(!box.glowOnly)box.element.removeAttribute(boxAttr(box.channel));
    if(box.glow) box.element.removeAttribute('data-spatial-glow-replaced');
   }
   for(const box of active){
    if(!box.glowOnly)box.element.setAttribute(boxAttr(box.channel),'');
    if(box.glow)box.element.setAttribute('data-spatial-glow-replaced','');
   }
   entry.active=active;
  }
  entry.presentation.canvas.hidden=!active.length;
  entry.root.toggleAttribute('data-spatial-gpu-paint',!!active.length);
 }
 function fail(){failed=true;for(const entry of entries.values())presentPaint(entry,[]);}

 function update(entry:Entry){entry.dirty=true;entry.position=true;schedule();}
 const owners=new WeakMap<Element,Entry>();
 const sizes=new ResizeObserver(records=>{for(const {target} of records){const entry=owners.get(target);if(entry)update(entry);}});
 function onViewport(){for(const entry of entries.values())update(entry);schedule();}
 const unsubscribe=nativeAppearance.subscribe(onViewport);
 window.addEventListener('resize',onViewport);
 function transform(style:CSSStyleDeclaration,allowTranslation=false){
  return style.translate!=='none'||style.rotate!=='none'||style.scale!=='none'||style.perspective!=='none'||
   style.transform!=='none'&&!(allowTranslation&&translationMatrix.test(style.transform));
 }
 function measure(entry:Entry){
  measurements++;geometryDirty=true;entry.dirty=false;entry.local=[];entry.localOrigin=undefined;
  const r=entry.rect!;
  if(!entry.root.isConnected||entry.root.closest(excluded)||entry.root.scrollTop||entry.root.scrollLeft)return;
  for(let parent:HTMLElement|null=entry.root;parent;parent=parent.parentElement){
   const style=getComputedStyle(parent),root=parent===entry.root;
   if(root&&style.position!=='fixed'||transform(style,root)||style.filter!=='none'||style.contain!=='none')return;
   if(!root&&style.backdropFilter!=='none'||root&&backdropHasEffect(style.backdropFilter))return;
   if(root&&(style.transform!=='none'||style.backdropFilter!=='none')){
    // A translated or filtered root contains its fixed canvas in its padding box.
    // Clipping there would cut off the field layer's border and outer halo.
    if(style.overflowX!=='visible'||style.overflowY!=='visible')return;
    entry.localOrigin={left:parseFloat(style.borderLeftWidth),top:parseFloat(style.borderTopWidth)};
   }
  }
  const styles=new Map<Element,CSSStyleDeclaration>();
  const styleOf=(element:Element)=>{
   let style=styles.get(element);if(!style){style=getComputedStyle(element);styles.set(element,style);}return style;
  };
  const fills=new Set<HTMLElement>();
  for(const element of entry.elements){
   if(element.closest(excluded))continue;
   const style=styleOf(element),box=element.getBoundingClientRect();
   const nativeInk=element.getAttribute('data-spatial-native-ink');
   if(nativeInk==='icon')continue;
   const boxClip=style.backgroundClip;
   if(style.visibility!=='visible'||style.appearance!=='none'&&element.matches(':is(input,textarea,select)')||
    transform(style,element===entry.root)||style.clipPath!=='none'||style.maskImage!=='none'||style.backgroundImage!=='none'||
    boxClip!=='border-box'&&boxClip!=='padding-box'||style.mixBlendMode!=='normal'||style.filter!=='none'||backdropHasEffect(style.backdropFilter))continue;
   const ancestors:HTMLElement[]=[];
   if(element!==entry.root){
    let supported=true;
    for(let parent:HTMLElement|null=element;parent&&parent!==entry.root;parent=parent.parentElement){
     const layer=styleOf(parent);
     if(parent!==element&&fills.has(parent)&&parseInk(layer.backgroundColor)?.[3])ancestors.push(parent);
     if(layer.opacity!=='1'||layer.zIndex!=='auto'||layer.isolation!=='auto'||layer.position==='fixed'||transform(layer)||
      layer.filter!=='none'||backdropHasEffect(layer.backdropFilter)||layer.clipPath!=='none'||layer.maskImage!=='none'||layer.mixBlendMode!=='normal'||
      (parent!==element&&(layer.overflowX!=='visible'||layer.overflowY!=='visible'||layer.backgroundImage!=='none'||
       (!fills.has(parent)&&parseInk(layer.backgroundColor)?.[3]!==0)))){
      supported=false;break;
     }
    }
    if(!supported||box.left<r.left||box.top<r.top||box.right>r.right||box.bottom>r.bottom)continue;
   }
   const coverage=shape(box,style);
   if(!coverage)continue;
   const x=box.left-r.left,y=box.top-r.top;
   const background=style.getPropertyValue('--omnium-spatial-background').trim();
   const ink=parseInk(style.backgroundColor);
   if((background==='background'||background==='button')&&ink&&(boxClip==='border-box'||coverage.uniform)&&element.style.getPropertyPriority('background-color')!=='important'){
    const inset=boxClip==='padding-box'?coverage.border:0;
    const fillShape=inset?{...coverage,width:coverage.width-inset*2,height:coverage.height-inset*2,
     radii:coverage.radii.map(radius=>Math.max(0,radius-inset))}:coverage;
    if(fillShape.width>0&&fillShape.height>0)entry.local.push({element,ancestors,shape:fillShape,x:x+inset,y:y+inset,channel:background,alpha:ink[3],
     brightness:Number(style.getPropertyValue('--omnium-spatial-background-brightness')||1)});
    fills.add(element);
   }
   const border=style.getPropertyValue('--omnium-spatial-border').trim();
   const outline=parseInk(style.borderTopColor);
   const uniform=['Top','Right','Bottom','Left'].every(side=>style.getPropertyValue(`border-${side.toLowerCase()}-style`)==='solid'&&
    style.getPropertyValue(`border-${side.toLowerCase()}-color`)===style.borderTopColor);
   if(border==='border'&&coverage.border>0&&uniform&&outline&&style.borderImageSource==='none'&&
    !['border','border-color','border-top-color','border-left-color','border-bottom-color','border-right-color'].some(key=>element.style.getPropertyPriority(key)==='important'))
    entry.local.push({element,ancestors,shape:coverage,x,y,channel:'border',alpha:outline[3],ring:true,
     brightness:Number(style.getPropertyValue('--omnium-spatial-border-brightness')||1)});
  }
 }
 function render(){
  frame=0;
  try{
   if(!entries.size)return;
   const paint=readPaint(),{rule,palette:stored}=readSource(),palette=screenSpatialPalette(stored);
   const nextKey=JSON.stringify(palette)??'';
   if(nextKey!==fieldKey){
    fieldKey=nextKey;fieldDirty=true;useDocumentWallpaper(fieldHost,palette);
   }
   if(fieldDirty){fieldDirty=false;field=colors.update(0);}
   const w=innerWidth,h=innerHeight;
   const spread=(paint.glow??0)>0?paint.glowSpread??TEXT_GLOW_SPREAD.initial:0;
   const pad=spread>0?Math.ceil(spread*2.4)+2:2;
   const canPaint=!!field&&!!rule?.enabled;
   const all=[...entries.values()];
   for(const entry of all){
    if(entry.position||!entry.rect){
     const r=entry.root.getBoundingClientRect();
     if(!entry.rect||r.width!==entry.rect.width||r.height!==entry.rect.height)entry.dirty=true;
     entry.rect=r;entry.position=false;
    }
    if(entry.dirty)presentPaint(entry,[]);
   }
   for(const entry of all)if(entry.dirty)measure(entry);
   if(geometryDirty){geometryShapes=all.flatMap(e=>e.local.map(p=>p.shape));geometryDirty=false;}
   const paints:GeometryPaint[]=[];
   const selections=new Map<Entry,LocalBox[]>();
   if(canPaint)for(const entry of all){
    const boxes:LocalBox[]=[],painted=new Set<Element>();
    for(const box of entry.local){
     const auto=ruleAuto(rule,box.channel);
     const glow=box.channel==='border'&&ruleAuto(rule,'textGlow')&&(paint.glow??0)>0;
     if(!(auto&&box.alpha)&&!glow)continue;
     if(box.ancestors?.some(ancestor=>!painted.has(ancestor)))continue;
     boxes.push(glow?{...box,alpha:auto?box.alpha:0,glow,glowOnly:!auto}:box);
     if(box.channel!=='border')painted.add(box.element);
    }
    if(boxes.length)selections.set(entry,boxes);
   }
   const active=[...selections.keys()];
   const sizes=active.map(({rect:r})=>({width:Math.ceil(r!.width)+2*pad,height:Math.ceil(r!.height)+2*pad}));
   const signature=sizes.map(s=>`${s.width}:${s.height}`).join(',');
   if(signature!==layoutKey||!layout){
    layoutKey=signature;
    layout=packWindowPaint(sizes,Math.min(4096,renderer.capabilities.maxTextureSize));
   }
   if(!layout||layout.width*layout.height>4_194_304){
    for(const entry of all)presentPaint(entry,[]);
    return;
   }
   if(width!==layout.width||height!==layout.height){
    width=layout.width;height=layout.height;
   }
   for(const [index,entry] of active.entries()){
    const r=entry.rect!,tile=layout.tiles[index];
    const offset=[tile.x+pad-r.left,tile.y+pad-r.top] as const;
    const tileClip=[r.left-pad,r.top-pad,r.left-pad+tile.width,r.top-pad+tile.height] as const;
    for(const local of selections.get(entry)!){
     paints.push({...local,x:r.left+local.x,y:r.top+local.y,clip:tileClip,offset});
    }
   }
   batch.setField(field?.base[2],field?.base[2],field?.width??w,field?.height??h);
   const accepted=batch.setGeometry(paints,spread,paint.glow??0,geometryShapes);
   if(accepted&&active.length){
    if(canvas.width!==width||canvas.height!==height)renderer.setSize(width,height,false);
    batch.render(width,height);
    const start=performance.now();
    for(const [index,entry] of active.entries()){
     const r=entry.rect!;
     const origin=entry.localOrigin;
     entry.presentation.present(canvas,layout.tiles[index],(origin?-origin.left:r.left)-pad,(origin?-origin.top:r.top)-pad);
    }
    presentationMs+=performance.now()-start;
   }
   for(const entry of all)presentPaint(entry,accepted?selections.get(entry)??[]:[]);
  }catch{fail();}
 }
 function remove(entry:Entry){
  presentPaint(entry,[]);entries.delete(entry.root);geometryDirty=true;
  for(const element of entry.elements){owners.delete(element);sizes.unobserve(element);}
  entry.presentation.canvas.remove();
 }
 let selectors=candidateSelector;
 function refreshEntry(entry:Entry){
  const {root}=entry;
  const elements=[root,...root.querySelectorAll<HTMLElement>(selectors)].filter(element=>{
   if(!(element instanceof HTMLElement))return false;
   for(let ancestor:HTMLElement|null=element;ancestor&&ancestor!==root;ancestor=ancestor.parentElement)if(entries.has(ancestor))return false;
   return true;
  });
  for(const old of entry.elements)if(!elements.includes(old)&&owners.get(old)===entry){
   owners.delete(old);sizes.unobserve(old);
  }
  entry.elements=elements;
  for(const element of elements){owners.set(element,entry);sizes.observe(element);}
  update(entry);
 }
 function discover(){
  const roots=new Set<HTMLElement>();
  const scoped=[...document.querySelectorAll<HTMLStyleElement>('style[data-appearance-registry]')].flatMap(style=>
   [...(style.sheet?.cssRules??[])].flatMap(rule=>rule instanceof CSSStyleRule&&
    (rule.style.getPropertyValue('--omnium-spatial-border')||rule.style.getPropertyValue('--omnium-spatial-background'))?[rule.selectorText]:[]));
  selectors=[candidateSelector,...scoped].join(',');
  for(const root of document.querySelectorAll<HTMLElement>(selectors)){
   if(!(root instanceof HTMLElement)||root.closest(excluded))continue;
   for(let owner:HTMLElement|null=root;owner&&owner!==document.body;owner=owner.parentElement){
    if(getComputedStyle(owner).position==='fixed'){
     if(owner===root||root.matches(windowSelector))roots.add(owner);
     break;
    }
   }
  }
  for(const entry of entries.values())if(!roots.has(entry.root))remove(entry);
  for(const root of roots)if(!entries.has(root)){
   entries.set(root,{root,elements:[],presentation:createWindowPaintSurface(root),local:[],active:[],dirty:true,position:true});
  }
  for(const entry of entries.values())refreshEntry(entry);
 }
 function ownerOf(target:Element){
  for(let element:Element|null=target;element;element=element.parentElement){
   const entry=owners.get(element);
   if(entry)return entry;
  }
 }
 const observer=new MutationObserver(records=>{
  let rediscover=false;
  const changedEntries=new Set<Entry>();
  for(const record of records){
   const target=record.target;
   if(!(target instanceof HTMLElement)||target.matches('.spatial-gpu-window-paint,.spatial-ui-glyph-paint'))continue;
   const owner=ownerOf(target);
   if(target.matches('style[data-appearance-registry]')){rediscover=true;continue;}
   if(record.type==='childList'){
    const changed=[...record.addedNodes,...record.removedNodes].filter((node):node is Element=>
     node instanceof Element&&!node.matches('.spatial-gpu-window-paint,.spatial-ui-glyph-paint'));
    if(!changed.length&&[...record.addedNodes,...record.removedNodes].every(node=>
     node instanceof Element&&node.matches('.spatial-gpu-window-paint,.spatial-ui-glyph-paint')))continue;
    if(changed.some(node=>node instanceof HTMLElement&&entries.has(node)||
     [...entries.keys()].some(root=>node.contains(root)&&!root.isConnected)||
     node.matches(selectors)&&getComputedStyle(node).position==='fixed'||node.matches(windowSelector)||node.matches('style[data-appearance-registry]')||node.querySelector(windowSelector)))rediscover=true;
    else if(!owner&&changed.some(node=>node.querySelector(selectors)))rediscover=true;
    else if(owner&&changed.some(node=>node.matches(selectors)||node.querySelector(selectors)))changedEntries.add(owner);
    else if(owner)update(owner);
   }else if(record.attributeName==='style'){
    // Screen offsets only move the native icon image, never the GPU box geometry.
    if(target.hasAttribute('data-spatial-native-ink')){
     const withoutInkOffset=(style:string)=>style.replace(/--omnium-native-spatial-[xy]:[^;]*;?/g,'').trim();
     if(withoutInkOffset(record.oldValue??'')===withoutInkOffset(target.style.cssText))continue;
    }
    if(owner&&target===owner.root&&positionalStyle(record.oldValue??'')===positionalStyle(target.style.cssText)){
     owner.position=true;schedule();
    }else if(owner)update(owner);
    else if(target===document.documentElement||target===document.body)onViewport();
    else if(target.matches(windowSelector))rediscover=true;
   }else if(target===owner?.root||target.matches(windowSelector)||target.querySelector(windowSelector)||target===document.documentElement)rediscover=true;
   else if(owner)changedEntries.add(owner);
  }
  if(rediscover)discover();
  else for(const entry of changedEntries)refreshEntry(entry);
 });
 const interaction=(event:Event)=>{
  for(const target of [event.target,event instanceof MouseEvent?event.relatedTarget:null]){
   if(target instanceof Element){const entry=ownerOf(target);if(entry)update(entry);}
  }
 };
 return {
  metrics,
  start(){
   discover();
   observer.observe(document.documentElement,{subtree:true,childList:true,attributes:true,attributeOldValue:true,attributeFilter:[
    'style','class','hidden','disabled','type','aria-expanded','data-omnium-theme',
    'data-spatial-exclude','data-ui-paint-owner','data-ui-function','data-ui-resident-root','data-ui-proxy-for',
   ]});
   for(const event of ['pointerover','pointerout','pointerdown','pointerup','focusin','focusout','scroll','input','change'])document.addEventListener(event,interaction,true);
  },
  update:onViewport,
  stop(){
   closed=true;cancelAnimationFrame(frame);observer.disconnect();sizes.disconnect();unsubscribe();
   for(const event of ['pointerover','pointerout','pointerdown','pointerup','focusin','focusout','scroll','input','change'])document.removeEventListener(event,interaction,true);
   for(const entry of entries.values())remove(entry);
   window.removeEventListener('resize',onViewport);
   colors.dispose();useDocumentWallpaper(fieldHost);batch.dispose();release();
  },
 };
}

export function spatialGpuChrome(paint:()=>ResolvedPaint,source:()=>ColorSource){
 try{const layer=createLayer(source,paint);layer.start();return layer;}catch{return;}
}

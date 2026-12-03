import type {EditorView} from '@codemirror/view';
import {textSlices} from './textSlices.ts';
import {observeDocumentViewport} from './documentViewport.ts';
import {textContourScale} from '../properties/embolden.ts';
import {documentContourFilters} from '../ui/palettePaint.ts';

export type PixelLayout={
 point:{left:number;top:number};
 cuts:number[];
 wrapped:boolean;
 runs:{element:HTMLElement;x:number;y:number;width:number;height:number;wrapped:boolean;contourScale?:number}[];
};

export function createDocumentPixelPainter(){
 let painted=new Set<HTMLElement>(),activeView:EditorView|undefined,stopPosition: (()=>void)|undefined;
 let paintedOrigin:PixelLayout['point']|undefined;
 const origin=(view:EditorView)=>{
  const {left,top}=view.contentDOM.getBoundingClientRect();
  return {left,top};
 };
 const updateOrigin=(view:EditorView,{left,top}:ReturnType<typeof origin>)=>{
  if(paintedOrigin?.left===left&&paintedOrigin.top===top)return;
  paintedOrigin={left,top};
  view.contentDOM.style.setProperty('--document-image-x',`${-left}px`);
  view.contentDOM.style.setProperty('--document-image-y',`${-top}px`);
 };
 const unpaint=(element:HTMLElement)=>{
  element.removeAttribute('data-image-pixel-position');
  element.style.removeProperty('--image-pixel-x');
  element.style.removeProperty('--image-pixel-y');
  element.style.removeProperty('--document-image-filter');
 };
 return {
  watch(view:EditorView,deferScroll=()=>false,onMotion?:()=>void,gpuOnly=false){
   if(activeView===view)return;
   stopPosition?.();
   activeView=view;
   // The live path only updates the common screen origin.
   const refresh=()=>{
    if(!gpuOnly)view.requestMeasure({key:origin,read:origin,write:(point,view)=>{if(activeView===view)updateOrigin(view,point);}});
    onMotion?.();
   };
   stopPosition=observeDocumentViewport(view,refresh,()=>{if(!deferScroll())refresh();});
  },
  read(view:EditorView,splitWrapped=true,includeWrapped=false):PixelLayout{
   const point=origin(view),cuts:PixelLayout['cuts']=[],runs:PixelLayout['runs']=[];
   let wrapped=false;
   const weighted=!includeWrapped&&!!documentContourFilters(view.dom);
   for(const element of view.contentDOM.querySelectorAll<HTMLElement>('.cm-image-palette')){
    const rects=element.getClientRects();
    if(rects.length>1){
     wrapped=true;
     if(!includeWrapped){
      if(splitWrapped)for(const part of textSlices(element))cuts.push(view.posAtDOM(part.node,part.from),view.posAtDOM(part.node,part.to));
      continue;
     }
    }
    // The GPU can measure visual rows without splitting CodeMirror’s text spans.
    const rect=rects.length>1?element.getBoundingClientRect():rects[0];
    let contourScale:number|undefined;
    if(weighted){
     const node=element.firstChild;
     const parts=element.childNodes.length===1&&node?.nodeType===3?
      [{node,from:0,to:node.textContent?.length??0}]:[...textSlices(element)];
     for(const part of parts){
      const style=getComputedStyle(part.node.parentElement!);
      const scale=textContourScale(parseFloat(style.fontWeight)||400,parseFloat(style.webkitTextStrokeWidth)||0,parseFloat(style.fontSize));
      if(contourScale===undefined)contourScale=scale;
      else if(scale!==contourScale){
       // A filter belongs to a run: split mixed normal/bold spans at their text boundaries.
       for(const slice of parts)cuts.push(view.posAtDOM(slice.node,slice.from),view.posAtDOM(slice.node,slice.to));
       break;
      }
     }
    }
    if(rect)runs.push({element,x:point.left-rect.left,y:point.top-rect.top,width:rect.width,height:rect.height,wrapped:rects.length>1,contourScale});
   }
   return {point,cuts,runs,wrapped};
  },
  render(view:EditorView,{point,runs}:PixelLayout){
   updateOrigin(view,point);
   const next=new Set<HTMLElement>();
   const filters=documentContourFilters(view.dom);
   for(const {element,x,y,contourScale} of runs){
    const left=`${x}px`,top=`${y}px`;
    if(element.style.getPropertyValue('--image-pixel-x')!==left)element.style.setProperty('--image-pixel-x',left);
    if(element.style.getPropertyValue('--image-pixel-y')!==top)element.style.setProperty('--image-pixel-y',top);
    if(!element.hasAttribute('data-image-pixel-position'))element.setAttribute('data-image-pixel-position','');
    if(filters&&contourScale!==undefined)element.style.setProperty('--document-image-filter',filters(contourScale));
    else element.style.removeProperty('--document-image-filter');
    next.add(element);
   }
   for(const element of painted)if(!next.has(element))unpaint(element);
   painted=next;
  },
  clear(){
   stopPosition?.();stopPosition=undefined;
   activeView?.contentDOM.style.removeProperty('--document-image-x');
   activeView?.contentDOM.style.removeProperty('--document-image-y');
   activeView=undefined;
   paintedOrigin=undefined;
   for(const element of painted)unpaint(element);
   painted.clear();
  },
 };
}

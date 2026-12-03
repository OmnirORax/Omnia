import type {EditorView} from '@codemirror/view';
import {textSlices} from './textSlices.ts';
import {observeDocumentViewport} from './documentViewport.ts';

export type PixelLayout={
 point:{left:number;top:number};
 cuts:number[];
 wrapped:boolean;
 runs:{element:HTMLElement;x:number;y:number;width:number;height:number;wrapped:boolean}[];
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
    if(rect)runs.push({element,x:point.left-rect.left,y:point.top-rect.top,width:rect.width,height:rect.height,wrapped:rects.length>1});
   }
   return {point,cuts,runs,wrapped};
  },
  render(view:EditorView,{point,runs}:PixelLayout){
   updateOrigin(view,point);
   const next=new Set<HTMLElement>();
   for(const {element,x,y} of runs){
    const left=`${x}px`,top=`${y}px`;
    if(element.style.getPropertyValue('--image-pixel-x')!==left)element.style.setProperty('--image-pixel-x',left);
    if(element.style.getPropertyValue('--image-pixel-y')!==top)element.style.setProperty('--image-pixel-y',top);
    if(!element.hasAttribute('data-image-pixel-position'))element.setAttribute('data-image-pixel-position','');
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

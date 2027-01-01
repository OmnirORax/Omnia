import type {EditorView} from '@codemirror/view';
import {observeDocumentViewport} from './documentViewport.ts';
export type DocumentPaintShape={elements:HTMLElement[];x:number;y:number;width:number;height:number};
export type DocumentVectorPath={owner:HTMLElement;d:string;a:number;b:number;c:number;dY:number;e:number;f:number;x:number;y:number;width:number;height:number};
export type PixelLayout={
 point:{left:number;top:number};
 wrapped:boolean;
 runs:{element:HTMLElement;x:number;y:number;width:number;height:number;wrapped:boolean;}[];
 shapes:DocumentPaintShape[];
 vectors:DocumentVectorPath[];
};

/** CSS table borders are geometry, not text glyphs, so collect their visible
 * rectangles as first-class AC coverage alongside enrolled text runs. */
export function readDocumentTableBorders(root:ParentNode,left:number,top:number):DocumentPaintShape[]{
 const shapes=new Map<string,DocumentPaintShape>();
 const add=(cell:HTMLElement,x:number,y:number,width:number,height:number)=>{
  if(width<=0||height<=0)return;
  const shape={elements:[cell],x:x-left,y:y-top,width,height};
  const key=[shape.x,shape.y,shape.width,shape.height].map(value=>Math.round(value*64)/64).join(':');
  const previous=shapes.get(key);
  if(previous){if(!previous.elements.includes(cell))previous.elements.push(cell);}
  else shapes.set(key,shape);
 };
 for(const cell of root.querySelectorAll<HTMLElement>('.document-table-preview .node-md-table th, .document-table-preview .node-md-table td')){
  const rect=cell.getBoundingClientRect(),style=getComputedStyle(cell);
  const topWidth=parseFloat(style.borderTopWidth)||0,bottomWidth=parseFloat(style.borderBottomWidth)||0;
  const leftWidth=parseFloat(style.borderLeftWidth)||0,rightWidth=parseFloat(style.borderRightWidth)||0;
  if(style.borderTopStyle!=='none')add(cell,rect.left,rect.top,rect.width,topWidth);
  if(style.borderBottomStyle!=='none')add(cell,rect.left,rect.bottom-bottomWidth,rect.width,bottomWidth);
  if(style.borderLeftStyle!=='none')add(cell,rect.left,rect.top,leftWidth,rect.height);
  if(style.borderRightStyle!=='none')add(cell,rect.right-rightWidth,rect.top,rightWidth,rect.height);
 }
 return [...shapes.values()];
}

/** Collect KaTeX's SVG-rendered tall matrix fences as vector paths. */
export function readDocumentMathVectors(root:ParentNode,left:number,top:number):DocumentVectorPath[]{
 const vectors:DocumentVectorPath[]=[];
 // KaTeX uses SVG paths for tall fences AND radicals. Capture every path
 // within the visible HTML math tree, not just matrix parentheses.
 for(const path of root.querySelectorAll<SVGPathElement>('.document-math .katex-html svg path')){
  const d=path.getAttribute('d'),matrix=path.getScreenCTM(),svg=path.closest('svg');
  const owner=path.closest<HTMLElement>('.mopen, .mclose, .hide-tail')??svg?.parentElement as HTMLElement|undefined;
  if(!d||!matrix||!svg||!owner)continue;
  const rect=owner.getBoundingClientRect();
  vectors.push({owner,d,a:matrix.a,b:matrix.b,c:matrix.c,dY:matrix.d,e:matrix.e-left,f:matrix.f-top,
   x:rect.left-left,y:rect.top-top,width:rect.width,height:rect.height});
 }
 return vectors;
}

export function createDocumentPixelPainter(){
 let activeView:EditorView|undefined,stopPosition:(()=>void)|undefined;
 return {
  watch(view:EditorView,onMotion:()=>void){
   if(activeView===view)return;stopPosition?.();activeView=view;
   stopPosition=observeDocumentViewport(view,onMotion,onMotion);
  },
  read(view:EditorView):PixelLayout{
   const {left,top}=view.contentDOM.getBoundingClientRect(),runs:PixelLayout['runs']=[];
   let wrapped=false;
   for(const element of view.contentDOM.querySelectorAll<HTMLElement>('.cm-image-palette')){
    // Controls can stretch beyond their text or clip it. Measure the actual
    // text slices and leave clipped/ellipsized values to the native control.
    const clip=element.classList.contains('document-value-ink')?element.parentElement:
     element.classList.contains('omnium-dropdown-value')?element:null;
    if(clip&&(clip.scrollWidth>clip.clientWidth||clip.scrollHeight>clip.clientHeight))continue;
    const rects=element.getClientRects(),multiple=rects.length>1||!!clip;
    wrapped ||= multiple;
    const rect=multiple?element.getBoundingClientRect():rects[0];
    if(rect)runs.push({element,x:left-rect.left,y:top-rect.top,width:rect.width,height:rect.height,wrapped:multiple});
   }
   return {point:{left,top},runs,wrapped,shapes:readDocumentTableBorders(view.contentDOM,left,top),vectors:readDocumentMathVectors(view.contentDOM,left,top)};
  },
  clear(){stopPosition?.();stopPosition=undefined;activeView=undefined;},
 };
}

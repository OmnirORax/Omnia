import type {EditorView} from '@codemirror/view';
import {observeDocumentViewport} from './documentViewport.ts';
export type PixelLayout={
 point:{left:number;top:number};
 wrapped:boolean;
 runs:{element:HTMLElement;x:number;y:number;width:number;height:number;wrapped:boolean;}[];
};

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
    // Code has its own opaque surface and foreground. Keep it out of the wallpaper glow mask.
    if(element.closest('.document-code-line'))continue;
    const rects=element.getClientRects(),multiple=rects.length>1;
    wrapped ||= multiple;
    const rect=multiple?element.getBoundingClientRect():rects[0];
    if(rect)runs.push({element,x:left-rect.left,y:top-rect.top,width:rect.width,height:rect.height,wrapped:multiple});
   }
   return {point:{left,top},runs,wrapped};
  },
  clear(){stopPosition?.();stopPosition=undefined;activeView=undefined;},
 };
}

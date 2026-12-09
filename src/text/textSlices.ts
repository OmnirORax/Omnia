import {localTextRect} from '../ui/spatialLocalGeometry.ts';

/** Measured text slices never cross a visual row; shared by raster and field painters. */
export function* textSlices(element:HTMLElement,direct=false,measure?:(range:Range)=>DOMRect|undefined){
 const range=document.createRange(),walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
 let node:Node|null;
 while((node=walker.nextNode())){
  if(direct&&node.parentNode!==element)continue;
  const text=node.textContent??'';
  let from=0;
  while(from<text.length){
   range.setStart(node,from);range.setEnd(node,text.length);
   let to=text.length;
   if(range.getClientRects().length>1){
    let low=from+1,high=text.length;
    while(low<high){
     const mid=Math.ceil((low+high)/2);
     range.setEnd(node,mid);
     if(range.getClientRects().length<=1)low=mid;
     else high=mid-1;
    }
    to=low;range.setEnd(node,to);
   }
   const rect=measure?measure(range):range.getBoundingClientRect();
   if(!rect)return false;
   let start=from,end=to;
   // A line-breaking or collapsed boundary space can belong to the DOM range
   // while contributing no displayed width. Canvas would otherwise draw it,
   // causing the exact-width shaping check to reject the whole element.
   // Preserve actual whitespace, including pre-wrap and break-spaces runs.
   while(start<end&&/[ \t\r\n\f]/.test(text[start])){
    range.setStart(node,start);range.setEnd(node,start+1);
    const space=measure?measure(range):range.getBoundingClientRect();
    if(!space)return false;
    if(space.width!==0)break;
    start++;
   }
   while(end>start&&/[ \t\r\n\f]/.test(text[end-1])){
    range.setStart(node,end-1);range.setEnd(node,end);
    const space=measure?measure(range):range.getBoundingClientRect();
    if(!space)return false;
    if(space.width!==0)break;
    end--;
   }
   yield {node,from,to,text:text.slice(start,end),rect};
   from=to;
  }
 }
 return true;
}

/** A transformed owner uses the same slicing and whitespace rules in local
 * coordinates. Failure is atomic: leave native text visible, not half a run. */
export function localTextSlices(element:HTMLElement,frame:DOMMatrixReadOnly,direct=false){
 if(!frame.is2D||getComputedStyle(element).writingMode!=='horizontal-tb')return;
 const inverse=frame.inverse();
 if(!Number.isFinite(inverse.a))return;
 const caret=document.createRange();
 const measure=(range:Range)=>{
  const rect=range.getBoundingClientRect();
  caret.setStart(range.startContainer,range.startOffset);caret.collapse(true);
  return localTextRect(rect,caret.getBoundingClientRect(),frame,inverse);
 };
 const slices=textSlices(element,direct,measure),result=[];
 for(let next=slices.next();;next=slices.next()){
  if(next.done)return next.value?result:undefined;
  result.push(next.value);
 }
}

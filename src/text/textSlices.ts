/** Measured text slices never cross a visual row; shared by raster and field painters. */
export function* textSlices(element:HTMLElement,direct=false){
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
   const rect=range.getBoundingClientRect();
   let start=from,end=to;
   // A line-breaking or collapsed boundary space can belong to the DOM range
   // while contributing no displayed width. Canvas would otherwise draw it,
   // causing the exact-width shaping check to reject the whole element.
   // Preserve actual whitespace, including pre-wrap and break-spaces runs.
   while(start<end&&/[ \t\r\n\f]/.test(text[start])){
    range.setStart(node,start);range.setEnd(node,start+1);
    if(range.getBoundingClientRect().width!==0)break;
    start++;
   }
   while(end>start&&/[ \t\r\n\f]/.test(text[end-1])){
    range.setStart(node,end-1);range.setEnd(node,end);
    if(range.getBoundingClientRect().width!==0)break;
    end--;
   }
   yield {node,from,to,text:text.slice(start,end),rect};
   from=to;
  }
 }
}

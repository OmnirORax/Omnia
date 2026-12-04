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
   yield {node,from,to,text:text.slice(from,to),rect:range.getBoundingClientRect()};
   from=to;
  }
 }
}

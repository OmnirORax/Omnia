import {BlockWrapper,type EditorView} from '@codemirror/view';

const BATCH_LINES=6;
const MAX_BATCH_SPANS=18;
const wrapper=BlockWrapper.create({tagName:'div',attributes:{class:'cm-image-pixel-batch'}});
export const noPixelGlowBatches=BlockWrapper.set([]);

export function documentPixelGlowBatches(view:EditorView){
 const {doc}=view.state;
 const first=doc.lineAt(view.viewport.from).number;
 const last=doc.lineAt(view.viewport.to).number;
 const ranges=[];
 // Align batches to document lines so scrolling doesn't move the boundaries.
 for(let line=first-(first-1)%BATCH_LINES;line<=last;line+=BATCH_LINES){
  const to=doc.line(Math.min(doc.lines,line+BATCH_LINES-1)).to;
  const from=doc.line(line).from;
  if(from<to)ranges.push(wrapper.range(from,to));
 }
 return BlockWrapper.set(ranges);
}

function canBatch(group:Element){
 let spans=0;
 for(const line of group.children){
  if(line.className!=='cm-line')return false;
  for(const child of line.childNodes){
   if(child.nodeType===3){
    if(child.textContent?.trim())return false;
    continue;
   }
   if(child.nodeType!==1)return false;
   const element=child as Element;
   if(element.tagName==='BR')continue;
   if(element.tagName!=='SPAN'||element.className!=='cm-image-palette'||element.childElementCount||
      !element.hasAttribute('data-image-pixel-position'))return false;
   if(++spans>MAX_BATCH_SPANS)return false;
  }
 }
 return spans>1;
}

export function paintDocumentPixelGlowBatches(content:HTMLElement){
 for(const group of content.querySelectorAll(':scope > .cm-image-pixel-batch')){
  // SourceGraphic includes everything inside the wrapper. Keep native glyphs,
  // search highlights, widgets and unpositioned fragments on their own path.
  group.toggleAttribute('data-image-pixel-batched',canBatch(group));
 }
}

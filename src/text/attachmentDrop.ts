/** Accept native file drops on the Builder prompt without hijacking text drags. */
export function bindFileDrop(target:HTMLElement,onFiles:(files:File[])=>void):()=>void{
 const filesFrom=(transfer:DataTransfer|null):File[]=>{
  if(!transfer)return [];
  const files=Array.from(transfer.files??[]);
  if(files.length)return files;
  return Array.from(transfer.items??[]).filter(item=>item.kind==='file').map(item=>item.getAsFile()).filter((file):file is File=>Boolean(file));
 };
 const hasFiles=(event:DragEvent)=>Boolean(event.dataTransfer&&(Array.from(event.dataTransfer.types??[]).includes('Files')||filesFrom(event.dataTransfer).length));
 const enter=(event:DragEvent)=>{if(!hasFiles(event))return;event.preventDefault();if(event.dataTransfer)event.dataTransfer.dropEffect='copy';};
 const drop=(event:DragEvent)=>{const files=filesFrom(event.dataTransfer);if(!files.length)return;event.preventDefault();event.stopPropagation();onFiles(files);};
 target.addEventListener('dragenter',enter);
 target.addEventListener('dragover',enter);
 target.addEventListener('drop',drop);
 return ()=>{target.removeEventListener('dragenter',enter);target.removeEventListener('dragover',enter);target.removeEventListener('drop',drop);};
}

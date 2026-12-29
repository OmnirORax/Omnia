/** Capture file drops anywhere on the document panel so the browser never navigates to the dropped file. */
export function bindFileDrop(target:HTMLElement,onFiles:(files:File[])=>void):()=>void{
 const filesFrom=(transfer:DataTransfer|null):File[]=>{
  if(!transfer)return [];
  const files=Array.from(transfer.files??[]);
  if(files.length)return files;
  return Array.from(transfer.items??[]).filter(item=>item.kind==='file').map(item=>item.getAsFile()).filter((file):file is File=>Boolean(file));
 };
 const hasFiles=(event:DragEvent)=>Boolean(event.dataTransfer&&(Array.from(event.dataTransfer.types??[]).includes('Files')||filesFrom(event.dataTransfer).length));
 const enter=(event:DragEvent)=>{
  if(!hasFiles(event))return;
  event.preventDefault();
  if(event.dataTransfer)event.dataTransfer.dropEffect='copy';
 };
 const drop=(event:DragEvent)=>{
  if(!hasFiles(event))return;
  event.preventDefault();
  event.stopPropagation();
  const files=filesFrom(event.dataTransfer);
  if(files.length)onFiles(files);
 };
 target.addEventListener('dragenter',enter,true);
 target.addEventListener('dragover',enter,true);
 target.addEventListener('drop',drop,true);
 return ()=>{
  target.removeEventListener('dragenter',enter,true);
  target.removeEventListener('dragover',enter,true);
  target.removeEventListener('drop',drop,true);
 };
}

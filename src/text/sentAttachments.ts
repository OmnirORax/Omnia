// The transcript keeps its existing plain-text format. File handles belong to
// this editor only and are never serialized or sent back through history.
export function sentAttachmentRows(body:string){
 const split=body.lastIndexOf('\n\n'),start=split<0?0:split+2;
 const suffix=body.slice(start);
 if(!suffix.startsWith('[Attachment: '))return [];
 const lines=suffix.split('\n');
 if(!lines.every(line=>line.startsWith('[Attachment: ')&&line.endsWith(']')&&line.length>14))return [];
 let from=start;
 return lines.map((line,index)=>{
  const row={from,to:from+line.length,index,name:line.slice(13,-1),prompt:split<0?'':body.slice(0,split)};
  from=row.to+1;
  return row;
 });
}

export function openSentFile(file:File,name:string){
 // Never run uploaded HTML, SVG or scripts in the application's origin.
 const preview=/^(image\/(png|jpeg|gif|webp|avif)|application\/pdf|text\/plain)$/i.test(file.type);
 const blob=file.slice(0,file.size,preview?file.type:'application/octet-stream');
 const url=URL.createObjectURL(blob);
 const link=document.createElement('a');
 link.href=url;link.rel='noopener noreferrer';
 if(preview)link.target='_blank';else link.download=name;
 try{link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}
}

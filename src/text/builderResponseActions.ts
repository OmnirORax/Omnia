/** Existing document role delimiters define the response's exact editable range. */
export function builderResponseRanges(source:string){
 if(!source.includes('**Builder**'))return [];
 const markers:RegExpMatchArray[]=[];
 let fence:{char:string;length:number}|undefined;
 for(const line of source.matchAll(/^ {0,3}(?:`{3,}|~{3,})[^\n]*$|^\*\*(?:You|ChatGPT|Builder)\*\*[ \t]*$/gm)){
  const opener=/^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line[0]);
  if(fence){
   if(opener&&opener[1][0]===fence.char&&opener[1].length>=fence.length&&!opener[2].trim())fence=undefined;
   continue;
  }
  if(opener){fence={char:opener[1][0],length:opener[1].length};continue;}
  const marker=/^\*\*(You|ChatGPT|Builder)\*\*[ \t]*$/.exec(line[0]);
  if(marker){marker.index=line.index!;markers.push(marker);}
 }
 return markers.flatMap((marker,index)=>{
  const previous=markers[index-1];
  if(marker[1]!=='Builder'||previous?.[1]!=='You')return [];
  const from=marker.index!,start=from+marker[0].length,end=markers[index+1]?.index??source.length;
  const raw=source.slice(start,end),response=raw.trim(),prompt=source.slice(previous.index!+previous[0].length,from).trim();
  if(!prompt||!response)return [];
  const to=start+raw.trimEnd().length;
  return [{from,to,prompt,response}];
 });
}
export type BuilderResponseRange=ReturnType<typeof builderResponseRanges>[number];

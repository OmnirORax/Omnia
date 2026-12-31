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
  return [{from,to,promptFrom:previous.index!,prompt,response}];
 });
}
export type BuilderResponseRange=ReturnType<typeof builderResponseRanges>[number];

// Insert only missing exact prompt/response pairs. Match from the end so
// repeated identical turns and a previous Current import remain ordered.
export function builderHistoryInsertions(source:string,turns:readonly {prompt:string;response:string}[]){
 const existing=builderResponseRanges(source),matched=new Map<number,number>();
 let cursor=existing.length-1;
 for(let i=turns.length-1;i>=0;i--){
  for(let j=cursor;j>=0;j--)if(existing[j].prompt===turns[i].prompt.trim()&&existing[j].response===turns[i].response.trim()){matched.set(i,j);cursor=j-1;break;}
 }
 const pending=new Map<number,string[]>();
 let at=source.length;
 for(let i=turns.length-1;i>=0;i--){
  const index=matched.get(i);
  if(index!==undefined){at=existing[index].promptFrom;continue;}
  const turn=turns[i],group=pending.get(at)||[];
  group.unshift('**You**\n'+turn.prompt.trim()+'\n\n**Builder**\n'+turn.response.trim()+'\n\n');
  pending.set(at,group);
 }
 return [...pending.entries()].sort(([a],[b])=>a-b).map(([from,group])=>({from,insert:(from&&!source.slice(0,from).endsWith('\n\n')?(source[from-1]==='\n'?'\n':'\n\n'):'')+group.join('')}));
}

import {parseResponseWidget} from './responseWidgets.ts';

// Keep upload bytes out of the document. The display suffix is local to
// Omnium and must never become part of a remote action or history key.
export function builderSentText(prompt:string,files:readonly {name:string}[]){
 const labels=files.map(file=>'[Attachment: '+file.name.replace(/[\r\n\u2028\u2029]/g,' ')+']').join('\n');
 return [prompt,labels].filter(Boolean).join('\n\n');
}
function remotePrompt(display:string){
 const split=display.lastIndexOf('\n\n');
 if(split<=0)return display;
 const lines=display.slice(split+2).split('\n');
 return lines.every(line=>line.startsWith('[Attachment: ')&&line.endsWith(']'))?display.slice(0,split):display;
}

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
  const raw=source.slice(start,end),response=raw.trim(),prompt=remotePrompt(source.slice(previous.index!+previous[0].length,from).trim());
  if(!prompt||!response)return [];
  const to=start+raw.trimEnd().length;
  return [{from,to,promptFrom:previous.index!,prompt,response}];
 });
}
export type BuilderResponseRange=ReturnType<typeof builderResponseRanges>[number];

// Insert only missing exact prompt/response pairs. Match from the end so
// repeated identical turns and a previous Current import remain ordered.
type HistoryTurn={prompt:string;response:string};
// Widget IDs are scoped to a page session, and displayed control state may
// change after live capture. Compare the public control's structure instead;
// preserve all surrounding prose and ordered occurrences. An optional leading
// native work-duration disclosure is metadata, not part of the actual reply.
function historyResponseIdentity(response:string){
 let leadingActivity=false;
 const identity=response.trim().replace(/\[(?:\\.|[^\]\\])*\]\(<(omnium-widget:widget-[a-z0-9-]+)> "(omnium-widget:[^"\r\n]+)"\)/g,(marker,destination,title,offset)=>{
  const w=parseResponseWidget(destination,title);
  if(!w)return marker;
  if(offset===0&&w.kind==='action'&&w.variant==='disclosure'&&/^Worked for (?:\d{1,4}[hms](?:\s+|$))+$/i.test(w.label)){leadingActivity=true;return '';}
  return '\u0000'+JSON.stringify([w.kind,w.label,'variant' in w?w.variant:w.kind==='slider'?[w.min,w.max]:null])+'\u0000';
 }).trim();
 return identity|| (leadingActivity?'\u0000native-work-duration\u0000':response.trim());
}
function matchHistory(existing:readonly BuilderResponseRange[],turns:readonly HistoryTurn[]){
 const matched=new Map<number,number>();
 // Index occurrences once. Each position can be consumed or skipped only
 // once as the right-to-left cursor advances, including repeated replies.
 const positions=new Map<string,Map<string,number[]>>();
 existing.forEach((turn,index)=>{
  let replies=positions.get(turn.prompt);
  if(!replies){replies=new Map();positions.set(turn.prompt,replies);}
  const key=historyResponseIdentity(turn.response),indices=replies.get(key);
  if(indices)indices.push(index);else replies.set(key,[index]);
 });
 let cursor=existing.length;
 for(let i=turns.length-1;i>=0;i--){
  const turn=turns[i],indices=positions.get(turn.prompt.trim())?.get(historyResponseIdentity(turn.response));
  if(!indices)continue;
  while(indices.length&&indices[indices.length-1]>=cursor)indices.pop();
  if(indices.length){cursor=indices.pop()!;matched.set(i,cursor);}
 }
 return matched;
}
export function builderHistoryInsertions(source:string,turns:readonly HistoryTurn[]){
 return historyInsertions(source,turns,builderResponseRanges(source));
}
function historyInsertions(source:string,turns:readonly HistoryTurn[],existing:BuilderResponseRange[],matched=matchHistory(existing,turns)){
 const pending=new Map<number,string[]>();
 let at=source.length;
 for(let i=turns.length-1;i>=0;i--){
  const index=matched.get(i);
  if(index!==undefined){at=existing[index].promptFrom;continue;}
  const turn=turns[i],group=pending.get(at)||[];
  group.push('**You**\n'+turn.prompt.trim()+'\n\n**Builder**\n'+turn.response.trim()+'\n\n');
  pending.set(at,group);
 }
 return [...pending.entries()].sort(([a],[b])=>a-b).map(([from,group])=>({from,insert:(from&&!source.slice(0,from).endsWith('\n\n')?(source[from-1]==='\n'?'\n':'\n\n'):'')+group.reverse().join('')}));
}

// Compact local provenance: never store a second copy of the conversation.
// The two independent fingerprints include length; matching also requires an
// unambiguous exact-position or unique turn identity. Ambiguous edited or
// duplicated ranges are preserved, not guessed at.
function historyFingerprint(text:string){
 let a=2166136261,b=0x9e3779b9;
 for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a=Math.imul(a^c,16777619);b=Math.imul(b^c,2246822519);}
 return text.length+':'+(a>>>0).toString(16)+':'+(b>>>0).toString(16);
}
type HistoryMark={from:number;signature:string};
export type BuilderHistoryOwnership={source:string;marks:HistoryMark[]};
export function readBuilderHistoryOwnership(raw:string|null):BuilderHistoryOwnership|undefined{
 try{
  const value=raw?JSON.parse(raw):undefined,signature=(v:unknown)=>typeof v==='string'&&/^\d+:[0-9a-f]{1,8}:[0-9a-f]{1,8}$/.test(v);
  if(!value||!signature(value.source)||!Array.isArray(value.marks)||value.marks.length>10000||!value.marks.every((mark:HistoryMark)=>mark&&Number.isSafeInteger(mark.from)&&mark.from>=0&&signature(mark.signature)))return;
  return {source:value.source,marks:value.marks};
 }catch{return;}
}
type HistoryChange={from:number;to?:number;insert?:string};
export function builderHistoryReconciliation(source:string,turns:readonly HistoryTurn[],previous?:BuilderHistoryOwnership,partial=false,requestedCount?:number){
 const existing=builderResponseRanges(source),matched=matchHistory(existing,turns),selected=new Set(matched.values());
 const signature=(range:BuilderResponseRange)=>historyFingerprint(source.slice(range.promptFrom,range.to));
 const marks=existing.map((range,index)=>({index,from:range.promptFrom,signature:signature(range)}));
 const bySignature=new Map<string,typeof marks>();
 for(const mark of marks){const group=bySignature.get(mark.signature)||[];group.push(mark);bySignature.set(mark.signature,group);}
 const owned=new Set<number>(),sameSource=previous?.source===historyFingerprint(source);
 for(const mark of previous?.marks||[]){
  const matches=bySignature.get(mark.signature)||[];
  const match=sameSource?matches.find(candidate=>candidate.from===mark.from):matches.length===1?matches[0]:undefined;
  if(match)owned.add(match.index);
 }
 const changes:HistoryChange[]=historyInsertions(source,turns,existing,matched);
 // Rebind matched widgets to the current page's IDs without appending another
 // copy of the response. Do not overwrite locally edited prose or drop a
 // previously captured activity disclosure when the current snapshot lacks it.
 for(const [turnIndex,index] of matched){
  const range=existing[index],incoming=turns[turnIndex].response.trim();
  if(range.response===incoming||!incoming.includes('omnium-widget:'))continue;
  const oldActivity=/^\[Worked for [^\]\n]+\]\(<omnium-widget:[^\n]+\)\s*/.exec(range.response)?.[0]||'';
  const next=oldActivity&&!/^\[Worked for /.test(incoming)?oldActivity+incoming:incoming;
  if(next!==range.response)changes.push({from:range.from,to:range.to,insert:'**Builder**\n'+next});
 }
 // Even with gaps elsewhere, N confirmed turns establish a lower bound.
 // Keep everything at or after that boundary on incomplete snapshots.
 const cutoff=partial?(requestedCount===turns.length&&matched.size===turns.length?matched.get(0)??0:0):Infinity;
 for(const index of owned){
  if(index>=cutoff)continue;
  if(selected.has(index))continue;
  const range=existing[index],trailing=/^\s*/.exec(source.slice(range.to))?.[0].length??0;
  changes.push({from:range.promptFrom,to:range.to+trailing,insert:''});
 }
 changes.sort((a,b)=>a.from-b.from);
 let cursor=0;const parts:string[]=[];
 for(const change of changes){parts.push(source.slice(cursor,change.from),change.insert||'');cursor=change.to??change.from;}
 parts.push(source.slice(cursor));const result=parts.join('');
 const ranges=changes.length?builderResponseRanges(result):existing;
 const nextSelected=changes.length?new Set(matchHistory(ranges,turns).values()):selected;
 const nextAll=ranges.map(range=>({from:range.promptFrom,signature:historyFingerprint(result.slice(range.promptFrom,range.to))}));
 const nextMarks=nextAll.filter((_,index)=>nextSelected.has(index));
 // Carry forward unambiguous ownership for the next complete import.
 if(partial)for(const index of owned){
  if(index<cutoff||selected.has(index))continue;
  const saved=marks[index],mapped=saved.from+changes.reduce((offset,change)=>offset+(change.from<=saved.from?(change.insert||'').length-((change.to??change.from)-change.from):0),0);
  const candidate=nextAll.find(mark=>mark.from===mapped&&mark.signature===saved.signature);
  if(candidate&&!nextMarks.some(mark=>mark.from===candidate.from))nextMarks.push(candidate);
 }
 return {changes,ownership:{source:historyFingerprint(result),marks:nextMarks},removed:changes.filter(change=>change.to!==undefined&&change.to>change.from&&!change.insert).length};
}

// A single interrupted live generation owns a particular saved document range.
// Store only coordinates and content fingerprints, not another transcript.
export type InterruptedBuilderTurn={id:string;from:number;length:number;prefixLength:number;responseLength:number;leading:number;signature:string;prefixSignature:string};
export function interruptedBuilderTurn(id:string,from:number,prefix:string,response:string):InterruptedBuilderTurn{
 const raw=prefix+(response?response+'\n\n':'');
 return {id,from,length:raw.length,prefixLength:prefix.length,responseLength:response.length,leading:prefix.startsWith('\n\n')?2:0,signature:historyFingerprint(raw),prefixSignature:historyFingerprint(prefix)};
}
export function readInterruptedBuilderTurn(raw:string|null):InterruptedBuilderTurn|undefined{
 try{
  const v=raw?JSON.parse(raw):undefined,sig=(x:unknown)=>typeof x==='string'&&/^\d+:[0-9a-f]{1,8}:[0-9a-f]{1,8}$/.test(x);
  if(!v||typeof v.id!=='string'||!v.id||v.id.length>200||![v.from,v.length,v.prefixLength,v.responseLength,v.leading].every(x=>Number.isSafeInteger(x)&&x>=0)||v.leading!==0&&v.leading!==2||v.length!==v.prefixLength+v.responseLength+(v.responseLength?2:0)||v.prefixLength<20||!sig(v.signature)||!sig(v.prefixSignature))return;
  return v;
 }catch{return;}
}
export function locateInterruptedBuilderTurn(source:string,mark:InterruptedBuilderTurn){
 const matches=(from:number)=>from>=0&&from+mark.length<=source.length&&historyFingerprint(source.slice(from,from+mark.prefixLength))===mark.prefixSignature&&historyFingerprint(source.slice(from,from+mark.length))===mark.signature;
 let from=mark.from;
 if(!matches(from)){
  const candidates:number[]=[];
  for(const marker of source.matchAll(/^\*\*You\*\*$/gm)){
   const start=marker.index!-mark.leading;
   if(matches(start))candidates.push(start);
   if(candidates.length>1)return;
  }
  if(candidates.length!==1)return;
  from=candidates[0];
 }
 return {from,to:from+mark.length,prefix:source.slice(from,from+mark.prefixLength),response:source.slice(from+mark.prefixLength,from+mark.prefixLength+mark.responseLength)};
}

/** Locate one imported You/Builder message body without including its next role heading. */
export function builderMessageBodyRange(source:string,headingFrom:number){
 if(!Number.isSafeInteger(headingFrom)||headingFrom<0||headingFrom>source.length)return;
 const lineEnd=source.indexOf('\n',headingFrom),end=lineEnd<0?source.length:lineEnd;
 const heading=source.slice(headingFrom,end);
 if(!/^\*\*(?:You|Builder)\*\*[ \t]*$/.test(heading))return;
 const bodyFrom=end<source.length?end+1:end;
 const next=/^\*\*(?:You|ChatGPT|Builder)\*\*[ \t]*$/gm;next.lastIndex=bodyFrom;
 const match=next.exec(source),to=match?.index??source.length;
 if(to<=bodyFrom)return;
 // The whole body is foldable, including a single long paragraph.
 // The renderer clamps its first visual line and hides subsequent source lines.
 return source.slice(bodyFrom,to).trim()?{from:bodyFrom,to}:undefined;
}

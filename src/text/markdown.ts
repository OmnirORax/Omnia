import {mathAt} from './mathSyntax.ts';
import type {NodeText,TextPart} from './model.ts';
import {documentPaintRuns} from './paintRuns.ts';
const escape=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]!);
const wrap=(tag:string,open:string,close:string,body:string,extra='')=>`<${tag} data-node-md-open="${escape(open)}" data-node-md-close="${escape(close)}"${extra}>${body}</${tag}>`;


type MarkdownCell = {from:number;to:number};
type MarkdownTable = {header:MarkdownCell[];align:('left'|'center'|'right'|undefined)[];rows:MarkdownCell[][];end:number};
function splitTableRow(line:string,offset:number){
 let start=0;
 while(start<line.length&&/[ \t]/.test(line[start]))start++;
 const leadingPipe=line[start]==='|';if(leadingPipe)start++;
 const cells:MarkdownCell[]=[];let cellStart=start,hasPipe=leadingPipe,lastPipe=-1,codeTicks=0;
 const push=(from:number,to:number)=>{
  while(from<to&&/[ \t]/.test(line[from]))from++;
  while(to>from&&/[ \t]/.test(line[to-1]))to--;
  cells.push({from:offset+from,to:offset+to});
 };
 for(let i=start;i<line.length;){
  if(line[i]==='\\'){i+=Math.min(2,line.length-i);continue;}
  if(line.charCodeAt(i)===96){
   let end=i+1;while(line.charCodeAt(end)===96)end++;
   const count=end-i;
   if(!codeTicks)codeTicks=count;else if(codeTicks===count)codeTicks=0;
   i=end;continue;
  }
  if(line[i]==='|'&&!codeTicks){push(cellStart,i);cellStart=i+1;lastPipe=i;hasPipe=true;}
  i++;
 }
 const trailingPipe=lastPipe>=0&&line.slice(lastPipe+1).trim()==='';
 if(!trailingPipe)push(cellStart,line.length);
 return {cells,hasPipe};
}
function parseTable(lines:string[],offsets:number[],source:string,index:number):MarkdownTable|undefined{
 if(index+1>=lines.length)return;
 const header=splitTableRow(lines[index],offsets[index]),separator=splitTableRow(lines[index+1],offsets[index+1]);
 if(!header.hasPipe||!header.cells.length||header.cells.length!==separator.cells.length)return;
 const align=separator.cells.map(cell=>{
  const match=/^(:)?-+(:)?$/.exec(source.slice(cell.from,cell.to));
  return !match?undefined:match[1]&&match[2]?'center':match[2]?'right':match[1]?'left':undefined;
 });
 if(separator.cells.some(cell=>!/^:?-+:?$/.test(source.slice(cell.from,cell.to))))return;
 const rows:MarkdownCell[][]=[];let end=index+2;
 for(;end<lines.length;end++){
  const line=lines[end];if(!line.trim())break;
  const parsed=splitTableRow(line,offsets[end]);
  if(!parsed.hasPipe&&header.cells.length>1)break;
  const cells=parsed.cells.slice(0,header.cells.length);
  while(cells.length<header.cells.length){const at=offsets[end]+line.length;cells.push({from:at,to:at});}
  rows.push(cells);
 }
 return {header:header.cells,align,rows,end};
}
/** Source remains ordinary mixed-document text. Glyph positions are tokens, never
 * interpolated into Markdown syntax or parsed as arbitrary HTML. */
export function markdownHTML(value:NodeText,glyph:(part:Exclude<TextPart,string>)=>string,baseOffset=0,mathPreview=false):string{
 let source='';const objects=new Map<number,Exclude<TextPart,string>>();
 for(const part of value.content){if(typeof part==='string')source+=part;else{objects.set(source.length,part);source+='\ufffc';}}
 const paintText=(text:string)=>{let html='';documentPaintRuns(text,(part,emoji)=>{html+='<span class="'+(emoji?'cm-native-emoji':'cm-image-palette')+'">'+escape(part)+'</span>';});return html;};
 const literal=(start:number,end:number)=>{let html='',plain=start;for(let i=start;i<end;i++)if(objects.has(i)){html+=paintText(source.slice(plain,i))+glyph(objects.get(i)!);plain=i+1;}return html+paintText(source.slice(plain,end));};
 let remaining=source.length*32+1024;
 const find=(marker:string,start:number,end:number)=>{if(remaining<=0)return -1;const at=source.indexOf(marker,start);remaining-=Math.max(0,Math.min(at<0?end:at,end)-start)+marker.length;return at>=0&&at<end?at:-1;};
 const inline=(start:number,end:number,depth=0):string=>{
  if(depth>24||remaining<=0)return literal(start,end);let html='',plain=start;
  for(let i=start;i<end;){
   if(remaining--<=0)return html+literal(plain,end);
   if(objects.has(i)){i++;continue;}
   if(mathPreview&&(source[i]==='$'||source[i]==='\\')){
    const math=mathAt(source,i,end);
    if(math){
     html+=literal(plain,i)+'<span class="document-math'+(math.display?' document-math-display':'')+'" data-document-math="'+escape(math.source)+'">'+escape(math.source)+'</span>';
     i=math.end;plain=i;continue;
    }
   }
   if(source[i]==='\\'&&i+1<end&&/[\\`*_~|]/.test(source[i+1])){html+=literal(plain,i)+wrap('span','\\','',literal(i+1,i+2));i+=2;plain=i;continue;}
   if(source.startsWith('<u>',i)){
    const close=find('</u>',i+3,end);
    if(close>=0&&close+4<=end){
     html+=literal(plain,i)+wrap('u','<u>','</u>',inline(i+3,close,depth+1),' class="document-underline"');
     i=close+4;plain=i;continue;
    }
   }
   const marker=source.startsWith('***',i)?'***':source.startsWith('___',i)?'___':source.startsWith('**',i)?'**':source.startsWith('__',i)?'__':source.startsWith('~~',i)?'~~':source[i]==='*'?'*':source[i]==='_'?'_':source[i]==='`'?/^`+/.exec(source.slice(i,end))![0]:undefined;
   if(!marker||source[i+marker.length]?.match(/\s/)){i++;continue;}
   if(marker==='_'&&/[\p{L}\p{N}]/u.test(source[i-1]??'')){i++;continue;}
   let close=find(marker,i+marker.length,end);
   while(close>=0&&close<end&&(source[close-1]==='\\'||/\s/.test(source[close-1])||marker.length===1&&source[close+1]===marker))close=find(marker,close+marker.length,end);
   if(close<0||close>=end||close===i+marker.length){i+=marker.length;continue;}
   const tag=marker==='**'||marker==='__'||marker==='***'||marker==='___'?'strong':marker==='~~'?'del':marker[0]==='`'?'code':'em';
   const body=marker[0]==='`'?literal(i+marker.length,close):inline(i+marker.length,close,depth+1);
   html+=literal(plain,i)+(marker==='***'||marker==='___'?wrap('strong',marker.slice(0,2),marker.slice(0,2),wrap('em',marker[0],marker[0],body)):wrap(tag,marker,marker,body));i=close+marker.length;plain=i;
  }
  return html+literal(plain,end);
 };
 let html='',offset=0;
 const lines=source.split('\n'),offsets:number[]=[];let at=0;for(const line of lines){offsets.push(at);at+=line.length+1;}
 const list=(line:string)=>/^([ \t]*)([-+*]|\d+\.)[ \t]+/.exec(line);
 const indent=(text:string)=>text.replace(/\t/g,'    ').length;
 const renderList=(begin:number,depth=0):{html:string;end:number}=>{
  const first=list(lines[begin])!,base=indent(first[1]),ordered=/^\d/.test(first[2]),tag=ordered?'ol':'ul';let out=`<${tag} class="node-md-list"${ordered?` start="${parseInt(first[2])}"`:''}>`,i=begin,item=0;
  if(depth>24)return {html:literal(offsets[begin],offsets[begin]+lines[begin].length),end:begin+1};
  while(i<lines.length){const match=list(lines[i]);if(!match||indent(match[1])!==base||/^\d/.test(match[2])!==ordered)break;
   out+=`<li data-node-md-open="${escape(match[0])}" data-node-md-index="${item++}" data-node-md-depth="${depth}">`+inline(offsets[i]+match[0].length,offsets[i]+lines[i].length);i++;
   while(i<lines.length){const next=list(lines[i]);if(next&&indent(next[1])>base){const nested=renderList(i,depth+1);out+=nested.html;i=nested.end;continue;}
    const continuation=/^[ \t]+/.exec(lines[i]);if(!next&&continuation&&indent(continuation[0])>base){out+='<br data-node-md-continuation="true">'+wrap('span',continuation[0],'',inline(offsets[i]+continuation[0].length,offsets[i]+lines[i].length));i++;continue;}break;
   }
   out+='</li>';
  }
  return {html:out+`</${tag}>`,end:i};
 };
 for(let lineIndex=0;lineIndex<lines.length;lineIndex++){
  const line=lines[lineIndex],table=parseTable(lines,offsets,source,lineIndex);
  if(table){
   const cell=(tag:string,value:MarkdownCell,alignment:'left'|'center'|'right'|undefined)=>'<'+tag+' data-node-md-from="'+(baseOffset+value.from)+'" data-node-md-to="'+(baseOffset+value.to)+'"'+(alignment?' style="text-align:'+alignment+'"':'')+'>'+inline(value.from,value.to)+'</'+tag+'>';
   html+='<table class="node-md-table"><thead><tr>'+table.header.map((value,i)=>cell('th',value,table.align[i])).join('')+'</tr></thead>';
   if(table.rows.length)html+='<tbody>'+table.rows.map(row=>'<tr>'+row.map((value,i)=>cell('td',value,table.align[i])).join('')+'</tr>').join('')+'</tbody>';
   html+='</table>';lineIndex=table.end-1;offset=offsets[lineIndex]+lines[lineIndex].length;
   if(offset<source.length){html+='\n';offset++;}continue;
  }
  if(list(line)){const rendered=renderList(lineIndex);html+=rendered.html;lineIndex=rendered.end-1;offset=offsets[lineIndex]+lines[lineIndex].length;if(offset<source.length){html+='\n';offset++;}continue;}
  const fence=/^(`{3,}|~{3,})[^`]*$/.exec(line);
  if(fence&&remaining>0){let closing=lineIndex+1;while(closing<lines.length&&remaining>0&&!new RegExp(`^${fence[1][0]}{${fence[1].length},}\\s*$`).test(lines[closing])){remaining-=lines[closing].length+1;closing++;}
   if(closing<lines.length&&remaining>0){const bodyStart=offset+line.length+1,bodyEnd=bodyStart+lines.slice(lineIndex+1,closing).join('\n').length;html+=wrap('span',line+'\n',(closing>lineIndex+1?'\n':'')+lines[closing],literal(bodyStart,bodyEnd),' class="node-md-codeblock"');offset+=lines.slice(lineIndex,closing+1).join('\n').length;lineIndex=closing;if(offset<source.length){html+='\n';offset++;}continue;}
  }
  const heading=/^(#{1,6})[ \t]+/.exec(line),quote=/^>[ \t]?/.exec(line),prefix=heading?.[0]??quote?.[0];
  const body=inline(offset+(prefix?.length??0),offset+line.length);
  html+=prefix?wrap('span',prefix,'',body,` class="node-md-${heading?'heading node-md-h'+heading[1].length:'quote'}"`):body;
  offset+=line.length;if(offset<source.length){html+='\n';offset++;}
 }
 return html;
}
/** Used only on a delimiter edit, before applying a bounded native edit transaction. */
export function hasInlineMarkdown(text:string){return /^(?:#{1,6}|>|[-+*]|\d+\.)[ \t]/m.test(text)|| /(?:\*\*[^\n]+\*\*|__[^\n]+__|~~[^\n]+~~|`[^`\n]+`|\*[^*\n]+\*|_[^_\n]+_)/.test(text);}

/** Original source survives untouched lists. Native cloned/new/moved list items
 * derive their marker from their actual list position, including nested depth. */
export function listSourcePrefix({source,index,originalIndex,depth,originalDepth,start,ordered}:{source:string|null;index:number;originalIndex:number;depth:number;originalDepth:number;start:number;ordered:boolean}){
 const original=source&&/^([ \t]*)([-+*]|\d+\.)[ \t]+$/.exec(source);
 if(original&&originalIndex===index&&originalDepth===depth&&/^\d/.test(original[2])===ordered)return source!;
 return '    '.repeat(depth)+(ordered?`${start+index}. `:'- ');
}

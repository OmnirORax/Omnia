import type {MarkdownConfig} from '@lezer/markdown';

// Source stays in the document. Recognize math before Markdown escapes or
// emphasis can consume TeX commands and underscores. Code spans/fences
// remain owned by the Markdown parser.
export function mathAt(text:string,start:number,end=text.length){
 const first=text[start];
 const open=first==='$'?(text[start+1]==='$'?'$$':'$'):
  first==='\\'&&text[start+1]==='('? '\\(':
  first==='\\'&&text[start+1]==='['? '\\[':undefined;
 if(!open)return;
 const explicitDisplay=open==='$$'||open==='\\[';
 const close=open==='\\('? '\\)':open==='\\['?'\\]':open;
 const bodyStart=start+open.length;
 if(open==='$'&&(/\s/.test(text[bodyStart]??'')||text[start-1]==='$'))return;
 let environment='',multiline=false;
 for(let i=bodyStart;i<end;){
  if(text.startsWith(close,i)){
   if(open==='$'&&(text[i+1]==='$'||/\s/.test(text[i-1])||/\d/.test(text[i+1]??'')))return;
   const source=text.slice(bodyStart,i);
   if(!source.trim()||source.includes('\ufffc'))return;
   // Older Builder imports wrapped display environments in single dollars.
   // Only recover complete environments across lines, not prose/currency.
   if(multiline&&!explicitDisplay&&!source.includes('\\end{'+environment+'}'))return;
   return {source,display:explicitDisplay||multiline,end:i+close.length,open,close};
  }
  if(!explicitDisplay&&!environment&&text.startsWith('\\begin{',i)){
   environment=/^\\begin\{([a-zA-Z*]+)\}/.exec(text.slice(i,end))?.[1]??'';
  }
  if(text[i]==='\\'){i+=2;continue;}
  if(text[i]==='\n'){
   if(!explicitDisplay&&(!environment||text[i+1]==='\n'))return;
   multiline=true;
  }
  i++;
 }
}

export const documentMathSyntax:MarkdownConfig={
 defineNodes:['InlineMath','DisplayMath'],
 parseInline:[{name:'DocumentMath',before:'Escape',parse(cx,next,pos){
  if(next!==36&&next!==92)return -1;
  const match=mathAt(cx.text,pos-cx.offset);
  return match?cx.addElement(cx.elt(match.display?'DisplayMath':'InlineMath',pos,cx.offset+match.end)):-1;
 }}],
};
